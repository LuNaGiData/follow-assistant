const fs = require('node:fs');
const path = require('node:path');

function failure(code, message) { const error=new Error(message); error.code=code; return error; }
function timedOut(error) { return error?.name==='TimeoutError' || /Timeout|timeout|nicht rechtzeitig/i.test(error?.message||''); }
function networkError(error) { return /net::ERR_|NS_ERROR_|ECONN|ENOTFOUND|EAI_AGAIN/i.test(error?.message||''); }

// Profiles can omit Message and Similar accounts entirely. Require the
// requested profile's own header and one action, excluding recommendation cards.
function profileHeaderActionEvidence(main, {name, followPattern, donePattern, followingCountPattern, followersCountPattern}) {
  if(!['instagram.com','www.instagram.com'].includes(location.hostname)||location.pathname.replace(/^\/+|\/+$/g,'').toLowerCase()!==name) return false;
  const visible=e=>!!e.getClientRects().length;
  const headers=[...main.querySelectorAll('header')].filter(visible);
  if(headers.length!==1) return false;
  const header=headers[0];
  const identity=[...header.querySelectorAll('h1,h2,a[href]')].some(e=>visible(e)&&(e.innerText||'').trim().toLowerCase()===name);
  if(!identity) return false;
  const labels=[...header.querySelectorAll('a[href]')].filter(visible).map(e=>(e.innerText||'').trim());
  if(!labels.some(s=>new RegExp(followingCountPattern,'i').test(s))||!labels.some(s=>new RegExp(followersCountPattern,'i').test(s))) return false;
  const actions=[...header.querySelectorAll('button,[role="button"]')].filter(visible).filter(e=>{
    const label=(e.innerText||e.getAttribute('aria-label')||'').trim();
    return new RegExp(followPattern,'i').test(label)||new RegExp(donePattern,'i').test(label);
  });
  if(actions.length!==1) return false;
  for(let node=actions[0];node&&node!==header;node=node.parentElement) {
    if(node.matches('li,ul,ol,article,[role="list"],[role="dialog"],dialog')) return false;
    const links=[...node.querySelectorAll('a[href]')];
    if(node.querySelectorAll('h1,h2').length||links.some(a=>new RegExp(followingCountPattern,'i').test((a.innerText||'').trim()))) break;
    // A recommendation wrapper links to a different account; it is not the
    // requested profile's action, even if the wrapper is placed in the header.
    if(links.some(a=>{
      const u=new URL(a.href,location.href),p=u.pathname.replace(/^\/+|\/+$/g,'').toLowerCase();
      return u.origin===location.origin&&/^[a-z0-9._]{1,30}$/.test(p)&&p!==name;
    })) return false;
  }
  return true;
}

// Abbreviated counts (1K, 1,2 Tsd.) are rounded and cannot prove eligibility.
function exactFollowerCount(value) {
  if(typeof value!=='string') return null;
  const text=value.trim().replace(/\s*(followers?|follower(?:\*innen|:innen)?)\s*$/i,'').trim();
  if(!/^(?:\d+|\d{1,3}(?:[.,\s\u00a0\u202f]\d{3})+)$/.test(text)) return null;
  const count=Number(text.replace(/[.,\s\u00a0\u202f]/g,''));
  return Number.isSafeInteger(count)?count:null;
}

// Read only the requested profile's own visible header, never suggested users.
function instagramAudienceEvidence(name) {
  const visible=e=>!!e.getClientRects().length;
  if(location.pathname.replace(/^\/+|\/+$/g,'').toLowerCase()!==name) return null;
  const headers=[...document.querySelectorAll('main header')].filter(visible).filter(header=>
    [...header.querySelectorAll('h1,h2')].some(h=>visible(h)&&(h.innerText||'').trim().toLowerCase()===name));
  if(headers.length!==1) return null;
  const header=headers[0];
  const links=[...header.querySelectorAll('a[href]')].filter(visible).filter(a=>{
    const u=new URL(a.href,location.href);
    const countLabel=/^[\d.,\s]+(?:[kmb]|tsd\.?|mio\.?)?\s+(followers?|abonnenten)$/i;
    return u.origin===location.origin&&(u.pathname.replace(/\/$/,'').toLowerCase()===`/${name}/followers`||a.getAttribute('href')==='#'&&countLabel.test((a.innerText||'').trim()));
  });
  if(links.length!==1) return null;
  const link=links[0];
  const titles=[...link.querySelectorAll('[title]')].filter(visible).map(e=>e.getAttribute('title'));
  if(link.getAttribute('title')) titles.push(link.getAttribute('title'));
  const verified=[...header.querySelectorAll('[aria-label],svg title')].some(e=>
    (visible(e)||e.tagName.toLowerCase()==='title'&&visible(e.parentElement))&&
    /^(verified(?: account)?|verifiziert(?:es konto)?)$/i.test((e.getAttribute('aria-label')||e.textContent||'').trim()));
  return {verified, countTexts:titles.length?titles:[link.innerText]};
}

