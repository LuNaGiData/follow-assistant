const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Transfer,username,importProfiles,navigationProfiles,ownProfileEvidence,FOLLOWING_COUNT_NAME,FOLLOWED_BUTTON_NAME,FOLLOW_BUTTON_NAME,isSourcePage}=require('./core.cjs');
const temporary=()=>fs.mkdtempSync(path.join(os.tmpdir(),'ground-control-test-'));

test('Live Instagram header: hash follower counter, exact title, no mutual follower links',()=>{
  const {instagramAudienceEvidence}=require('./core.cjs');
  const vm=require('node:vm');
  const visible={getClientRects:()=>[{}]};
  const heading={...visible,innerText:'sample'};
  const title={...visible,getAttribute:()=> '415'};
  const anchor={...visible,href:'https://www.instagram.com/sample/#',innerText:'415 Follower',getAttribute:key=>key==='href'?'#':null,querySelectorAll:()=>[title]};
  const mutual={...anchor,href:'https://www.instagram.com/sample/followers/mutualOnly',innerText:'alice + 2 weitere Personen sind Follower',getAttribute:key=>key==='href'?'/sample/followers/mutualOnly':null};
  const header={...visible,querySelectorAll:selector=>selector==='h1,h2'?[heading]:selector==='a[href]'?[anchor,mutual]:[]};
  const context={URL,location:{pathname:'/sample/',href:'https://www.instagram.com/sample/',origin:'https://www.instagram.com'},document:{querySelectorAll:()=>[header]}};
  const result=vm.runInNewContext(`(${instagramAudienceEvidence.toString()})('sample')`,context);
  assert.deepEqual(JSON.parse(JSON.stringify(result)),{verified:false,countTexts:['415']});
  context.location.pathname='/another/';
  assert.equal(vm.runInNewContext(`(${instagramAudienceEvidence.toString()})('sample')`,context),null);
});

test('Audience filter uses exact counts and excludes verified, large and unreadable profiles',()=>{
  const {exactFollowerCount,instagramAudienceDecision:decide}=require('./core.cjs');
  for(const [text,count] of [['999 followers',999],['1.000 Follower',1000],['1,001',1001],['1\u202f000',1000]]) assert.equal(exactFollowerCount(text),count);
  for(const text of ['1K','1.0K followers','1,2 Tsd.','1.2','-10','followers','']) assert.equal(exactFollowerCount(text),null);
  assert.equal(decide({verified:false,countTexts:['1000']},1000).eligible,true);
  assert.equal(decide({verified:false,countTexts:['1001']},1000).eligible,false);
  assert.equal(decide({verified:true,countTexts:['50']},1000).eligible,false);
  for(const evidence of [null,{countTexts:['10']},{verified:false,countTexts:['1K']},{verified:false,countTexts:['999','1001']}]) assert.equal(decide(evidence,1000).eligible,false);
});

