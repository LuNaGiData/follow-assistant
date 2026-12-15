const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {parseFollowerSnapshot,statsForTarget,importSnapshot,readStats}=require('./metrics.cjs');
const {Transfer}=require('./core.cjs');
const epoch=Date.parse('2026-01-10T12:00:00Z');
const file=rows=>JSON.stringify(rows.map(([value,timestamp])=>({string_list_data:[{value,timestamp}]})));

test('Full follower snapshots merge split files, reject following exports, conflicts and bad times',()=>{
 const s=parseFollowerSnapshot([file([['alice',epoch/1000]]),file([['alice',epoch/1000],['bob',null]])],'band','2026-01-11T00:00:00Z');
 assert.deepEqual(s.followers,{alice:epoch,bob:null});
 assert.throws(()=>parseFollowerSnapshot(['{"relationships_following":[]}'],'band','2026-01-11T00:00:00Z'),/followers_/);
 assert.throws(()=>parseFollowerSnapshot([file([['alice',epoch/1000],['alice',1]])],'band','2026-01-11T00:00:00Z'),/Conflicting/);
 assert.throws(()=>parseFollowerSnapshot([file([['alice',epoch/1000]])],'band','2025-01-01T00:00:00Z'),/later than/);
 assert.throws(()=>parseFollowerSnapshot(['[]'],'band','not a date'),/creation time/);
});

test('Rates use confirmed actions only, separate existing followers, missing timing and pending actions',()=>{
 const row=(status,date,source='friends')=>({status,date,source});
 const h={'band/new':row('gefolgt','2026-01-09'),'band/old':row('angefragt','2026-01-10T13:00:00Z'),'band/unknown':row('gefolgt','2026-01-09'),'band/absent':row('gefolgt','2026-01-09'),'band/later':row('gefolgt','2026-01-12'),'band/skipped':row('übersprungen – Profilfilter','2026-01-09'),'band/unclear':row('unklar – im Profil prüfen','2026-01-09'),'band/existing':row('bereits gefolgt / angefragt','2026-01-09'),'other/new':row('gefolgt','2026-01-09')};
 const s=parseFollowerSnapshot([file([['new',epoch/1000],['old',epoch/1000],['unknown',null]])],'band','2026-01-11T00:00:00Z');
 const result=statsForTarget(h,s,'band');
 assert.equal(result.total.confirmed,5);assert.equal(result.total.checked,4);assert.equal(result.total.pending,1);
 assert.equal(result.total.mutual,3);assert.equal(result.total.overlapRate,75);assert.equal(result.total.newAfterFollowRate,25);
 assert.equal(result.total.alreadyFollower,1);assert.equal(result.total.unknownSince,1);
 assert.equal(statsForTarget(h,null,'band').total.overlapRate,null);
 assert.throws(()=>statsForTarget(h,s,'other'),/another target/);
 const simultaneous=statsForTarget({'band/new':row('gefolgt','2026-01-10T12:00:00.500Z')},s,'band');
 assert.equal(simultaneous.total.unknownSince,1);assert.equal(simultaneous.total.alreadyFollower,0);assert.equal(simultaneous.total.newAfterFollow,0);
});

test('Snapshot storage keeps targets separate and refuses to replace newer evidence with older exports',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gc-stats-'));
 try{
  importSnapshot(dir,[file([['alice',epoch/1000]])],'band','2026-01-11T00:00:00Z',{});
  importSnapshot(dir,['[]'],'other','2026-01-11T00:00:00Z',{});
  assert.equal(readStats(dir,{},'band').followerCount,1);assert.equal(readStats(dir,{},'other').followerCount,0);
  assert.throws(()=>importSnapshot(dir,['[]'],'band','2026-01-01T00:00:00Z',{}),/older than/);
  assert.equal(readStats(dir,{},'band').followerCount,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Follow history preserves first confirmation and original source; legacy records stay unassigned',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gc-stats-'));
 try{
  const t=new Transfer(dir);t.runSource='men.with.feelings.music';t.runListKind='followers';
  t.record('band','alice','wird geprüft');t.record('band','alice','angefragt');
  const first=t.history['band/alice'].outreach_at;
  assert.equal(first,t.history['band/alice'].attempt_at);
  t.runSource='shikharmakesmusic';t.record('band','alice','gefolgt');
  assert.equal(t.history['band/alice'].outreach_at,first);assert.equal(t.history['band/alice'].source,'men.with.feelings.music');
  const s=statsForTarget({'band/alice':t.history['band/alice'],'band/bob':{status:'gefolgt',date:'2026-01-01T00:00:00Z'}},null,'band');
  assert.equal(s.total.confirmed,2);assert.equal(s.sources.length,2);assert.equal(s.sources[1].source,'Unassigned (older history)');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
