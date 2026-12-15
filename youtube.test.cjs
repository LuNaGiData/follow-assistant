const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {YouTubeTransfer,channelRef,importYouTube}=require('./youtube.cjs');
const A='UC'+'A'.repeat(22),B='UC'+'B'.repeat(22),C='UC'+'C'.repeat(22);
const temporary=()=>fs.mkdtempSync(path.join(os.tmpdir(),'ground-youtube-'));
test('YouTube channel refs preserve channel IDs and reject videos and foreign domains',()=>{
 assert.equal(channelRef('https://www.youtube.com/@ThisIsGroundControl'),'thisisgroundcontrol');assert.equal(channelRef(`https://www.youtube.com/channel/${A}`),A);
 for(const v of ['https://youtube.com.evil.test/@band','https://www.youtube.com/watch?v=video','https://youtu.be/video'])assert.throws(()=>channelRef(v));
});
test('YouTube import supports Takeout CSV and channel references without treating titles as handles',()=>{
 assert.deepEqual(importYouTube(`Channel Id,Channel Url,Channel Title\n${A},https://youtube.com/channel/${A},A title with spaces\n${B},https://youtube.com/channel/${B},B`),[A,B]);
 assert.deepEqual(importYouTube('["@thisisgroundcontrol","https://www.youtube.com/@ThisIsGroundControl"]'),['thisisgroundcontrol']);assert.throws(()=>importYouTube(''));
});
test('YouTube requires desktop OAuth setup and saves it privately',()=>{
 const dir=temporary();try{const t=new YouTubeTransfer(dir);assert.throws(()=>t.config(),e=>e.code==='SETUP_REQUIRED');assert.throws(()=>t.configure('{"web":{}}'));
 t.configure(JSON.stringify({installed:{client_id:'fixture.apps.googleusercontent.com',client_secret:'test-only'}}));assert.equal(fs.statSync(t.configPath).mode&0o777,0o600);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('YouTube refuses a different authorized channel and prohibits foreign subscriber extraction',async()=>{
 const dir=temporary();try{const t=new YouTubeTransfer(dir);t.resolve=async ref=>ref==='band'?A:B;t.api=async()=>({items:[{id:B}]});await assert.rejects(t.verify('band'),e=>e.code==='ACCOUNT_CHECK');
 t.api=async()=>({items:[{id:A}]});assert.equal(await t.verify('band'),A);await assert.rejects(t.collect('foreign','band','followers'),/Subscribers of other channels cannot/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('YouTube collection extracts subscribers and subscriptions from the correct response fields',async()=>{
 const dir=temporary();try{const t=new YouTubeTransfer(dir);t.verify=async()=>A;t.resolve=async()=>A;
 t.api=async(resource,params)=>{assert.equal(resource,'subscriptions');return params.mySubscribers?{items:[{subscriberSnippet:{channelId:B},snippet:{resourceId:{channelId:C}}}]}:{items:[{snippet:{resourceId:{channelId:C}},subscriberSnippet:{channelId:B}}]};};
 assert.deepEqual((await t.collect('band','band','followers')).profiles,[B]);assert.deepEqual((await t.collect('band','band','following')).profiles,[C]);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('YouTube subscribes once, skips existing subscriptions, and persists uncertain writes without retry',async()=>{
 const dir=temporary();try{const t=new YouTubeTransfer(dir);t.verify=async()=>A;t.resolve=async n=>n;let writes=0,existing=false,unclear=false;
 t.api=async(resource,params,method)=>{if(method==='POST'){writes++;if(unclear)throw Object.assign(new Error('Network after POST'),{code:'WRITE_UNCERTAIN'});return {id:'subscription'};}return {items:existing?[{id:'existing'}]:[]};};
 await t.followOne('band',B);assert.equal(writes,1);assert.equal(t.history[`band/${B}`].status,'gefolgt');
 existing=true;await t.followOne('band',C);assert.equal(writes,1);
 existing=false;unclear=true;await assert.rejects(t.followOne('band','UC'+'D'.repeat(22)),e=>e.code==='PROFILE_UNCERTAIN');assert.equal(writes,2);
 const restarted=new YouTubeTransfer(dir);assert.equal(restarted.history['band/UC'+'D'.repeat(22)].status,'unklar – im Profil prüfen');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('YouTube HTTP POST is never retried and quota errors remain fatal',async()=>{
 const dir=temporary();try{let calls=0;const t=new YouTubeTransfer(dir,()=>{},async()=>{calls++;throw new Error('Network');});t.accessToken=async()=> 'fixture-token';
 await assert.rejects(t.api('subscriptions',{},'POST',{}),e=>e.code==='WRITE_UNCERTAIN');assert.equal(calls,1);
 t.fetcher=async()=>({ok:false,status:403,json:async()=>({error:{errors:[{reason:'quotaExceeded'}]}})});await assert.rejects(t.api('subscriptions',{},'POST',{}),e=>e.code==='YOUTUBE_API'&&/quotaExceeded/.test(e.message));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Running app picks up authorization completed by setup helper',async()=>{
 const dir=temporary();try{
  const t=new YouTubeTransfer(dir,()=>{},async()=>assert.fail('No token refresh needed'));
  fs.writeFileSync(t.tokenPath,JSON.stringify({access_token:'fixture-token',expires_at:Date.now()+3600000}),{mode:0o600});
  assert.equal(await t.accessToken(),'fixture-token');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