test('Audience filter stops before any profile action and remembers skipped profiles',async()=>{
  const dir=temporary();
  try {
    const t=new Transfer(dir);t.verify=async()=>{};t.checkBlocked=async()=>{};t.openProfile=async()=>true;t.pause=async()=>{};
    let evidence={verified:true,countTexts:['100']},inspections=0;
    t.page={locator:()=>({waitFor:async()=>{}}),waitForFunction:async()=>({dispose:async()=>{}}),evaluate:async()=>{inspections++;return evidence;}};
    t.profileActionRow=async()=>assert.fail('No follow controls may be used for excluded profiles');
    const payload={source:'demo.collective',target:'demo.band',profiles:['verified','large','unknown'],limit:3,delay:5};
    const inspect=t.page.evaluate;
    t.page.evaluate=async(fn,name)=>{evidence=name==='verified'?{verified:true,countTexts:['100']}:name==='large'?{verified:false,countTexts:['1001']}:null;return inspect();};
    const result=await t.run(payload);
    assert.equal(result.counts.skipped,3);assert.equal(result.counts.followed,0);assert.equal(inspections,3);
    assert.match(t.history['demo.band/large'].detail,/1001.*1000/);
    await t.run(payload);assert.equal(inspections,3);
    await assert.rejects(t.run({...payload,max_followers:0}),/Maximum followers/);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Manuelle Prüfung: Profilfehler überspringen; unbekannte und globale Fehler stoppen',async()=>{
  const dir=temporary();
  try {
    const transfer=new Transfer(dir);transfer.verify=async()=>{};
    const calls=[];
    transfer.followOne=async(target,name)=>{calls.push(name);if(name==='privateprofile'){const error=new Error('Kein Klick');error.code='PROFILE_MANUAL_REVIEW';throw error;}transfer.record(target,name,'gefolgt');};
    await transfer.run({source:'demo.source',target:'demo.band',profiles:['privateprofile','nextprofile'],limit:1,delay:5});
    assert.deepEqual(calls,['privateprofile']);
    assert.equal(transfer.history['demo.band/privateprofile'].status,'zurückgestellt – manuell prüfen');
    await transfer.run({source:'demo.source',target:'demo.band',profiles:['privateprofile','nextprofile'],limit:1,delay:5});
    assert.deepEqual(calls,['privateprofile','nextprofile']);
    transfer.followOne=async()=>{throw new Error('Instagram-Sperre oder Ergebnis unklar');};
    await assert.rejects(transfer.run({source:'demo.source',target:'demo.band',profiles:['blocked','never'],limit:2,delay:5}),/Instagram-Sperre/);
    assert.equal(transfer.history['demo.band/blocked'],undefined);
    assert.equal(transfer.history['demo.band/never'],undefined);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Aktionszeile: Nachrichten-Zeile verwenden und ganze Profil-/Vorschlagsbereiche ablehnen',async()=>{
  const dir=temporary();
  try {
    const transfer=new Transfer(dir);
    let statistics=0,lists=0,headings=0,buttons=3,filters=0;
    const row={waitFor:async()=>{},getByRole:role=>({count:async()=>role==='link'?statistics:role==='heading'?headings:buttons}),locator:()=>({count:async()=>lists})};
    const rows={filter:()=>{filters++;return rows;},last:()=>row};
    const marker={count:async()=>1,or:()=>({first:()=>({waitFor:async()=>{}})})};
    const main={getByRole:()=>marker,locator:()=>rows};
    transfer.page={getByRole:()=>({or:()=>({})})};
    assert.equal(await transfer.profileActionRow(main),row);assert.equal(filters,3);
    statistics=1;await assert.rejects(transfer.profileActionRow(main),/more than profile actions/);
    statistics=0;lists=1;await assert.rejects(transfer.profileActionRow(main),/more than profile actions/);
    lists=0;headings=1;await assert.rejects(transfer.profileActionRow(main),/more than profile actions/);
    headings=0;buttons=7;await assert.rejects(transfer.profileActionRow(main),/more than profile actions/);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Folgen-Button: bekannte Icon-Zusätze ohne Verwechslung mit Gefolgt',()=>{
  for(const name of ['Folgen','Auch folgen','Follow back','Folgen „Pfeil nach unten“-Symbol','Auch folgen „Pfeil nach unten“-Symbol']) assert.equal(FOLLOW_BUTTON_NAME.test(name),true,name);
  for(const name of ['Gefolgt','Following','Following 12','Entfolgen','Follow someone else','Follower entfernen']) assert.equal(FOLLOW_BUTTON_NAME.test(name),false,name);
});

test('Profilbuttons: auf Nachladen warten und fehlende Buttons ohne Klick diagnostizieren',async()=>{
  const dir=temporary();
  try {
    const transfer=new Transfer(dir);
    transfer.verify=async()=>{};transfer.checkBlocked=async()=>{};
    let ready=false,followed=false,clicks=0,missing=false;
    const readiness={first:()=>({waitFor:async()=>{if(missing)throw new Error('Timeout');ready=true;}})};
    const done={and:()=>done,filter:()=>done,or:()=>readiness,count:async()=>{assert.equal(ready,true);return followed?1:0;},first:()=>({waitFor:async()=>assert.equal(followed,true),innerText:async()=> 'Gefolgt'})};
    const button={and:()=>button,filter:()=>button,count:async()=>{assert.equal(ready,true);return 1;},isVisible:async()=>true,isEnabled:async()=>true,click:async()=>{assert.equal(ready,true);clicks++;followed=true;}};
    const diagnostics={filter:()=>diagnostics,evaluateAll:async()=>[{text:'Nachricht senden',label:''}]};
    const header={waitFor:async()=>{},locator:()=>({}),getByRole:(_,options)=>!options?diagnostics:(options.name.test('Angefragt')?done:button)};
    transfer.page={goto:async()=>{},locator:()=>header};
    transfer.profileActionRow=async()=>header;
    await transfer.followOne('demo.band','delayedbuttons');
    assert.equal(clicks,1);assert.equal(transfer.history['demo.band/delayedbuttons'].status,'gefolgt');
    missing=true;ready=false;
    await assert.rejects(transfer.followOne('demo.band','missingbuttons'),/Visible profile buttons: Nachricht senden/);
    assert.equal(clicks,1);
    assert.equal(transfer.history['demo.band/missingbuttons'],undefined);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'last-profile-check.json'),'utf8')).profile,'missingbuttons');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Follow-Status: tatsächlich beobachteter Name mit Pfeil-Symbol und keine Profilzähler',()=>{
  for(const label of ['Gefolgt „Pfeil nach unten“-Symbol','Gefolgt','Angefragt','Following Down chevron icon','Requested','Anfrage gesendet']) assert.equal(FOLLOWED_BUTTON_NAME.test(label),true,label);
  for(const label of ['Gefolgt 2.709','Following   2709','2.709 Gefolgt','Folgen','Auch folgen','FollowingSomeone','Entfolgen']) assert.equal(FOLLOWED_BUTTON_NAME.test(label),false,label);
});