function instagramAudienceDecision(evidence,maxFollowers) {
  if(!evidence||typeof evidence.verified!=='boolean') return {eligible:false,reason:'Profile header or verification status could not be confirmed.'};
  if(evidence.verified) return {eligible:false,reason:'Verified account excluded.'};
  const counts=(evidence.countTexts||[]).map(exactFollowerCount);
  if(!counts.length||counts.some(n=>n===null)||new Set(counts).size!==1) return {eligible:false,reason:'Exact follower count unavailable or ambiguous.'};
  const followers=counts[0];
  return {eligible:followers<=maxFollowers,followers,reason:followers<=maxFollowers?`${followers} followers; not verified.`:`${followers} followers exceeds the ${maxFollowers} limit.`};
}

function username(value) {
  if (typeof value !== 'string') throw new Error('Username is missing.');
  let s = value.trim();
  if (/^https?:\/\//i.test(s)) {
    const u = new URL(s);
    if (!['instagram.com', 'www.instagram.com'].includes(u.hostname.toLowerCase())) throw new Error('Only Instagram profile links are allowed.');
    s = u.pathname.replace(/^\/+|\/+$/g, '');
    if (s.startsWith('_u/')) s = s.slice(3);
  }
  s = s.replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(s) || ['accounts','explore','direct','reels','stories','p','reel'].includes(s)) throw new Error(`Invalid profile: ${value}`);
  return s;
}

function importProfiles(text) {
  let values;
  try {
    const data = JSON.parse(text);
    const rows = Array.isArray(data) ? data : data.relationships_following;
    if (!Array.isArray(rows)) throw new Error('Choose followers_1.json or following.json from your Instagram export.');
    values = rows.map(row => typeof row === 'string' ? row : row.string_list_data?.[0]?.value || row.string_list_data?.[0]?.href || row.title).filter(Boolean);
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    // Textdateien enthalten einen Nutzernamen oder Profil-Link pro Zeile.
    values = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  }
  const result = [...new Set(values.map(username))];
  if (!result.length) throw new Error('No profiles found in the file.');
  return result;
}

function playwright() {
  try { return require('playwright'); }
  catch { throw new Error('Playwright is missing. Run npm install in the project folder.'); }
}

// Wird im Browser ausgeführt. Auch die schmale Navigation ohne sichtbares Wort
// „Profil“ muss funktionieren; Profilbilder im Feed sind kein Kontonachweis.
function navigationProfiles(anchors) {
  const names=[];
  for(const a of anchors) {
    if(!a.getClientRects().length || a.closest('main,[role="main"],[role="dialog"],dialog')) continue;
    const labels=[a.innerText,a.getAttribute('aria-label'),a.getAttribute('title')].filter(Boolean);
    const explicit=labels.some(s=>/^(profile|profil)$/i.test(s.trim())) || !!a.querySelector('svg[aria-label="Profile"],svg[aria-label="Profil"]');
    let navigation=!!a.closest('nav,[role="navigation"]');
    // Instagram verwendet teils div-Container statt semantischem <nav>.
    if(!navigation && a.querySelector('img')) {
      for(let parent=a.parentElement;parent && !/^(BODY|MAIN)$/.test(parent.tagName);parent=parent.parentElement) {
        if(parent.querySelector('main,[role="main"]')) break;
        const paths=new Set([...parent.querySelectorAll('a[href]')].map(link=>{
          try {const u=new URL(link.href);return /^(www\.)?instagram\.com$/.test(u.hostname)?u.pathname:null;}catch{return null;}
        }));
        if(['/','/explore/','/reels/','/direct/inbox/'].filter(p=>paths.has(p)).length>=3) {navigation=true;break;}
      }
    }
    if(!explicit && !(navigation && a.querySelector('img'))) continue;
    try {
      const u=new URL(a.href);
      const match=u.pathname.match(/^\/([a-zA-Z0-9._]{1,30})\/?$/);
      if(/^(www\.)?instagram\.com$/.test(u.hostname) && match && !['explore','reels','direct','accounts','stories'].includes(match[1].toLowerCase())) names.push(match[1].toLowerCase());
    } catch { /* Unvollständige Links liefern keinen Nachweis. */ }
  }
  return [...new Set(names)];
}

