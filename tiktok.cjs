const {Transfer,playwright}=require('./core.cjs');
function error(code,message){return Object.assign(new Error(message),{code});}
function tiktokUsername(value){
 if(typeof value!=='string')throw new Error('TikTok username is missing.');
 let name=value.trim();
 if(/^https?:\/\//i.test(name)){
  const url=new URL(name);
  if(!['www.tiktok.com','tiktok.com'].includes(url.hostname.toLowerCase()) || !/^\/@[^/]+\/?$/.test(url.pathname))throw new Error('Use a TikTok profile link or @username.');
  name=url.pathname.replace(/^\/@|\/$/g,'');
 }
 name=name.replace(/^@/,'').toLowerCase();
 if(!/^[a-z0-9._]{1,24}$/.test(name) || name.endsWith('.'))throw new Error('Invalid TikTok username.');
 return name;
}
function importTikTok(text,kind='followers'){
 if(!['following','followers'].includes(kind))throw new Error('Choose Following or Followers.');
 let data;
 try{data=JSON.parse(text);}catch{return [...new Set(text.split(/[\s,;]+/).filter(Boolean).map(tiktokUsername))];}
 if(Array.isArray(data) && data.every(v=>typeof v==='string'))return [...new Set(data.map(tiktokUsername))];
 // Select only the requested relationship category, never unrelated archive usernames.
 const matches=[];
 const visit=node=>{if(!node || typeof node!=='object')return;for(const [key,value] of Object.entries(node)){
  const label=key.replace(/[\s_-]/g,'').toLowerCase();
  if((kind==='followers'&&['follower','followers','followerlist','followerslist'].includes(label)) || (kind==='following'&&['following','followinglist'].includes(label)))matches.push(value);
  else if(!Array.isArray(value))visit(value);
 }};
 visit(data);
 const names=[];
 const extract=node=>{if(!node||typeof node!=='object')return; if(typeof node.Username==='string')names.push(tiktokUsername(node.Username));else if(typeof node.username==='string')names.push(tiktokUsername(node.username));for(const value of Object.values(node))if(value&&typeof value==='object')extract(value);};
 matches.forEach(extract);
 if(!names.length)throw new Error(`No ${kind} found. Import a TikTok JSON export or a text list of TikTok @usernames.`);
 return [...new Set(names)];
}
function ownTikTokProfile(target){
 if(!['www.tiktok.com','tiktok.com'].includes(location.hostname)||location.pathname.replace(/\/$/,'')!==`/@${target}`)return false;
 const visible=e=>e&&e.getClientRects().length;
 const title=document.querySelector('[data-e2e="user-title"]');
 if(!visible(title)||title.textContent.trim().replace(/^@/,'').toLowerCase()!==target)return false;
 return [...document.querySelectorAll('button,a,[role="button"]')].some(e=>visible(e)&&/^(edit profile|profil bearbeiten)$/i.test((e.innerText||'').trim()));
}
class TikTokTransfer extends Transfer{
 async open(){
  if(this.context&&this.page&&!this.page.isClosed()){await this.page.bringToFront();return;}
  this.context=await (this.library||playwright()).chromium.launchPersistentContext(require('node:path').join(this.dir,'chrome'),{channel:'chrome',headless:false,viewport:{width:1280,height:900},locale:'en-US'});
  this.page=this.context.pages()[0]||await this.context.newPage();this.page.setDefaultTimeout(12000);
  // Let TikTok restore the persistent session instead of forcing a new login.
  await this.page.goto('https://www.tiktok.com/',{waitUntil:'domcontentloaded'});
 }
 async checkBlocked(page=this.page){
  if(!page||page.isClosed())throw error('BROWSER_CLOSED','TikTok browser is closed. Click “Open TikTok”.');
  const text=await page.locator('body').innerText();
  if(/maximum (?:number of )?attempts reached|too many attempts|zu viele (?:anmelde)?versuche/i.test(text))throw error('ACCOUNT_BLOCKED','TikTok is limiting login attempts in this app browser. No retry was made. Keep any working browser sessions signed in.');
  if(/too many attempts|following too fast|too fast|try again later|zu schnell|zu viele versuche|versuche es später|verify to continue|verify you are human|complete the captcha|bestätige.*mensch|drag the slider|ziehe den schieberegler/i.test(text)||await page.locator('[id*="captcha"],iframe[src*="captcha"]').filter({visible:true}).count())throw error('ACCOUNT_BLOCKED','TikTok shows a restriction or security check. Complete it in the browser; the run is stopped.');
  if(new URL(page.url()).pathname.startsWith('/login'))throw error('SIGN_IN','Sign in to TikTok in the app browser, then verify your account.');
 }
 async verify(target){
  target=tiktokUsername(target);
  if(!this.context||!this.page||this.page.isClosed())throw error('BROWSER_CLOSED','Open TikTok first.');
  await this.checkBlocked();
  const probe=await this.context.newPage();
  try{
   await probe.goto(`https://www.tiktok.com/@${target}`,{waitUntil:'domcontentloaded'});await this.checkBlocked(probe);
   try{await probe.waitForFunction(ownTikTokProfile,target,{timeout:12000});}catch{await this.checkBlocked(probe);throw error('ACCOUNT_CHECK',`Could not verify @${target} as your signed-in TikTok account. Open your own profile and check for “Edit profile”.`);}
  }finally{await probe.close().catch(()=>{});if(!this.page.isClosed())await this.page.bringToFront().catch(()=>{});}
  this.emit({type:'verified',username:target});return target;
 }
 async openProfile(name){
  name=tiktokUsername(name);
  for(let attempt=0;attempt<2;attempt++){
   if(this.stopped)return false;
   try{
    const response=await this.page.goto(`https://www.tiktok.com/@${name}`,{waitUntil:'domcontentloaded'});
    if(response?.status()===429||response?.status()>=500)throw error('SERVICE_UNAVAILABLE','TikTok is restricted or unavailable. Run stopped.');
    return true;
   }catch(e){if(e.code||!(/Timeout|net::ERR_|ECONN|ENOTFOUND/i.test(e.message)))throw e;if(attempt)throw error('CONNECTION','TikTok could not load after two attempts. Check your connection.');await this.pause(3);}
  }
 }
 async profileTitle(name){
  const title=this.page.locator('[data-e2e="user-title"]').filter({visible:true});
  await title.waitFor({state:'visible'});
  if(new URL(this.page.url()).pathname.replace(/\/$/,'')!==`/@${name}` || tiktokUsername(await title.innerText())!==name)throw error('PROFILE_IDENTITY','TikTok profile identity could not be confirmed. Run stopped.');
 }
 async collect(source,target,kind='followers'){
  source=tiktokUsername(source);target=tiktokUsername(target);
  if(!['following','followers'].includes(kind))throw new Error('Choose Following or Followers.');
  this.stopped=false;await this.verify(target);
  if(!await this.openProfile(source))return {profiles:[],stopped:true,message:'Reading stopped.'};
  await this.checkBlocked();await this.profileTitle(source);
  const trigger=this.page.locator(`[data-e2e="${kind==='followers'?'followers':'following'}-count"]`).filter({visible:true});
  if(await trigger.count()!==1)throw new Error(`TikTok ${kind} control is unavailable. The list may be private or unavailable on the web.`);
  await trigger.click();
  // TikTok's observed web popup has a source heading and Close_button,
  // but no dialog role or semantic tab roles. Require all three markers.
  const heading=this.page.getByRole('heading',{name:source,exact:true});
  const close=this.page.getByRole('button',{name:/^(Close_button|Close|Schließen)$/i});
  const links=this.page.locator('a[href*="/@"]');
  const dialog=this.page.locator('[role="dialog"],div,section').filter({has:heading}).filter({has:close}).filter({has:links}).filter({visible:true}).last();
  try{await dialog.waitFor({state:'visible'});}catch{await this.checkBlocked();throw new Error(`TikTok did not expose a readable ${kind} popup. The list may be unavailable.`);}
  const expected=kind==='followers'?/^(followers|follower(?:\*innen|:innen)?)$/i:/^(following|gefolgt)$/i;
  const tab=dialog.getByText(expected,{exact:true}).filter({visible:true});
  if(await tab.count()!==1)throw new Error(`Cannot identify TikTok's ${kind} tab. No list was imported.`);
  // Select the requested relationship explicitly; never read the Suggested tab.
  await tab.click();
  const names=new Set();let stagnant=0,interrupted=false;
  try{for(let round=0;round<240&&!this.stopped;round++){
   await this.checkBlocked();
   const links=await dialog.locator('a[href]').evaluateAll(anchors=>anchors.filter(a=>a.getClientRects().length).map(a=>({href:a.href,text:(a.innerText||'').trim()})));
   const before=names.size;
   for(const link of links){try{const u=new URL(link.href);if(!['www.tiktok.com','tiktok.com'].includes(u.hostname)||!/^\/@[^/]+\/?$/.test(u.pathname))continue;const n=tiktokUsername(link.href);if(link.text.split(/\s+/).some(t=>t.replace(/^@/,'').toLowerCase()===n)&&n!==source&&n!==target)names.add(n);}catch{}}
   stagnant=names.size===before?stagnant+1:0;this.emit({type:'progress',message:`${names.size} TikTok ${kind} read …`});if(stagnant>=8)break;
   await dialog.evaluate(root=>{const scrolls=[root,...root.querySelectorAll('*')].filter(e=>e.scrollHeight>e.clientHeight+40&&e.clientHeight>100);const el=scrolls.sort((a,b)=>b.scrollHeight-a.scrollHeight)[0];if(el)el.scrollTop+=Math.max(300,el.clientHeight*.8);});await this.pause(1);
  }}catch(e){await this.checkBlocked();if(!/Timeout/i.test(e.message)||!names.size)throw e;interrupted=true;}
  if(!names.size)throw new Error('No TikTok accounts could be read. The list may be unavailable; try an export.');
  return {profiles:[...names],partial:true,stopped:this.stopped,message:`${interrupted?'Reading interrupted. ':''}${names.size} TikTok ${kind} loaded. Web lists may be incomplete.`};
 }
 async followOne(target,name){
  target=tiktokUsername(target);name=tiktokUsername(name);
  if(!await this.openProfile(name))return;await this.checkBlocked();await this.verify(target);
  try{await this.profileTitle(name);}catch(e){if(e.code)throw e;await this.checkBlocked();throw error('PROFILE_MANUAL_REVIEW',`@${name}: TikTok profile unavailable; no click.`);}
  const control=this.page.locator('[data-e2e="follow-button"]').filter({visible:true});
  if(await control.count()!==1)throw error('PROFILE_MANUAL_REVIEW',`@${name}: no unique TikTok profile follow control; no click.`);
  const done=/^(following|friends|requested|gefolgt|freunde|angefragt)$/i;
  const label=(await control.innerText()).trim();
  if(done.test(label)){this.record(target,name,'bereits gefolgt / angefragt');return;}
  if(!/^(follow|follow back|folgen|zurückfolgen)$/i.test(label)||!await control.isEnabled())throw error('PROFILE_MANUAL_REVIEW',`@${name}: unrecognized TikTok profile control; no click.`);
  if(this.stopped)return;this.record(target,name,'wird geprüft');
  try{
   await control.click();
   const confirmed=this.page.locator('[data-e2e="follow-button"]').filter({visible:true}).filter({hasText:done});
   await confirmed.waitFor({state:'visible',timeout:15000});await this.checkBlocked();
   const result=(await confirmed.innerText()).trim();this.record(target,name,/requested|angefragt/i.test(result)?'angefragt':'gefolgt');
  }catch(e){
   this.record(target,name,'unklar – im Profil prüfen',e.message);
   if(e.code||!/Timeout/i.test(e.message))throw e;
   await this.checkBlocked();await this.verify(target);
   throw error('PROFILE_UNCERTAIN',`@${name}: TikTok follow result unclear. No repeat click.`);
  }
 }
 async run(payload){
  const normalized={...payload,source:tiktokUsername(payload.source),target:tiktokUsername(payload.target),profiles:payload.profiles.map(tiktokUsername)};
  try{return await super.run(normalized);}catch(e){e.message=e.message.replaceAll('Instagram','TikTok');throw e;}
 }
}
module.exports={TikTokTransfer,tiktokUsername,importTikTok,ownTikTokProfile};
