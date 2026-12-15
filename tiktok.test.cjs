const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {TikTokTransfer,tiktokUsername,importTikTok,ownTikTokProfile}=require('./tiktok.cjs');const {Transfer}=require('./core.cjs');
const temporary=()=>fs.mkdtempSync(path.join(os.tmpdir(),'ground-tiktok-'));
test('TikTok restores one persistent session without forcing login or retrying a login limit',async()=>{
 const dir=temporary();try{
  const t=new TikTokTransfer(dir);let launches=0,foreground=0;const navigations=[];
  const page={setDefaultTimeout:()=>{},goto:async url=>navigations.push(url),isClosed:()=>false,bringToFront:async()=>foreground++,locator:()=>({innerText:async()=> 'Maximum number of attempts reached.'})};
  t.library={chromium:{launchPersistentContext:async profile=>{launches++;assert.equal(profile,path.join(dir,'chrome'));return {pages:()=>[page]};}}};
  await t.open();await t.open();assert.equal(launches,1);assert.equal(foreground,1);assert.deepEqual(navigations,['https://www.tiktok.com/']);
  await assert.rejects(t.checkBlocked(),e=>e.code==='ACCOUNT_BLOCKED'&&/No retry/.test(e.message));
  assert.equal(navigations.length,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('TikTok profile parsing rejects foreign domains, video links and invalid handles',()=>{
 assert.equal(tiktokUsername('https://www.tiktok.com/@Ground.Control.Band?lang=de-DE'),'ground.control.band');
 for(const value of ['https://tiktok.com.evil.test/@band','https://www.tiktok.com/@band/video/123','abc.','a'.repeat(25)])assert.throws(()=>tiktokUsername(value));
});
test('TikTok archive imports only requested relationship category',()=>{
 const data=JSON.stringify({'Profile And Settings':{'Follower':{'FansList':[{Username:'alice'},{Username:'alice'}]},'Following':{'Following':[{Username:'bob'}]},'Block List':[{Username:'blocked'}]}});
 assert.deepEqual(importTikTok(data,'followers'),['alice']);assert.deepEqual(importTikTok(data,'following'),['bob']);
 assert.deepEqual(importTikTok('@alice\nhttps://www.tiktok.com/@bob'),['alice','bob']);
 assert.throws(()=>importTikTok('{"Profile Information":{"Username":"owner"}}','followers'));
});
test('Platforms keep separate history even when account and profile names match',()=>{
 const dir=temporary();try{const insta=new Transfer(dir);const tik=new TikTokTransfer(path.join(dir,'tiktok'));insta.record('band','alice','gefolgt');assert.equal(tik.history['band/alice'],undefined);tik.record('band','bob','angefragt');assert.equal(insta.history['band/bob'],undefined);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('TikTok ownership requires exact account title, own URL and Edit profile',()=>{
 const saved={document:global.document,location:global.location};let edit=true,title='band';
 global.location={hostname:'www.tiktok.com',pathname:'/@band'};
 global.document={querySelector:()=>({getClientRects:()=>[{}],textContent:title}),querySelectorAll:()=>edit?[{getClientRects:()=>[{}],innerText:'Edit profile'}]:[]};
 try{assert.equal(ownTikTokProfile('band'),true);edit=false;assert.equal(ownTikTokProfile('band'),false);edit=true;title='other';assert.equal(ownTikTokProfile('band'),false);}finally{for(const [k,v]of Object.entries(saved)){if(v===undefined)delete global[k];else global[k]=v;}}
});
test('TikTok follows once, skips existing state and never repeats unclear clicks',async()=>{
 const dir=temporary();try{
 const t=new TikTokTransfer(dir);t.openProfile=async()=>true;t.checkBlocked=async()=>{};t.verify=async()=>{};t.profileTitle=async()=>{};
 let label='Follow',clicks=0,unclear=false;
 const button={filter:()=>button,count:async()=>1,innerText:async()=>label,isEnabled:async()=>true,click:async()=>{clicks++;label=unclear?'Follow':'Following';},waitFor:async()=>{if(unclear)throw new Error('Timeout 15000ms exceeded');}};
 t.page={locator:()=>button};await t.followOne('band','alice');assert.equal(clicks,1);assert.equal(t.history['band/alice'].status,'gefolgt');
 await t.followOne('band','existing');assert.equal(clicks,1);
 unclear=true;label='Follow';await assert.rejects(t.followOne('band','unknown'),e=>e.code==='PROFILE_UNCERTAIN');assert.equal(clicks,2);assert.equal(t.history['band/unknown'].status,'unklar – im Profil prüfen');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('TikTok rejects ambiguous controls and stops on restrictions',async()=>{
 const dir=temporary();try{
 const t=new TikTokTransfer(dir);t.openProfile=async()=>true;t.checkBlocked=async()=>{};t.verify=async()=>{};t.profileTitle=async()=>{};
 const control={filter:()=>control,count:async()=>2,click:async()=>assert.fail('No ambiguous click')};t.page={locator:()=>control};
 await assert.rejects(t.followOne('band','alice'),e=>e.code==='PROFILE_MANUAL_REVIEW');assert.deepEqual(t.history,{});
 t.checkBlocked=async()=>{throw Object.assign(new Error('Too fast'),{code:'ACCOUNT_BLOCKED'});};await assert.rejects(t.followOne('band','alice'),e=>e.code==='ACCOUNT_BLOCKED');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Worker routes TikTok import and history separately from Instagram',()=>{
 const {execFileSync}=require('node:child_process');const dir=temporary();
 try{
  for(const name of ['worker.cjs','core.cjs','tiktok.cjs'])fs.copyFileSync(path.join(__dirname,name),path.join(dir,name));
  fs.mkdirSync(path.join(dir,'.local'));fs.writeFileSync(path.join(dir,'.local','history.json'),JSON.stringify({'band/instaonly':{status:'gefolgt'}}));
  const input=[{id:1,action:'history',payload:{platform:'instagram'}},{id:2,action:'history',payload:{platform:'tiktok'}},{id:3,action:'import',payload:{platform:'tiktok',list_kind:'followers',text:'@alice\n@bob'}},{id:4,action:'close'}].map(v=>JSON.stringify(v)).join('\n')+'\n';
  const results=execFileSync(process.execPath,[path.join(dir,'worker.cjs')],{input,encoding:'utf8'}).trim().split('\n').map(v=>JSON.parse(v));
  assert.equal(results.find(v=>v.id===1).result['band/instaonly'].status,'gefolgt');
  assert.deepEqual(results.find(v=>v.id===2).result,{});assert.deepEqual(results.find(v=>v.id===3).result.profiles,['alice','bob']);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