// Zweiter Nachweis über die eigene Profilseite. Die besuchte URL allein genügt
// ausdrücklich nicht: zusätzlich muss der eigene Bearbeiten-Link sichtbar sein.
function ownProfileEvidence(target) {
  if(!/^(www\.)?instagram\.com$/.test(location.hostname) || location.pathname.replace(/^\/+|\/+$/g,'').toLowerCase()!==target) return false;
  const headers=[...document.querySelectorAll('main header,[role="main"] header')];
  return headers.some(header=>{
    if(!header.getClientRects().length) return false;
    const heading=[...header.querySelectorAll('h1,h2,[role="heading"]')].some(h=>(h.innerText||'').trim().toLowerCase()===target);
    const edit=[...header.querySelectorAll('a[href]')].some(a=>{
      if(!a.getClientRects().length) return false;
      const u=new URL(a.href);
      return u.origin===location.origin && /^\/accounts\/edit\/?$/.test(u.pathname);
    });
    return heading && edit;
  });
}

// Aktuelle Instagram-Profile verwenden für diesen Link teilweise nur href="#".
// Die Zahl und die Beschriftung unterscheiden ihn vom Folgen-/Entfolgen-Button.
const FOLLOWING_COUNT_NAME=/^(?:[0-9][0-9.,\s\u00a0\u202f]*(?:k|m|b|tsd\.?|mio\.?)?\s*(?:gefolgt|following|abonniert)|(?:gefolgt|following|abonniert)\s*[0-9][0-9.,\s\u00a0\u202f]*(?:k|m|b|tsd\.?|mio\.?)?)$/i;
const FOLLOWING_DIALOG_NAME=new RegExp(`^(?:gefolgt|following|abonniert)$|${FOLLOWING_COUNT_NAME.source}`,'i');
const FOLLOWERS_COUNT_NAME=new RegExp(FOLLOWING_COUNT_NAME.source.replaceAll('gefolgt|following|abonniert','followers|follower|abonnenten'),'i');
const FOLLOWERS_DIALOG_NAME=new RegExp(`^(?:followers|follower|abonnenten)$|${FOLLOWERS_COUNT_NAME.source}`,'i');
function listDefinition(kind='following') {
  if(kind==='following') return {kind,label:'Following',count:FOLLOWING_COUNT_NAME,title:FOLLOWING_DIALOG_NAME,file:'following.json'};
  if(kind==='followers') return {kind,label:'Followers',count:FOLLOWERS_COUNT_NAME,title:FOLLOWERS_DIALOG_NAME,file:'followers_1.json'};
  throw new Error('Choose Following or Followers.');
}

// Der zugängliche Name kann zusätzlich das Dropdown-Symbol enthalten, z.B.
// „Gefolgt „Pfeil nach unten“-Symbol“. Zähler sind kein Follow-Status.
const FOLLOWED_BUTTON_NAME=/^(?:following|requested|gefolgt|angefragt|abonniert|anfrage gesendet)(?:$|\s+(?!\s*\d))/i;
const FOLLOW_BUTTON_NAME=/^(?:follow back|follow|auch folgen|zurückfolgen|folgen|abonnieren)(?:$|\s+[^\w\s]*(?:pfeil|arrow|down|chevron|dropdown|icon|symbol)\b)/i;
function isSourcePage(url,source,kind='following') {
  listDefinition(kind);
  try {
    const u=new URL(url);
    return /^(www\.)?instagram\.com$/.test(u.hostname) && [source,`${source}/${kind}`].includes(u.pathname.replace(/^\/+|\/+$/g,'').toLowerCase());
  }catch{return false;}
}

