const fs=require('node:fs');const path=require('node:path');const http=require('node:http');const crypto=require('node:crypto');
const {Transfer}=require('./core.cjs');
const SCOPE='https://www.googleapis.com/auth/youtube.force-ssl';
const ID=/^UC[A-Za-z0-9_-]{22}$/;
function failure(code,message){return Object.assign(new Error(message),{code});}
function channelRef(value){
 if(typeof value!=='string')throw new Error('YouTube channel is missing.');
 let ref=value.trim();
 if(/^https?:\/\//i.test(ref)){
  const url=new URL(ref);if(!['www.youtube.com','youtube.com'].includes(url.hostname.toLowerCase()))throw new Error('Use a youtube.com channel link.');
  const parts=url.pathname.split('/').filter(Boolean);
  if(parts.length===2&&parts[0]==='channel'&&ID.test(parts[1]))return parts[1];
  if(parts.length!==1||!parts[0].startsWith('@'))throw new Error('Use a YouTube @handle or /channel/UC… link.');
  ref=decodeURIComponent(parts[0]);
 }
 if(ID.test(ref))return ref;
 ref=ref.replace(/^@/,'').normalize('NFC').toLowerCase();
 if(!/^[\p{L}\p{N}._·-]{3,30}$/u.test(ref))throw new Error('Invalid YouTube handle or channel ID.');
 return ref;
}
function importYouTube(text){
 let data;try{data=JSON.parse(text);}catch{}
 let values;
 if(data){if(!Array.isArray(data))throw new Error('Import a JSON array of YouTube channel links, handles or IDs.');values=data.map(v=>typeof v==='string'?v:v.channelId||v.channelUrl||v.url);}
 else{
  const lines=text.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
  // Google Takeout subscriptions.csv: Channel Id, Channel Url, Channel Title.
  const csv=/^\s*"?Channel Id"?\s*,/i.test(lines[0]||'');
  values=csv?lines.slice(1).map(line=>line.split(',')[0].replace(/^"|"$/g,'')):lines;
 }
 const result=[...new Set(values.map(channelRef))];if(!result.length)throw new Error('No YouTube channels found.');return result;
}
class YouTubeTransfer extends Transfer{
 constructor(directory,emit=()=>{},fetcher=fetch){super(directory,emit);this.fetcher=fetcher;this.allowSameSource=true;this.configPath=path.join(directory,'oauth-client.json');this.tokenPath=path.join(directory,'oauth-token.json');this.tokens=fs.existsSync(this.tokenPath)?JSON.parse(fs.readFileSync(this.tokenPath,'utf8')):null;}
 profileName(value){return channelRef(value);}
 writePrivate(filename,data){try{const tmp=filename+'.tmp';fs.writeFileSync(tmp,JSON.stringify(data),{mode:0o600});fs.chmodSync(tmp,0o600);fs.renameSync(tmp,filename);}catch{throw failure('HISTORY_WRITE','Could not save local YouTube credentials. Operation stopped.');}}
 configure(text){
  let data;try{data=JSON.parse(text).installed;}catch{}
  if(!data||typeof data.client_id!=='string'||!data.client_id.endsWith('.apps.googleusercontent.com')||typeof data.client_secret!=='string')throw new Error('Choose a Google OAuth client JSON for a Desktop app.');
  if(this.tokens&&fs.existsSync(this.configPath)&&JSON.parse(fs.readFileSync(this.configPath,'utf8')).client_id!==data.client_id)throw new Error('A different Google client is already connected. Use the existing client configuration.');
  this.writePrivate(this.configPath,{client_id:data.client_id,client_secret:data.client_secret});return {message:'YouTube OAuth client saved locally. Click “Connect YouTube” and authorize your target channel.'};
 }
 config(){if(!fs.existsSync(this.configPath))throw failure('SETUP_REQUIRED','YouTube needs a Google OAuth Desktop client JSON. Enable YouTube Data API v3 in your Google Cloud project, create a Desktop OAuth client, then click “YouTube setup”.');return JSON.parse(fs.readFileSync(this.configPath,'utf8'));}
 async tokenRequest(params){
  let response;try{response=await this.fetcher('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams(params),signal:AbortSignal.timeout(20000)});}catch{throw failure('CONNECTION','Could not reach Google authorization. Try again later.');}
  const data=await response.json();if(!response.ok||!data.access_token)throw failure('GOOGLE_AUTH','Google authorization failed or expired. Connect YouTube again.');return data;
 }
 async accessToken(){
  // Pick up an authorization completed by the local setup helper without restarting the app.
  if(fs.existsSync(this.tokenPath)){
   const saved=JSON.parse(fs.readFileSync(this.tokenPath,'utf8'));
   if(!this.tokens || saved.expires_at>this.tokens.expires_at)this.tokens=saved;
  }
  if(!this.tokens)throw failure('SIGN_IN','Click “Connect YouTube” first.');
  if(this.tokens.access_token&&this.tokens.expires_at>Date.now()+60000)return this.tokens.access_token;
  if(!this.tokens.refresh_token)throw failure('SIGN_IN','YouTube authorization expired. Connect YouTube again.');
  const config=this.config();const fresh=await this.tokenRequest({...config,refresh_token:this.tokens.refresh_token,grant_type:'refresh_token'});
  this.tokens={...this.tokens,...fresh,expires_at:Date.now()+(fresh.expires_in||3600)*1000};this.writePrivate(this.tokenPath,this.tokens);return this.tokens.access_token;
 }
 async open(){
  const config=this.config();this.stopped=false;
  const verifier=crypto.randomBytes(48).toString('base64url');const challenge=crypto.createHash('sha256').update(verifier).digest('base64url');const state=crypto.randomBytes(24).toString('hex');
  let resolve,reject;const result=new Promise((yes,no)=>{resolve=yes;reject=no;});
  const server=http.createServer((req,res)=>{
   const u=new URL(req.url,'http://127.0.0.1');if(u.pathname!=='/oauth2callback'){res.writeHead(404).end();return;}
   if(u.searchParams.get('state')!==state){res.writeHead(400).end('Invalid authorization state.');return;}
   res.setHeader('Content-Type','text/plain; charset=utf-8');res.setHeader('Cache-Control','no-store');
   if(u.searchParams.has('error')){res.end('Authorization was not granted. You can close this tab.');reject(failure('GOOGLE_AUTH','Google authorization was not granted.'));return;}
   const code=u.searchParams.get('code');if(!code){res.writeHead(400).end('Missing code.');return;}
   res.end('Authorization received. Return to Follow Assistant.');resolve(code);
  });
  this.authServer=server;
  await new Promise((yes,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',yes);});
  const redirect=`http://127.0.0.1:${server.address().port}/oauth2callback`;
  const timer=setTimeout(()=>reject(failure('GOOGLE_AUTH','Google authorization timed out. Click Connect YouTube to try again.')),300000);
  this.cancelAuth=()=>reject(failure('STOPPED','Google authorization cancelled.'));
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');url.search=new URLSearchParams({client_id:config.client_id,redirect_uri:redirect,response_type:'code',scope:SCOPE,code_challenge:challenge,code_challenge_method:'S256',state,access_type:'offline',prompt:'consent select_account'}).toString();
  this.emit({type:'auth_url',url:url.toString()});
  try{
   const code=await result;const data=await this.tokenRequest({...config,code,code_verifier:verifier,redirect_uri:redirect,grant_type:'authorization_code'});
   if(data.scope&&!data.scope.split(' ').includes(SCOPE))throw failure('GOOGLE_AUTH','Required YouTube permission was not granted.');
   this.tokens={...data,expires_at:Date.now()+(data.expires_in||3600)*1000};this.writePrivate(this.tokenPath,this.tokens);
   return {message:'YouTube connected. Click “Verify account” to confirm the target channel before subscribing.'};
  }finally{clearTimeout(timer);server.close();this.authServer=null;this.cancelAuth=null;}
 }
 async api(resource,params={},method='GET',body){
  const token=await this.accessToken();const url=new URL('https://www.googleapis.com/youtube/v3/'+resource);url.search=new URLSearchParams(params).toString();
  let response;try{response=await this.fetcher(url,{method,headers:{Authorization:`Bearer ${token}`,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)});}catch{throw failure(method==='POST'?'WRITE_UNCERTAIN':'CONNECTION',method==='POST'?'YouTube subscription result is unclear. No retry will be made.':'Could not reach YouTube. Operation stopped.');}
  let data;try{data=await response.json();}catch{throw failure(method==='POST'?'WRITE_UNCERTAIN':'API_ERROR','YouTube returned an unreadable response. No subscription retry was made.');}
  if(!response.ok){const reason=data.error?.errors?.[0]?.reason||'';throw failure('YOUTUBE_API',`YouTube API refused the request (${response.status}${reason?': '+reason:''}).`,);}
  return data;
 }
 async resolve(ref){ref=channelRef(ref);if(ID.test(ref))return ref;const data=await this.api('channels',{part:'id',forHandle:ref});const id=data.items?.[0]?.id;if(!id||!ID.test(id))throw new Error(`YouTube channel @${ref} was not found.`);return id;}
 async verify(target){
  const ref=channelRef(target),id=await this.resolve(ref);const mine=await this.api('channels',{part:'id,snippet',mine:'true',maxResults:'50'});
  if(!mine.items?.some(c=>c.id===id))throw failure('ACCOUNT_CHECK','The authorized YouTube channel does not match the target. Reconnect and choose the target channel.');
  this.verifiedChannel=id;this.emit({type:'verified',username:ref});return id;
 }
 async collect(source,target,kind='following'){
  if(!['followers','following'].includes(kind))throw new Error('Choose Following or Followers.');
  this.stopped=false;const own=await this.verify(target),id=await this.resolve(source);
  if(kind==='followers'&&id!==own)throw new Error('YouTube only provides subscribers of your authorized channel. Subscribers of other channels cannot be imported through this API.');
  const profiles=new Set();let pageToken='';
  for(let round=0;round<100&&!this.stopped;round++){
   const data=await this.api('subscriptions',{part:kind==='followers'?'subscriberSnippet':'snippet',...(kind==='followers'?{mySubscribers:'true'}:{channelId:id}),maxResults:'50',...(pageToken?{pageToken}:{})});
   for(const item of data.items||[]){const n=kind==='followers'?item.subscriberSnippet?.channelId:item.snippet?.resourceId?.channelId;if(n&&ID.test(n)&&n!==own)profiles.add(n);}
   pageToken=data.nextPageToken||'';this.emit({type:'progress',message:`${profiles.size} YouTube channels read …`});if(!pageToken)break;
  }
  return {profiles:[...profiles],partial:kind==='followers'||!!pageToken||this.stopped,stopped:this.stopped,message:`${profiles.size} channels loaded. ${kind==='followers'?'YouTube may expose only part of your subscriber list.':pageToken?'The list is incomplete.':'Available subscriptions loaded.'}`};
 }
 async followOne(target,name){
  const own=await this.verify(target),id=await this.resolve(name);
  if(own===id)throw failure('PROFILE_MANUAL_REVIEW','Own channel skipped.');
  const existing=await this.api('subscriptions',{part:'id',mine:'true',forChannelId:id,maxResults:'1'});
  if(existing.items?.length){this.record(target,name,'bereits gefolgt / angefragt');return;}
  if(this.stopped)return;this.record(target,name,'wird geprüft');
  try{await this.api('subscriptions',{part:'snippet'},'POST',{snippet:{resourceId:{kind:'youtube#channel',channelId:id}}});this.record(target,name,'gefolgt');}
  catch(e){
   if(e.code==='WRITE_UNCERTAIN'){this.record(target,name,'unklar – im Profil prüfen',e.message);throw failure('PROFILE_UNCERTAIN',e.message);}
   if(e.code==='YOUTUBE_API'&&/subscriptionDuplicate/.test(e.message)){this.record(target,name,'bereits gefolgt / angefragt');return;}
   this.record(target,name,'unklar – im Profil prüfen',e.message);throw e;
  }
 }
 async run(payload){const normalized={...payload,source:channelRef(payload.source),target:channelRef(payload.target),profiles:[...new Set(payload.profiles.map(channelRef))]};const result=await super.run(normalized);result.message=result.message.replaceAll('followed','subscribed').replaceAll('following/requested','subscribed');return result;}
 async close(){this.stopped=true;this.cancelAuth?.();this.authServer?.close();}
}
module.exports={YouTubeTransfer,channelRef,importYouTube,SCOPE};
