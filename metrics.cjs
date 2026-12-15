const fs=require('node:fs');
const path=require('node:path');
const {username}=require('./core.cjs');

function parseFollowerSnapshot(texts,target,snapshotAt) {
  target=username(target);
  const time=typeof snapshotAt==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(snapshotAt)?Date.parse(snapshotAt):NaN;
  if(!Number.isFinite(time)||time>Date.now()+300000) throw new Error('Enter the actual export creation time, not a future time.');
  if(!Array.isArray(texts)||!texts.length) throw new Error('Choose all followers_*.json files from the same full export.');
  const followers={};
  for(const text of texts) {
    const rows=JSON.parse(text);
    if(!Array.isArray(rows)) throw new Error('Use the followers_*.json files, not following.json.');
    for(const row of rows) {
      const item=row?.string_list_data?.[0];
      if(!item||typeof item.value!=='string') throw new Error('Invalid follower export row. No snapshot was saved.');
      const name=username(item.value);
      const since=Number.isFinite(item.timestamp)&&item.timestamp>0?item.timestamp*1000:null;
      if(since!==null&&since>time+300000) throw new Error('A follower timestamp is later than the snapshot time. Check the export creation time.');
      if(Object.hasOwn(followers,name)&&followers[name]!==since) throw new Error('Conflicting follower timestamps. Choose files from one export.');
      Object.defineProperty(followers,name,{value:since,enumerable:true,writable:true,configurable:true});
    }
  }
  return {target,snapshotAt:new Date(time).toISOString(),importedAt:new Date().toISOString(),followers};
}

function statsForTarget(history,snapshot,target) {
  target=username(target);
  if(snapshot&&snapshot.target!==target) throw new Error('Follower snapshot belongs to another target account.');
  const groups=new Map();
  const make=source=>({source,confirmed:0,checked:0,pending:0,mutual:0,newAfterFollow:0,alreadyFollower:0,unknownSince:0});
  const total=make('All sources');
  const snapshotTime=snapshot?Date.parse(snapshot.snapshotAt):NaN;
  for(const [key,row] of Object.entries(history)) {
    if(!key.startsWith(target+'/')) continue;
    const name=key.slice(target.length+1);
    const actionAt=row.outreach_at||(['gefolgt','angefragt'].includes(row.status)?row.date:null);
    const actionTime=Date.parse(actionAt);
    if(!Number.isFinite(actionTime)) continue;
    const source=row.source||'Unassigned (older history)';
    if(!groups.has(source))groups.set(source,make(source));
    const group=groups.get(source);
    for(const counts of [group,total]) {
      counts.confirmed++;
      if(!snapshot||actionTime>snapshotTime) {counts.pending++;continue;}
      counts.checked++;
      if(Object.hasOwn(snapshot.followers,name)) {
        counts.mutual++;
        const since=snapshot.followers[name];
        if(since===null) counts.unknownSince++;
        else if(since>actionTime) counts.newAfterFollow++;
        else if(since+1000<=actionTime) counts.alreadyFollower++;
        else counts.unknownSince++; // Export timestamps have only one-second precision.
      }
    }
  }
  const rates=row=>({...row,overlapRate:row.checked?100*row.mutual/row.checked:null,newAfterFollowRate:row.checked?100*row.newAfterFollow/row.checked:null});
  return {target,snapshotAt:snapshot?.snapshotAt||null,followerCount:snapshot?Object.keys(snapshot.followers).length:null,total:rates(total),sources:[...groups.values()].map(rates),message:snapshot?'Measured against the imported full follower export. New after follow uses the follower timestamp; it does not prove causation. Profiles newer than the export remain unmeasured.':'Not measured: import a full follower export of the target account. No export does not mean 0%.'};
}

function loadSnapshots(directory) {
  const filename=path.join(directory,'follower-snapshots.json');
  return Object.assign(Object.create(null),fs.existsSync(filename)?JSON.parse(fs.readFileSync(filename,'utf8')):{});
}
function importSnapshot(directory,texts,target,snapshotAt,history) {
  const snapshot=parseFollowerSnapshot(texts,target,snapshotAt);
  const snapshots=loadSnapshots(directory);
  if(snapshots[snapshot.target]&&Date.parse(snapshots[snapshot.target].snapshotAt)>Date.parse(snapshot.snapshotAt)) throw new Error('This export is older than the saved snapshot. No data was replaced.');
  snapshots[snapshot.target]=snapshot;
  const filename=path.join(directory,'follower-snapshots.json');
  fs.writeFileSync(filename+'.tmp',JSON.stringify(snapshots),{mode:0o600});fs.renameSync(filename+'.tmp',filename);
  return statsForTarget(history,snapshot,snapshot.target);
}
function readStats(directory,history,target) {return statsForTarget(history,loadSnapshots(directory)[username(target)],target);}
module.exports={parseFollowerSnapshot,statsForTarget,importSnapshot,readStats};