class Transfer {
  constructor(directory, emit = () => {}, browserLibrary = null) {
    this.dir = directory;
    this.emit = emit;
    this.library = browserLibrary;
    fs.mkdirSync(directory, {recursive: true, mode: 0o700});
    this.historyPath = path.join(directory, 'history.json');
    // Beschädigte Historie niemals stillschweigend ignorieren: sonst drohen Wiederholungen.
    this.history = fs.existsSync(this.historyPath) ? JSON.parse(fs.readFileSync(this.historyPath, 'utf8')) : {};
    this.stopped = false;
  }
  save() {
    try {
      const temp = this.historyPath + '.tmp';
      fs.writeFileSync(temp, JSON.stringify(this.history, null, 2), {mode: 0o600});
      fs.renameSync(temp, this.historyPath);
    } catch(error) { throw failure('HISTORY_WRITE', `Could not save history. Run stopped: ${error.message}`); }
  }
  record(target, name, status, detail='') {
    const key=`${target}/${name}`,previous=this.history[key]||{},date=new Date().toISOString();
    const confirmed=['gefolgt','angefragt'].includes(status);
    const attemptAt=previous.attempt_at||(status==='wird geprüft'?date:null);
    const outreachAt=previous.outreach_at||(['gefolgt','angefragt'].includes(previous.status)?previous.date:null)||(confirmed?attemptAt||date:null);
    this.history[key] = {...previous,status,date,...(detail?{detail}:{detail:undefined}),...(attemptAt?{attempt_at:attemptAt}:{}),...(outreachAt?{outreach_at:outreachAt}:{}),...(!previous.source&&this.runSource?{source:this.runSource,list_kind:this.runListKind}:{} )};
    this.save();
    this.emit({type:'profile', username:name, status});
  }
  async pause(seconds) {
    for(let waited=0;waited<seconds*1000 && !this.stopped;waited+=250) await new Promise(r=>setTimeout(r,250));
  }
  async openProfile(name) {
    for(let attempt=0;attempt<2;attempt++) {
      if(this.stopped) return false;
      try {
        const response=await this.page.goto(`https://www.instagram.com/${name}/`, {waitUntil:'domcontentloaded'});
        const status=response?.status();
        if(status===429 || status>=500) throw failure('SERVICE_UNAVAILABLE', `Instagram is restricted or unavailable (HTTP ${status}). Run stopped.`);
        return true;
      } catch(error) {
        if(!timedOut(error) && !networkError(error)) throw error;
        if(attempt===1) throw failure('CONNECTION', `Could not open profile after two attempts. Check your connection. ${error.message}`);
        this.emit({type:'progress',message:`@${name}: Loading failed. Retrying once without a follow click …`});
        await this.pause(3);
      }
    }
    return false;
  }
  async open() {
    if (this.context && !this.page.isClosed()) { await this.page.bringToFront(); return; }
    const lib = this.library || playwright();
    this.context = await lib.chromium.launchPersistentContext(path.join(this.dir, 'chrome'), {
      channel:'chrome', headless:false, viewport:{width:1280,height:900}, locale:'de-DE'
    });
    this.page = this.context.pages()[0] || await this.context.newPage();
    this.page.setDefaultTimeout(12000);
    await this.page.goto('https://www.instagram.com/', {waitUntil:'domcontentloaded'});
  }
  async checkBlocked(page=this.page) {
    if (/\/(challenge|checkpoint|accounts\/login|accounts\/suspended)(\/|\?|$)/.test(new URL(page.url()).pathname)) throw failure('ACCOUNT_BLOCKED','Instagram requires sign-in or a security check. Complete it in the browser.');
    const text = await page.locator('body').innerText();
    if (/try again later|versuche es später|versuch es später|action blocked|handlung blockiert|we restrict certain activity|wir schränken bestimmte aktivitäten|confirm you.?re human|bestätige, dass du ein mensch/i.test(text)) throw failure('ACCOUNT_BLOCKED','Instagram shows a restriction or security check. Run stopped.');
  }
  async verify(target) {
    target = username(target);
    if (!this.page || this.page.isClosed()) throw new Error('Open Instagram first.');
    await this.checkBlocked();
    const names = await this.page.locator('a[href]').evaluateAll(navigationProfiles);
    if (names.length===1 && names[0]!==target) throw new Error(`Signed in as @${names[0]}. Switch to @${target} in the browser.`);
    if (names.length!==1) {
      this.emit({type:'progress',message:'Profile navigation is ambiguous. Checking the target account in another tab …'});
      await this.verifyOwnership(target);
    }
    this.emit({type:'verified', username:target});
    return target;
  }
  async verifyOwnership(target) {
    if(!this.context) throw new Error('Click “Open Instagram” and sign in as the target account in Chrome.');
    const probe=await this.context.newPage();
    try {
      await probe.goto(`https://www.instagram.com/${target}/`, {waitUntil:'domcontentloaded'});
      await this.checkBlocked(probe);
      try { await probe.waitForFunction(ownProfileEvidence,target,{timeout:12000}); }
      catch {
        await this.checkBlocked(probe);
        throw new Error(`@${target} could not be verified as your account. Open your own profile in the app’s Chrome window and look for “Edit profile”. Switch to @${target} if needed, then verify again.`);
      }
    } finally {
      await probe.close().catch(()=>{});
      if(!this.page.isClosed()) await this.page.bringToFront().catch(()=>{});
    }
  }
  followingDialog(kind='following') {
    const definition=listDefinition(kind);
    // Instagram may render the title as plain text rather than an ARIA heading.
    const title=this.page.getByRole('heading',{name:definition.title})
      .or(this.page.getByText(definition.title,{exact:true}));
    return this.page.getByRole('dialog').filter({has:title}).filter({visible:true});
  }
  async openFollowingList(source,kind='following') {
    const definition=listDefinition(kind);
    // Eine vom Nutzer bereits geöffnete Gefolgt-Liste weiterverwenden. Eine
    // Follower-Liste oder die Liste eines anderen Profils ist kein Ersatz.
    const existing=this.followingDialog(kind);
    if(isSourcePage(this.page.url(),source,kind) && await existing.isVisible()) return existing;
    await this.page.goto(`https://www.instagram.com/${source}/`,{waitUntil:'domcontentloaded'});
    await this.checkBlocked();
    if(!isSourcePage(this.page.url(),source,kind)) throw new Error(`Instagram did not open @${source}. Check the profile in the app’s Chrome window.`);
    const hrefs=[`/${source}/${kind}/`,`/${source}/${kind}`,`https://www.instagram.com/${source}/${kind}/`,`https://www.instagram.com/${source}/${kind}`,`https://instagram.com/${source}/${kind}/`,`https://instagram.com/${source}/${kind}`];
    const byHref=this.page.locator(hrefs.map(h=>`a[href="${h}"]`).join(','));
    const link=this.page.getByRole('link',{name:definition.count})
      .or(this.page.getByRole('button',{name:definition.count}))
      .or(byHref).filter({visible:true});
    try {await link.first().waitFor({state:'visible',timeout:12000});}
    catch {
      await this.checkBlocked();
      throw new Error(`The ${definition.label} list for @${source} is unavailable or its link was not recognized. Click the ${definition.label} count in Chrome, then click “Read profile list” again. Alternatively, import ${definition.file}.`);
    }
    if(await link.count()!==1) throw new Error(`Multiple ${definition.label} links found. Open the intended list in Chrome, then click “Read profile list” again.`);
    if(this.stopped) throw new Error('Reading stopped.');
    await link.click();
    const dialog=this.followingDialog(kind);
    try {await dialog.waitFor({state:'visible',timeout:12000});}
    catch {await this.checkBlocked();throw new Error(`The ${definition.label} list did not appear. Open it in Chrome, then click “Read profile list” again.`);}
    return dialog;
  }
  async collect(source, target,kind='following') {
    const definition=listDefinition(kind);
    source = username(source); target = username(target);
    if (source === target) throw new Error('Source and target must be different accounts.');
    this.stopped = false;
    await this.verify(target);
    const dialog=await this.openFollowingList(source,kind);
    const profiles = new Set();
    let stagnant = 0;
    let interrupted=false;
    try {
    for (let round=0; round<240 && !this.stopped; round++) {
      if(!isSourcePage(this.page.url(),source,kind)) throw new Error("Source profile changed while reading. Please reopen the intended list.");
      await this.checkBlocked();
      const names = await dialog.locator('a[href]').evaluateAll(anchors => anchors.map(a => {
        const root=a.closest('[role="dialog"],dialog');
        const suggestion=root && [...root.querySelectorAll('h1,h2,h3,h4,span,div')].find(e => e.children.length===0 && /^(suggested for you|suggestions for you|recommended for you|vorschläge für dich|für dich empfohlen)$/i.test((e.textContent||'').trim()));
        if(suggestion && (suggestion.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING)) return null;
        const u = new URL(a.href);
        const n = u.pathname.replace(/^\/+|\/+$/g,'');
        // Profil-Link muss den Nutzernamen anzeigen, keine Avatare oder Empfehlungen außerhalb des Dialogs.
        return ['instagram.com','www.instagram.com'].includes(u.hostname) && /^[a-zA-Z0-9._]{1,30}$/.test(n) && (a.innerText||'').trim().toLowerCase() === n.toLowerCase() ? n : null;
      }).filter(Boolean));
      const before = profiles.size;
      for (const n of names) { const value=username(n); if (value!==source && value!==target) profiles.add(value); }
      stagnant = profiles.size === before ? stagnant + 1 : 0;
      this.emit({type:'progress', message:`${profiles.size} profiles read …`});
      if (stagnant>=8) break;
      await dialog.evaluate(root => {
        const scrolls = [root,...root.querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 40 && e.clientHeight > 100);
        const el=scrolls.sort((a,b) => b.scrollHeight-a.scrollHeight)[0];
        if (el) el.scrollTop += Math.max(300,el.clientHeight * .8);
      });
      await this.page.waitForTimeout(1000);
    }
    } catch(error) {
      if(!timedOut(error)) throw error;
      await this.checkBlocked();
      if(!profiles.size) throw new Error(`The ${definition.label} list disappeared or could not be recognized. Reopen it and click “Read profile list”, or import a JSON export.`);
      interrupted=true;
    }
    if (!profiles.size) throw new Error(`No profiles read. Check access to the ${definition.label} list or import ${definition.file}.`);
    return {profiles:[...profiles], partial:true, stopped:this.stopped, message:interrupted?`Reading interrupted: kept ${profiles.size} profiles. This list is incomplete. Reopen the ${definition.label} list and try again, or import a JSON export.`:'Instagram loads lists gradually. This list may be incomplete; please review it. A data export is more reliable.'};
  }
  async followOne(target, name) {
    if(!await this.openProfile(name)) return;
    await this.checkBlocked();
    const header=this.page.locator('main');
    try {await header.waitFor({state:'visible'});}
    catch(error) {
      if(!timedOut(error)) throw error;
      await this.missingFollowControl(header,name,'Profile content unavailable.');
    }
    await this.verify(target);
    if(this.audienceMaxFollowers!==undefined) {
      let evidence=null;
      try {
        const ready=await this.page.waitForFunction(instagramAudienceEvidence,name,{timeout:8000});
        await ready.dispose();
        evidence=await this.page.evaluate(instagramAudienceEvidence,name);
      } catch(error) {if(!timedOut(error)) throw error;}
      await this.checkBlocked();
      const decision=instagramAudienceDecision(evidence,this.audienceMaxFollowers);
      if(!decision.eligible) {
        this.record(target,name,'übersprungen – Profilfilter',decision.reason);
        return;
      }
    }
    let scope;
    try {scope=await this.profileActionRow(header,name);}
    catch(error) {await this.missingFollowControl(header,name,error.message);}
    const done=scope.getByRole('button', {name:FOLLOWED_BUTTON_NAME}).filter({visible:true});
    const button=scope.getByRole('button',{name:FOLLOW_BUTTON_NAME}).filter({visible:true});
    // Ein sichtbarer Profilkopf enthält während Reacts Nachladen noch nicht
    // zwingend die Aktionsbuttons. Auf beide möglichen Zustände warten.
    try {await done.or(button).first().waitFor({state:'visible',timeout:12000});}
    catch(error) {let snapshot='';try{snapshot=await scope.ariaSnapshot();}catch{}await this.missingFollowControl(header,name,`Status selection: ${error.message}. Action row: ${snapshot}`);}
    await this.checkBlocked();
    if (await done.count()) { this.record(target,name,'bereits gefolgt / angefragt'); return; }
    const matches=await button.count();
    if (matches!==1 || !await button.isVisible() || !await button.isEnabled()) {
      let snapshot='';try{snapshot=await scope.ariaSnapshot();}catch{}
      await this.missingFollowControl(header,name,`Matches: ${matches}. Action row: ${snapshot}`);
    }
    if (this.stopped) return;
    this.record(target,name,'wird geprüft'); // Vor Klick dauerhaft speichern; unklare Ergebnisse nicht wiederholen.
    try {
      await button.click();
      try {await done.first().waitFor({state:'visible', timeout:15000});}
      catch {
        await this.checkBlocked();
        // Ein rein lesendes Neuladen bestätigt auch verzögert sichtbare Erfolge.
        // Der Folgen-Button wird unter keinen Umständen erneut betätigt.
        if(this.stopped) throw new Error('Status check stopped.');
        await this.page.reload({waitUntil:'domcontentloaded'});
        await this.verify(target);
        await done.first().waitFor({state:'visible',timeout:12000});
      }
      await this.checkBlocked();
      const label=await done.first().innerText();
      this.record(target,name,/requested|angefragt|anfrage/i.test(label)?'angefragt':'gefolgt');
    } catch(e) {
      this.record(target,name,'unklar – im Profil prüfen',e.message);
      // Nur eine ausbleibende Statusbestätigung ist ein überspringbarer Profilfehler.
      // Sperren, Speicherfehler, geschlossene Browser und unbekannte Fehler bleiben fatal.
      if(e.code || !timedOut(e)) throw e;
      await this.checkBlocked();
      await this.verify(target);
      throw failure('PROFILE_UNCERTAIN', `@${name}: The follow click could not be confirmed. No repeat click; check the profile.`);
    }
  }

