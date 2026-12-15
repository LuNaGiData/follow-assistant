const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Transfer,profileHeaderActionEvidence,FOLLOW_BUTTON_NAME,FOLLOWED_BUTTON_NAME,FOLLOWING_COUNT_NAME,FOLLOWERS_COUNT_NAME}=require('./core.cjs');

test('Profile header: public and private Follow/Requested actions without Message; reject suggestions and ambiguity',()=>{
 const visible={getClientRects:()=>[{}],children:[]};
 let label='Folgen',privateText='Dieses Profil ist privat\nFolge ihm, um Fotos und Videos sehen zu können.',foreign=false,inList=false,duplicate=false,hasCounts=true;
 const count1={...visible,innerText:'580 Follower'},count2={...visible,innerText:'1.061 Gefolgt'};
 const heading={...visible,innerText:'alice'};
 const parent={...visible,matches:()=>inList,querySelectorAll:selector=>selector==='a[href]'&&foreign?[{href:'https://www.instagram.com/suggested/'}]:[]};
 const action={...visible,matches:()=>false,querySelectorAll:()=>[],get innerText(){return label;},getAttribute:()=>'',parentElement:parent};
 const header={...visible,querySelectorAll:selector=>selector==='h1,h2,a[href]'?[heading,count1,count2]:selector==='a[href]'?(hasCounts?[count1,count2]:[]):selector==='button,[role="button"]'?(duplicate?[action,action]:[action]):[]};parent.parentElement=header;
 const main={querySelectorAll:selector=>selector==='header'?[header]:[{...visible,get innerText(){return privateText;}}]};
 const config={name:'alice',followPattern:FOLLOW_BUTTON_NAME.source,donePattern:FOLLOWED_BUTTON_NAME.source,followingCountPattern:FOLLOWING_COUNT_NAME.source,followersCountPattern:FOLLOWERS_COUNT_NAME.source};
 const context={URL,location:{hostname:'www.instagram.com',pathname:'/alice/',origin:'https://www.instagram.com',href:'https://www.instagram.com/alice/'},main,config};
 const check=()=>vm.runInNewContext(`(${profileHeaderActionEvidence.toString()})(main,config)`,context);
 assert.equal(check(),true);label='Angefragt';assert.equal(check(),true);label='Following';privateText='This account is private';assert.equal(check(),true);
 context.location.pathname='/other/';assert.equal(check(),false);context.location.pathname='/alice/';
 foreign=true;assert.equal(check(),false);foreign=false;inList=true;assert.equal(check(),false);inList=false;
 duplicate=true;assert.equal(check(),false);duplicate=false;hasCounts=false;assert.equal(check(),false);hasCounts=true;
 privateText='Noch keine Beiträge vorhanden';assert.equal(check(),true);
 label='Message';assert.equal(check(),false);
});

test('Private scope bypasses missing Message controls and rechecks after delayed private notice',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gc-private-'));
 try{
  const t=new Transfer(dir);const header={filter:()=>header,count:async()=>1};
  const main={evaluate:async()=>true,locator:()=>header,getByRole:()=>assert.fail('Private profiles do not require Message or Similar accounts')};
  assert.equal(await t.profileActionRow(main,'alice'),header);
  let probes=0;t.profileHeaderActionScope=async()=>++probes===1?null:header;
  t.page={getByRole:()=>({or:()=>({})})};
  const missing={or:()=>missing,first:()=>missing,waitFor:async()=>{throw new Error('Timeout 12000ms exceeded');}};
  assert.equal(await t.profileActionRow({getByRole:()=>missing},'alice'),header);assert.equal(probes,2);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Private profile Follow becomes Requested exactly once; existing request produces no further click',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gc-private-'));
 try{
  const t=new Transfer(dir);t.openProfile=async()=>true;t.checkBlocked=async()=>{};t.verify=async()=>{};
  let requested=false,clicks=0;
  const ready={first:()=>({waitFor:async()=>{}})};
  const done={filter:()=>done,or:()=>ready,count:async()=>requested?1:0,first:()=>({waitFor:async()=>assert.equal(requested,true),innerText:async()=> 'Angefragt'})};
  const button={filter:()=>button,count:async()=>1,isVisible:async()=>true,isEnabled:async()=>true,click:async()=>{clicks++;requested=true;}};
  const header={filter:()=>header,count:async()=>1,getByRole:(role,options)=>options.name.test('Angefragt')?done:button};
  const main={waitFor:async()=>{},evaluate:async()=>true,locator:()=>header};t.page={locator:()=>main};
  await t.followOne('band','alice');assert.equal(clicks,1);assert.equal(t.history['band/alice'].status,'angefragt');
  await t.followOne('band','alice');assert.equal(clicks,1);assert.equal(t.history['band/alice'].status,'bereits gefolgt / angefragt');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});


test('Normal run rechecks pending profiles and excludes prior clicks, completed actions and filter skips',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gc-retry-'));
 try {
  const t=new Transfer(dir);t.verify=async()=>{};t.pause=async()=>{};
  const original={status:'zurückgestellt – manuell prüfen',date:'2026-11-20T00:00:00Z',detail:'Missing Message'};
  t.history={
   'band/manual':{...original},'band/followed':{status:'gefolgt'},'band/requested':{status:'angefragt'},
   'band/uncertain':{status:'unklar – im Profil prüfen'},'band/checking':{status:'wird geprüft'},
   'band/filtered':{status:'übersprungen – Profilfilter'},'band/priorclick':{...original,attempt_at:'2026-11-20T00:00:00Z'},
  };
  const calls=[];t.followOne=async(target,name)=>{calls.push(name);t.record(target,name,'angefragt');};
  const payload={source:'source',target:'band',profiles:['manual','followed','requested','uncertain','checking','filtered','priorclick','newprofile'],delay:5,limit:20};
  await t.run(payload);assert.deepEqual(calls,['newprofile','manual']);
  assert.equal(t.history['band/manual'].review_retries[0].detail,'Missing Message');
  assert.equal(t.history['band/manual'].status,'angefragt');
  assert.equal(t.history['band/manual'].detail,undefined);
  assert.equal(t.history['band/priorclick'].status,original.status);
  calls.length=0;await t.run(payload);assert.deepEqual(calls,[]);
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
});


test('Pending detection failures are checked once per run; next normal run checks again',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gc-pending-'));
 try {
  const t=new Transfer(dir);t.verify=async()=>{};t.pause=async()=>{};let calls=0;
  t.followOne=async()=>{calls++;const error=new Error('Profile controls not ready');error.code='PROFILE_MANUAL_REVIEW';throw error;};
  const payload={source:'source',target:'band',profiles:['alice','alice'],limit:20,delay:5};
  let result=await t.run(payload);assert.equal(calls,1);assert.equal(result.counts.pending,1);assert.equal(result.counts.skipped,0);
  result=await t.run(payload);assert.equal(calls,2);assert.equal(result.counts.pending,1);assert.equal(t.history['band/alice'].review_retries.length,1);
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