test('Gefolgt-Link: aktueller Zählertext; Follower und Entfolgen-Buttons ausschließen',()=>{
  for(const label of ['2.709 Gefolgt','2,709 following','Following 2,709','2\u202f709\nGefolgt','2.7K following','123 abonniert']) assert.equal(FOLLOWING_COUNT_NAME.test(label),true,label);
  for(const label of ['416 Follower','416 followers','Gefolgt','Following','Folgen','Auch folgen','Nachricht senden']) assert.equal(FOLLOWING_COUNT_NAME.test(label),false,label);
  assert.equal(isSourcePage('https://www.instagram.com/demo.source/#','demo.source'),true);
  assert.equal(isSourcePage('https://www.instagram.com/demo.source/following/','demo.source'),true);
  assert.equal(isSourcePage('https://www.instagram.com/demo.source/followers/','demo.source'),false);
  assert.equal(isSourcePage('https://www.instagram.com/other/','demo.source'),false);
  assert.equal(isSourcePage('https://evil.test/demo.source/','demo.source'),false);
});

test('Gefolgt-Liste: geöffnete Liste erhalten, #-Link über Namen öffnen, Fehler erklären',async()=>{
  const dir=temporary();
  try {
    const transfer=new Transfer(dir);
    let opened=true,visits=0,clicks=0,count=1,timeout=false;
    const dialog={isVisible:async()=>opened,waitFor:async()=>assert.equal(opened,true)};
    transfer.followingDialog=()=>dialog;
    transfer.checkBlocked=async()=>{};
    const trigger={or:()=>trigger,filter:()=>trigger,first:()=>trigger,waitFor:async()=>{if(timeout)throw new Error('Timeout');},count:async()=>count,click:async()=>{clicks++;opened=true;}};
    transfer.page={url:()=> 'https://www.instagram.com/demo.source/',goto:async()=>visits++,locator:()=>trigger,getByRole:(role,options)=>{
      assert(['link','button'].includes(role));
      assert.equal(options.name.test('2.709 Gefolgt'),true);
      return trigger;
    }};
    assert.equal(await transfer.openFollowingList('demo.source'),dialog);
    assert.equal(visits,0);assert.equal(clicks,0);
    opened=false;
    assert.equal(await transfer.openFollowingList('demo.source'),dialog);
    assert.equal(visits,1);assert.equal(clicks,1);
    opened=false;count=2;
    await assert.rejects(transfer.openFollowingList('demo.source'),/Multiple Following links/);
    assert.equal(clicks,1);
    count=0;timeout=true;
    await assert.rejects(transfer.openFollowingList('demo.source'),/Click the Following count/);
    assert.equal(clicks,1);assert.deepEqual(transfer.history,{});
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Kontonavigation: Profilbild ohne Text, aria-label und Ausschluss von Feed-Profilen',()=>{
  function anchor({name='demo.band',text='',label='',nav=false,image=false,content=false,visible=true,host='www.instagram.com'}={}) {
    return {href:`https://${host}/${name}/`,innerText:text,parentElement:null,
      getClientRects:()=>visible?[{}]:[],
      getAttribute:key=>key==='aria-label'?label:'',
      closest:selector=>selector==='nav,[role="navigation"]'?(nav?{}:null):(content?{}:null),
      querySelector:selector=>selector==='img'&&image?{}:null};
  }
  assert.deepEqual(navigationProfiles([anchor({nav:true,image:true})]),['demo.band']);
  assert.deepEqual(navigationProfiles([anchor({label:'Profil'})]),['demo.band']);
  assert.deepEqual(navigationProfiles([anchor({text:'Profile'})]),['demo.band']);
  assert.deepEqual(navigationProfiles([anchor({image:true}),anchor({image:true,content:true,text:'Profil'}),anchor({text:'Profil',visible:false}),anchor({text:'Profil',host:'evil.test'})]),[]);
  assert.deepEqual(navigationProfiles([anchor({text:'Profil'}),anchor({nav:true,image:true})]),['demo.band']);
  const compact=anchor({image:true});
  compact.parentElement={tagName:'DIV',parentElement:null,querySelector:()=>null,querySelectorAll:()=>['/','/explore/','/direct/inbox/'].map(p=>({href:'https://www.instagram.com'+p}))};
  assert.deepEqual(navigationProfiles([compact]),['demo.band']);
});

test('Eigene Profilseite: URL und Profilbild allein beweisen keine Kontoinhaberschaft',()=>{
  const oldDocument=global.document,oldLocation=global.location;
  let edit=true,heading='demo.band',visible=true,editOrigin='https://www.instagram.com';
  global.location={hostname:'www.instagram.com',origin:'https://www.instagram.com',pathname:'/demo.band/'};
  global.document={querySelectorAll:()=>[{getClientRects:()=>visible?[{}]:[],querySelectorAll:selector=>selector==='a[href]'?(edit?[{href:editOrigin+'/accounts/edit/',getClientRects:()=>[{}]}]:[]):[{innerText:heading}]}]};
  try {
    assert.equal(ownProfileEvidence('demo.band'),true);
    edit=false;assert.equal(ownProfileEvidence('demo.band'),false);
    edit=true;heading='demo.source';assert.equal(ownProfileEvidence('demo.band'),false);
    heading='demo.band';visible=false;assert.equal(ownProfileEvidence('demo.band'),false);
    visible=true;editOrigin='https://evil.test';assert.equal(ownProfileEvidence('demo.band'),false);
  } finally {if(oldDocument===undefined)delete global.document;else global.document=oldDocument;if(oldLocation===undefined)delete global.location;else global.location=oldLocation;}
});

test('Kontoprüfung: zweiter Tab, korrekter Kontext, Aufräumen und Ablehnung falscher Konten',async()=>{
  const dir=temporary();
  try {
    const transfer=new Transfer(dir);
    let nav=[],closed=0,front=0,probes=0,fail=false;
    transfer.checkBlocked=async()=>{};
    transfer.page={isClosed:()=>false,bringToFront:async()=>front++,locator:()=>({evaluateAll:async()=>nav})};
    const original=transfer.page;
    transfer.context={newPage:async()=>{
      probes++;
      return {goto:async url=>assert.equal(url,'https://www.instagram.com/demo.band/'),waitForFunction:async(fn,target)=>{assert.equal(fn,ownProfileEvidence);assert.equal(target,'demo.band');if(fail)throw new Error('Timeout');},close:async()=>closed++};
    }};
    assert.equal(await transfer.verify('demo.band'),'demo.band');
    assert.equal(transfer.page,original);assert.equal(closed,1);assert.equal(front,1);
    fail=true;
    await assert.rejects(transfer.verify('demo.band'),/could not be verified as your account/);
    assert.equal(closed,2);assert.equal(front,2);
    nav=['demo.source'];
    await assert.rejects(transfer.verify('demo.band'),/Signed in as @demo.source/);
    assert.equal(probes,2);
    nav=['demo.band'];
    assert.equal(await transfer.verify('demo.band'),'demo.band');
    assert.equal(probes,2);assert.deepEqual(transfer.history,{});
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Import: Instagram-Export, Links, Deduplizierung, fremde Domains',()=>{
  assert.equal(username('https://www.instagram.com/Demo.Source/?x=1'),'demo.source');
  assert.equal(username('@demo.band'),'demo.band');
  assert.throws(()=>username('https://instagram.com.evil.test/demo.source/'));
  assert.throws(()=>username('https://instagram.com/p/123/'));
  assert.deepEqual(importProfiles(JSON.stringify({relationships_following:[{title:'',string_list_data:[{value:'Alice'}]},{title:'bob',string_list_data:[]},{title:'alice'}]})),['alice','bob']);
  assert.deepEqual(importProfiles('@alice\nhttps://instagram.com/bob/\n@alice'),['alice','bob']);
  assert.deepEqual(importProfiles('["alice","bob"]'),['alice','bob']);
  assert.throws(()=>importProfiles('{"followers":[]}'));
  assert.throws(()=>importProfiles(''));
});

test('Historie: nach Neustart keine Wiederholung; beschädigte Datei stoppt',()=>{
  const dir=temporary();
  try{
    const a=new Transfer(dir);a.record('demo.band','alice','wird geprüft');
    const b=new Transfer(dir);
    assert.equal(b.history['demo.band/alice'].status,'wird geprüft');
    fs.writeFileSync(path.join(dir,'history.json'),'kaputt');
    assert.throws(()=>new Transfer(dir));
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Lauf: Auswahl, Limit, Zielkonto, Historie und Stopp',async()=>{
  const dir=temporary();
  try{
    const transfer=new Transfer(dir);
    transfer.verify=async target=>assert.equal(target,'demo.band');
    const calls=[];
    transfer.followOne=async(target,name)=>{calls.push(name);transfer.record(target,name,'gefolgt');};
    await transfer.run({source:'demo.source',target:'demo.band',profiles:['demo.source','demo.band','alice','alice','bob'],limit:1,delay:5});
    assert.deepEqual(calls,['alice']);
    transfer.followOne=async(target,name)=>{calls.push(name);transfer.record(target,name,'gefolgt');transfer.stopped=true;};
    await transfer.run({source:'demo.source',target:'demo.band',profiles:['alice','bob','charlie'],limit:10,delay:5});
    assert.deepEqual(calls,['alice','bob']);
    await assert.rejects(transfer.run({source:'demo.source',target:'demo.source',profiles:['alice']}));
    transfer.verify=async()=>{throw new Error('Falsches Zielkonto');};
    await assert.rejects(transfer.run({source:'demo.source',target:'demo.band',profiles:['charlie']}),/Falsches Zielkonto/);
    assert.deepEqual(calls,['alice','bob']);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Folgen-Steuerung: Symbolzusatz, Lesebestätigung nach Reload und kein zweiter Klick',async()=>{
  const dir=temporary();
  try{
    const transfer=new Transfer(dir);
    let state='Folgen';let clicks=0;let wrong=false;let reloads=0;let delayed=false;
    const done={and:()=>done,filter:()=>done,or:()=>({first:()=>({waitFor:async()=>{}})}),count:async()=>FOLLOWED_BUTTON_NAME.test(state)?1:0,first:()=>({waitFor:async()=>{if(!FOLLOWED_BUTTON_NAME.test(state)) throw new Error('Timeout: Kein bestätigter Status');},innerText:async()=>state})};
    const button={and:()=>button,filter:()=>button,count:async()=>1,isVisible:async()=>true,isEnabled:async()=>true,click:async()=>{clicks++;state=wrong||delayed?'Unklar':'Gefolgt „Pfeil nach unten“-Symbol';}};
    transfer.page={goto:async()=>{},reload:async()=>{reloads++;if(delayed)state='Angefragt';},locator:()=>({waitFor:async()=>{},locator:()=>({}),getByRole:(_,options)=>options.name.test('Angefragt')?done:button})};
    transfer.verify=async()=>{};transfer.checkBlocked=async()=>{};
    transfer.profileActionRow=async()=>transfer.page.locator('main');
    await transfer.followOne('demo.band','alice');
    assert.equal(clicks,1);
    assert.equal(transfer.history['demo.band/alice'].status,'gefolgt');
    await transfer.followOne('demo.band','existing');
    assert.equal(clicks,1);
    assert.equal(transfer.history['demo.band/existing'].status,'bereits gefolgt / angefragt');
    state='Folgen';delayed=true;
    await transfer.followOne('demo.band','delayed');
    assert.equal(clicks,2);assert.equal(reloads,1);
    assert.equal(transfer.history['demo.band/delayed'].status,'angefragt');
    delayed=false;
    state='Folgen';wrong=true;
    await assert.rejects(transfer.followOne('demo.band','uncertain'),/could not be confirmed/);
    assert.equal(clicks,3);assert.equal(reloads,2);
    assert.equal(transfer.history['demo.band/uncertain'].status,'unklar – im Profil prüfen');
    transfer.verify=async()=>{throw new Error('Falsches Konto');};state='Folgen';
    await assert.rejects(transfer.followOne('demo.band','wrong'),/Falsches Konto/);
    assert.equal(clicks,3);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Browser-Fixtures: Konto-Prüfung, Follow, bestehende Anfrage, unklarer Klick, Sperre', {skip:process.env.GC_BROWSER_TESTS!=='1'?'Optional: GC_BROWSER_TESTS=1 außerhalb der GUI-Sandbox setzen.':false}, async()=>{
  let lib;
  lib=require('playwright');
  const browser=await lib.chromium.launch({headless:true});
  const dir=temporary();
  try{
    const context=await browser.newContext();
    let account='demo.band';
    const clicked=[];
    await context.exposeBinding('recordClick',(_,name)=>clicked.push(name));
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      assert.equal(url.hostname,'www.instagram.com'); // Keine Anfrage erreicht Instagram.
      const name=url.pathname.split('/')[1];
      const label=name==='existing'?'Angefragt':'Folgen';
      const body=name==='blocked'?'Versuche es später erneut.':'';
      const script=name==='uncertain'?`this.disabled=true;window.recordClick('${name}');`:`this.textContent='Gefolgt';this.setAttribute('aria-label','Gefolgt „Pfeil nach unten“-Symbol');window.recordClick('${name}');`;
      await route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html><head><meta charset="utf-8"></head><body><nav><a href='/${account}/'>Profil</a></nav><main><header><h1>${name}</h1><button>Biografie mehr</button></header><div><button onclick="${script}">${label}</button><button>Nachricht senden</button></div><ul><li><button>Folgen</button></li></ul>${body}</main></body></html>`});
    });
    const transfer=new Transfer(dir);
    transfer.context=context;transfer.page=await context.newPage();transfer.page.setDefaultTimeout(500);
    await transfer.page.goto('https://www.instagram.com/alice/');
    assert.equal(await transfer.verify(account),account);
    await transfer.followOne(account,'alice');
    assert.equal(transfer.history[`${account}/alice`].status,'gefolgt');
    await transfer.followOne(account,'existing');
    assert.equal(transfer.history[`${account}/existing`].status,'bereits gefolgt / angefragt');
    account='demo.source';
    await assert.rejects(transfer.followOne('demo.band','wrong'),/Signed in as @demo.source/);
    assert.deepEqual(clicked,['alice']);
    account='demo.band';
    await assert.rejects(transfer.followOne(account,'blocked'),/restriction/);
    assert.deepEqual(clicked,['alice']);
    // Prüfzeit nur in der Fixture verkürzen, nicht in der App.
    const originalLocator=transfer.page.locator.bind(transfer.page);
    transfer.page.locator=(selector)=>{
      const locator=originalLocator(selector);
      if(selector==='main'){
        const getRole=locator.getByRole.bind(locator);
        locator.getByRole=(...args)=>{
          const found=getRole(...args);
          const first=found.first.bind(found);
          found.first=()=>{const f=first(); const wait=f.waitFor.bind(f);f.waitFor=options=>wait({...options,timeout:150});return f;};
          return found;
        };
      }
      return locator;
    };
    await assert.rejects(transfer.followOne(account,'uncertain'),/could not be confirmed/);
    assert.equal(transfer.history[`${account}/uncertain`].status,'unklar – im Profil prüfen');
    assert.deepEqual(clicked,['alice','uncertain']);
  }finally{await browser.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test('Lauf setzt nach unklarem Klick fort, zählt Ergebnisse und überspringt Historie nach Neustart',async()=>{
 const dir=temporary();
 try{
  const t=new Transfer(dir); t.verify=async()=>{}; t.pause=async()=>{};
  const calls=[];
  t.followOne=async(target,name)=>{calls.push(name);if(name==='unclear'){t.record(target,name,'unklar – im Profil prüfen');const e=new Error('Timeout');e.code='PROFILE_UNCERTAIN';throw e;}t.record(target,name,'gefolgt');};
  const result=await t.run({source:'demo.source',target:'band',profiles:['unclear','next'],delay:5});
  assert.deepEqual(calls,['unclear','next']);assert.equal(result.counts.unclear,1);assert.equal(result.counts.followed,1);
  const restarted=new Transfer(dir);restarted.verify=async()=>{};restarted.followOne=async()=>assert.fail('Keine Wiederholung');
  assert.equal((await restarted.run({source:'demo.source',target:'band',profiles:['unclear','next']})).processed,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Drei unklare Klicks stoppen; einzelne Profilfehler laufen weiter; Sperren stoppen sofort',async()=>{
 const dir=temporary();
 try{
  const t=new Transfer(dir);t.verify=async()=>{};t.pause=async()=>{};
  let calls=0;
  t.followOne=async(target,name)=>{calls++;t.record(target,name,'unklar – im Profil prüfen');const e=new Error('Timeout');e.code='PROFILE_UNCERTAIN';throw e;};
  await assert.rejects(t.run({source:'demo.source',target:'band',profiles:['a','b','c','d']}),/Three consecutive click results/);assert.equal(calls,3);assert.equal(t.history['band/d'],undefined);
  t.followOne=async()=>{throw Object.assign(new Error('Sicherheitsprüfung'),{code:'ACCOUNT_BLOCKED'});};
  await assert.rejects(t.run({source:'demo.source',target:'band',profiles:['d','e']}),/Sicherheitsprüfung/);assert.equal(t.history['band/d'],undefined);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Navigation wiederholt nur Laden, stoppt bei anhaltender Störung/HTTP-Limit und respektiert Stopp',async()=>{
 const dir=temporary();
 try{
  const t=new Transfer(dir);t.pause=async()=>{};let visits=0;
  t.page={goto:async()=>{if(++visits===1)throw new Error('net::ERR_INTERNET_DISCONNECTED');}};
  assert.equal(await t.openProfile('alice'),true);assert.equal(visits,2);
  visits=0;t.page.goto=async()=>{visits++;throw new Error('net::ERR_INTERNET_DISCONNECTED');};
  await assert.rejects(t.openProfile('alice'),e=>e.code==='CONNECTION');assert.equal(visits,2);
  visits=0;t.page.goto=async()=>{visits++;return {status:()=>429};};
  await assert.rejects(t.openProfile('alice'),e=>e.code==='SERVICE_UNAVAILABLE');assert.equal(visits,1);
  t.stopped=true;assert.equal(await t.openProfile('alice'),false);assert.equal(visits,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Speicherfehler vor dem Klick stoppen und verhindern weitere Profile',async()=>{
 const dir=temporary();
 try{
  const t=new Transfer(dir);t.verify=async()=>{};let calls=0;
  t.historyPath=path.join(dir,'missing','history.json');
  t.followOne=async(target,name)=>{calls++;t.record(target,name,'wird geprüft');assert.fail('Kein Klick nach Schreibfehler');};
  await assert.rejects(t.run({source:'demo.source',target:'band',profiles:['alice','bob']}),e=>e.code==='HISTORY_WRITE');assert.equal(calls,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Nach dem Klick: Sperre oder falsches Konto bleibt fatal; kein zweiter Klick',async()=>{
 const dir=temporary();
 try{
  const t=new Transfer(dir);let clicks=0,blocked=false;
  const timeout=()=>Object.assign(new Error('Timeout 15000ms exceeded'),{name:'TimeoutError'});
  const done={filter:()=>done,or:()=>({first:()=>({waitFor:async()=>{}})}),count:async()=>0,first:()=>({waitFor:async()=>{throw timeout();}})};
  const button={filter:()=>button,count:async()=>1,isVisible:async()=>true,isEnabled:async()=>true,click:async()=>{clicks++;blocked=true;}};
  const row={getByRole:(_,o)=>o.name.test('Angefragt')?done:button};
  t.page={goto:async()=>{},locator:()=>({waitFor:async()=>{}})};t.profileActionRow=async()=>row;t.verify=async()=>{};
  t.checkBlocked=async()=>{if(blocked)throw Object.assign(new Error('Sicherheitsprüfung'),{code:'ACCOUNT_BLOCKED'});};
  await assert.rejects(t.followOne('band','alice'),e=>e.code==='ACCOUNT_BLOCKED');assert.equal(clicks,1);assert.equal(t.history['band/alice'].status,'unklar – im Profil prüfen');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Following title accepts plain text/counts and excludes Followers',()=>{
 const {FOLLOWING_DIALOG_NAME}=require('./core.cjs');
 for(const title of ['Following','Gefolgt','Abonniert','Following 2,747','2.747 Gefolgt']) assert.equal(FOLLOWING_DIALOG_NAME.test(title),true,title);
 for(const title of ['Followers','Follower','417 followers','Suggestions for you','Following someone else']) assert.equal(FOLLOWING_DIALOG_NAME.test(title),false,title);
});

test('Interrupted list reading keeps partial results, empty read stays an error, restrictions remain fatal',async()=>{
 const dir=temporary();
 try{
  const t=new Transfer(dir);t.verify=async()=>{};t.checkBlocked=async()=>{};
  let names=['alice','bob'];
  const dialog={locator:()=>({evaluateAll:async()=>names}),evaluate:async()=>{throw Object.assign(new Error('Timeout 12000ms exceeded'),{name:'TimeoutError'});}};
  t.openFollowingList=async()=>dialog;t.page={url:()=> 'https://www.instagram.com/demo.source/',waitForTimeout:async()=>{}};
  const result=await t.collect('demo.source','band');assert.deepEqual(result.profiles,['alice','bob']);assert.equal(result.partial,true);assert.match(result.message,/Reading interrupted/);assert.deepEqual(t.history,{});
  names=[];await assert.rejects(t.collect('demo.source','band'),/disappeared/);
  let checks=0;t.checkBlocked=async()=>{if(++checks>1)throw Object.assign(new Error('Account restriction'),{code:'ACCOUNT_BLOCKED'});};names=['alice'];
  await assert.rejects(t.collect('demo.source','band'),e=>e.code==='ACCOUNT_BLOCKED');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Follower direction: correct title/count/route, excludes Following, rejects invalid direction',async()=>{
 const {FOLLOWERS_COUNT_NAME,FOLLOWERS_DIALOG_NAME,listDefinition}=require('./core.cjs');
 for(const name of ['417 followers','Follower 417','417 Abonnenten']) assert.equal(FOLLOWERS_COUNT_NAME.test(name),true,name);
 for(const name of ['Followers','Follower','417 followers']) assert.equal(FOLLOWERS_DIALOG_NAME.test(name),true,name);
 for(const name of ['Following','417 following','Gefolgt','Nachricht senden']) assert.equal(FOLLOWERS_DIALOG_NAME.test(name),false,name);
 assert.equal(isSourcePage('https://www.instagram.com/demo.source/followers/','demo.source','followers'),true);
 assert.equal(isSourcePage('https://www.instagram.com/demo.source/following/','demo.source','followers'),false);
 assert.throws(()=>listDefinition('both'));
 const dir=temporary();
 try{
  const t=new Transfer(dir);let opened=false,clicked=0,selectedKind='';
  t.checkBlocked=async()=>{};
  const dialog={isVisible:async()=>opened,waitFor:async()=>assert.equal(opened,true)};
  t.followingDialog=kind=>{selectedKind=kind;return dialog;};
  const link={or:()=>link,filter:()=>link,first:()=>link,waitFor:async()=>{},count:async()=>1,click:async()=>{opened=true;clicked++;}};
  t.page={url:()=> 'https://www.instagram.com/demo.source/',goto:async()=>{},locator:selector=>{assert.match(selector,/\/followers/);assert.doesNotMatch(selector,/\/following/);return link;},getByRole:(role,options)=>{assert.equal(options.name.test('417 followers'),true);assert.equal(options.name.test('417 following'),false);return link;}};
  assert.equal(await t.openFollowingList('demo.source','followers'),dialog);assert.equal(selectedKind,'followers');assert.equal(clicked,1);
  assert.equal(await t.openFollowingList('demo.source','followers'),dialog);assert.equal(clicked,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Collection passes selected follower direction to list opener',async()=>{
 const dir=temporary();
 try{
  const t=new Transfer(dir);t.verify=async()=>{};t.checkBlocked=async()=>{};
  t.page={url:()=> 'https://www.instagram.com/demo.source/followers/'};
  t.openFollowingList=async(source,kind)=>{assert.equal(source,'demo.source');assert.equal(kind,'followers');return {locator:()=>({evaluateAll:async()=>['alice']}),evaluate:async()=>{throw Object.assign(new Error('Timeout'),{name:'TimeoutError'});}};};
  assert.deepEqual((await t.collect('demo.source','band','followers')).profiles,['alice']);
  await assert.rejects(t.collect('demo.source','band','invalid'),/Choose Following or Followers/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