  async profileHeaderActionScope(main,name) {
    const valid=await main.evaluate(profileHeaderActionEvidence,{name,followPattern:FOLLOW_BUTTON_NAME.source,donePattern:FOLLOWED_BUTTON_NAME.source,followingCountPattern:FOLLOWING_COUNT_NAME.source,followersCountPattern:FOLLOWERS_COUNT_NAME.source});
    if(!valid) return null;
    const headers=main.locator('header').filter({visible:true});
    return await headers.count()===1?headers:null;
  }
  async profileActionRow(main,name) {
    if(name) {
      const privateScope=await this.profileHeaderActionScope(main,name);
      if(privateScope) return privateScope;
    }
    const messageName=/^(nachricht senden|message)$/i;
    const similarName=/^(ähnliche konten|similar accounts)$/i;
    const known=this.page.getByRole('button',{name:FOLLOWED_BUTTON_NAME}).or(this.page.getByRole('button',{name:FOLLOW_BUTTON_NAME}));
    // Nur die kleine gemeinsame Zeile mit der Nachrichten-/Konten-Schaltfläche
    // verwenden. Deren DOM-Vorfahren können selbst als Liste/Artikel markiert
    // sein; diese Rollen allein dürfen die echten Profilaktionen nicht sperren.
    const messages=main.getByRole('button',{name:messageName});
    const similar=main.getByRole('button',{name:similarName});
    try {await messages.or(similar).first().waitFor({state:'visible',timeout:12000});}
    catch(error) {
      if(name&&timedOut(error)) {
        const privateScope=await this.profileHeaderActionScope(main,name);
        if(privateScope) return privateScope;
      }
      throw error;
    }
    let marker;
    if(await messages.count()===1) marker=this.page.getByRole('button',{name:messageName});
    else if(await similar.count()===1) marker=this.page.getByRole('button',{name:similarName});
    else throw new Error('No unambiguous profile action row.');
    const rows=main.locator('div,section,header,article,li,ul').filter({has:marker}).filter({has:known}).filter({visible:true});
    const row=rows.last();
    await row.waitFor({state:'visible',timeout:12000});
    // Ein ganzer Profil-/Vorschlagsbereich ist kein hinreichender Nachweis.
    if(await row.getByRole('link',{name:FOLLOWING_COUNT_NAME}).count() || await row.locator('ul,ol,[role="list"],[role="tablist"]').count() || await row.getByRole('heading').count() || await row.getByRole('button').count()>6) throw new Error('The detected area contains more than profile actions.');
    return row;
  }
  async missingFollowControl(header,name,reason='Profile action is ambiguous or unavailable.') {
    await this.checkBlocked();
    let labels=[];
    try {
      labels=await header.getByRole('button').filter({visible:true}).evaluateAll(buttons=>buttons.map(b=>({text:(b.innerText||'').trim(),label:b.getAttribute('aria-label')||'',tag:b.tagName,role:b.getAttribute('role')||'',disabled:b.disabled||b.getAttribute('aria-disabled')==='true',ancestors:(()=>{const result=[];for(let p=b.parentElement;p&&p.tagName!=='MAIN'&&result.length<6;p=p.parentElement)result.push({tag:p.tagName,role:p.getAttribute('role')||'',buttons:p.querySelectorAll('button,[role="button"]').length,text:(p.innerText||'').slice(0,250)});return result;})()})).filter(b=>b.text||b.label));
    }catch {/* Die ursprüngliche Fehlersituation bleibt auch ohne Diagnose bestehen. */}
    fs.writeFileSync(path.join(this.dir,'last-profile-check.json'),JSON.stringify({profile:name,reason,buttons:labels,date:new Date().toISOString()},null,2),{mode:0o600});
    const detail=labels.map(b=>b.label||b.text).join(' · ').slice(0,400);
    const error=new Error(`No unambiguous Follow button is available for @${name}. No click was made. ${detail?`Visible profile buttons: ${detail}`:'Check the profile in the app’s Chrome window.'}`);
    error.code='PROFILE_MANUAL_REVIEW';
    throw error;
  }
  profileName(value) { return username(value); }
  async run({source,target,profiles,limit=10,delay=15,max_followers=1000,list_kind='following',retry_manual=false}) {
    source=this.profileName(source); target=this.profileName(target);
    if(source===target && !this.allowSameSource) throw new Error('Source and target must be different.');
    if(!Array.isArray(profiles) || !profiles.length) throw new Error('Select profiles first.');
    if(!Number.isInteger(limit)||limit<1||limit>500 || !Number.isFinite(delay)||delay<5||delay>3600) throw new Error('Per run: 1–500 profiles; delay: 5–3600 seconds.');
    if(!Number.isInteger(max_followers)||max_followers<1) throw new Error('Maximum followers must be a positive whole number.');
    this.audienceMaxFollowers=max_followers;
    this.runSource=source;
    this.runListKind=list_kind;
    this.stopped=false;
    await this.verify(target);
    const queue=[...new Set(profiles.map(value=>this.profileName(value)))].filter(n => {
      if(n===source||n===target) return false;
      const previous=this.history[`${target}/${n}`];
      const unclicked=previous?.status==='zurückgestellt – manuell prüfen'&&!previous.attempt_at&&!previous.outreach_at;
      // Keep the former explicit retry payload compatible with already-open UIs.
      // Normal runs also include pending profiles; never repeat an uncertain click.
      return retry_manual?unclicked:!previous||unclicked;
    }).sort((a,b)=>{
      // New profiles first, then the least often rechecked pending profiles.
      const priority=n=>{const h=this.history[`${target}/${n}`];return h?(h.review_retries?.length||0):-1;};
      return priority(a)-priority(b);
    }).slice(0,limit);
    let processed=0, consecutiveUnclear=0;
    const counts={followed:0,requested:0,existing:0,skipped:0,pending:0,unclear:0};
    const summary=()=>`${processed}/${queue.length} checked · ${counts.followed} followed · ${counts.requested} requested · ${counts.existing} already following/requested · ${counts.skipped} filtered · ${counts.pending} pending · ${counts.unclear} unclear`;
    try {
      for(const name of queue) {
        if(this.stopped) break;
        const previous=this.history[`${target}/${name}`];
        if(previous?.status==='zurückgestellt – manuell prüfen') {
          previous.review_retries=[...(previous.review_retries||[]),{date:new Date().toISOString(),status:previous.status,...(previous.detail?{detail:previous.detail}:{})}];
          this.save();
        }
        this.emit({type:'progress',message:`Checking ${processed+1}/${queue.length} · @${name} …`});
        try {await this.followOne(target,name);}
        catch(error) {
          if(error.code==='PROFILE_MANUAL_REVIEW') this.record(target,name,'zurückgestellt – manuell prüfen',error.message);
          else if(error.code!=='PROFILE_UNCERTAIN') throw error;
        }
        const status=this.history[`${target}/${name}`]?.status;
        if(status==='gefolgt') counts.followed++;
        else if(status==='angefragt') counts.requested++;
        else if(status==='bereits gefolgt / angefragt') counts.existing++;
        else if(status==='zurückgestellt – manuell prüfen') counts.pending++;
        else if(status==='übersprungen – Profilfilter') counts.skipped++;
        else if(status==='unklar – im Profil prüfen') counts.unclear++;
        else if(this.stopped) break;
        processed++;
        consecutiveUnclear=status==='unklar – im Profil prüfen'?consecutiveUnclear+1:0;
        if(consecutiveUnclear>=3) throw failure('REPEATED_UNCERTAIN','Three consecutive click results are unclear. Check Instagram before continuing.');
        this.emit({type:'progress',message:`${summary()} · @${name}`});
        if(this.stopped) break;
        if(processed<queue.length) await this.pause(delay);
      }
    } catch(error) {
      error.message+=` Current run: ${summary()}.`;
      throw error;
    }
    return {processed,counts,stopped:this.stopped,message:queue.length ? `${this.stopped?'Run stopped.':'Run complete.'} ${summary()}.` : retry_manual?'No eligible skipped profiles selected. Only manual-review entries without a prior click can be retried.':'No pending profiles: selected accounts have already been handled or excluded.'};
  }

  async close() { this.stopped=true; await this.context?.close(); }
}
module.exports={playwright,username,importProfiles,navigationProfiles,ownProfileEvidence,FOLLOWING_COUNT_NAME,FOLLOWING_DIALOG_NAME,FOLLOWERS_COUNT_NAME,FOLLOWERS_DIALOG_NAME,listDefinition,FOLLOWED_BUTTON_NAME,FOLLOW_BUTTON_NAME,isSourcePage,Transfer,exactFollowerCount,instagramAudienceEvidence,instagramAudienceDecision,profileHeaderActionEvidence};
