const readline=require('node:readline');
const path=require('node:path');
const fs=require('node:fs');
const send=event=>process.stdout.write(JSON.stringify(event)+'\n');
const transfers=new Map();let busy=false,active=null;
function getTransfer(platform){
 if(!['instagram','tiktok','youtube'].includes(platform))throw new Error('Choose Instagram, TikTok or YouTube.');
 const corePath=require.resolve('./core.cjs');delete require.cache[corePath];const core=require(corePath);
 let Class=core.Transfer;
 if(platform==='tiktok'){const modulePath=require.resolve('./tiktok.cjs');delete require.cache[modulePath];Class=require(modulePath).TikTokTransfer;}
 if(platform==='youtube'){const modulePath=require.resolve('./youtube.cjs');delete require.cache[modulePath];Class=require(modulePath).YouTubeTransfer;}
 if(!transfers.has(platform))transfers.set(platform,new Class(platform==='instagram'?path.join(__dirname,'.local'):path.join(__dirname,'.local',platform),event=>send({...event,platform})));
 const transfer=transfers.get(platform);Object.setPrototypeOf(transfer,Class.prototype);return transfer;
}
async function close(){for(const t of transfers.values())await t.close();}
readline.createInterface({input:process.stdin}).on('line',async line=>{
 let command;try{command=JSON.parse(line);}catch{return;}
 const {id,action,payload={}}=command;const platform=payload.platform||'instagram';
 if(action==='stop'){if(active){active.stopped=true;active.cancelAuth?.();}send({type:'result',id,result:{message:'Stop requested. Any click already in progress will still be checked.'}});return;}
 if(action==='close'){await close();process.exit(0);}
 if(busy){send({type:'error',id,message:'An operation is already running.'});return;}
 busy=true;
 try{
  const transfer=getTransfer(platform);active=transfer;let result;
  if(action==='open')result=await transfer.open();
  else if(action==='verify')result=await transfer.verify(payload.target);
  else if(action==='collect')result=await transfer.collect(payload.source,payload.target,payload.list_kind);
  else if(action==='configure'&&platform==='youtube')result=transfer.configure(payload.text);
  else if(action==='import')result={profiles:platform==='youtube'?require('./youtube.cjs').importYouTube(payload.text):platform==='tiktok'?require('./tiktok.cjs').importTikTok(payload.text,payload.list_kind):require('./core.cjs').importProfiles(payload.text)};
  else if(action==='run')result=await transfer.run(payload);
  else if(action==='history')result=transfer.history;
  else if(action==='stats'&&platform==='instagram')result=require('./metrics.cjs').readStats(transfer.dir,transfer.history,payload.target);
  else if(action==='import_stats'&&platform==='instagram')result=require('./metrics.cjs').importSnapshot(transfer.dir,payload.texts,payload.target,payload.snapshot_at,transfer.history);
  else throw new Error('Unknown action.');
  if(action==='collect'&&result?.profiles){
   const filename=path.join(transfer.dir,'source-lists.json');
   const lists=fs.existsSync(filename)?JSON.parse(fs.readFileSync(filename,'utf8')):{};
   lists[`${payload.source}/${payload.list_kind||'following'}`]={source:payload.source,list_kind:payload.list_kind||'following',profiles:result.profiles,partial:!!result.partial,capturedAt:new Date().toISOString()};
   fs.writeFileSync(filename+'.tmp',JSON.stringify(lists),{mode:0o600});fs.renameSync(filename+'.tmp',filename);
  }
  send({type:'result',id,platform,result:result??null});
 }catch(e){send({type:'error',id,platform,message:e.message});}
 finally{busy=false;active=null;}
});
process.stdin.on('end',async()=>{await close();process.exit(0);});
