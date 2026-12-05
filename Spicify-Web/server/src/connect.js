const crypto=require('node:crypto');
const totp=require('./totp');
const {promisify}=require('node:util');
const {rateLimit}=require('express-rate-limit');
const studioPreferences=require('../../dist/studio-preferences');
const scrypt=promisify(crypto.scrypt);
const DEVICE_ALIVE=22000, SESSION=30*86400000, COMMAND_TTL=32000;
const idOk=value=>typeof value==='string'&&/^[\w.-]{1,120}$/.test(value);
const own=(value,key)=>Object.hasOwn(value||{},key);
const asText=(value,max=160)=>typeof value==='string'?value.trim().slice(0,max):'';
const map=()=>Object.create(null);
const removeAccount=Symbol('remove-account');
const error=(status,message)=>Object.assign(new Error(message),{status,connect:true});
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const preferenceValues={
 theme:['dark','light','oled','glass','minimal','midnight','ocean','sunset'],
 dynamicColors:'boolean',accentEnabled:'boolean',motion:'boolean',accent:'hex',sort:['default','title','artist','album','duration'],
 shuffle:'boolean',repeat:[false,true,'one','all'],autoplay:'boolean',crossfade:'crossfade'
};
function preference(name,value){
 const type=preferenceValues[name];
 if(Array.isArray(type))return type.includes(value);
 if(type==='boolean')return typeof value==='boolean';
 if(type==='hex')return typeof value==='string'&&/^#[a-f0-9]{6}$/i.test(value);
 return type==='crossfade'&&Number.isFinite(value)&&value>=0&&value<=12;
}
function reference(value){
 if(!idOk(value?.id)||!asText(value.title))return null;
 return {id:value.id,title:asText(value.title),artist:asText(value.artist),album:asText(value.album),
   ...(typeof value.addedAt==='string' && value.addedAt.length<=30 && Number.isFinite(Date.parse(value.addedAt)) ? {addedAt:new Date(value.addedAt).toISOString()} : {}),
   duration:Number.isFinite(value.duration)?Math.max(0,Math.min(86400,value.duration)):0};
}
function trackKey(ref){
 const fields=[ref.title,ref.artist,ref.album].map(value=>value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' '));
 return hash(JSON.stringify([...fields,Math.round(ref.duration||0)])).slice(0,28);
}
function cleanedQueue(value){
 if(!Array.isArray(value)||value.length>100)throw error(400,'File d’attente invalide.');
 return value.map(reference).filter(Boolean);
}
function playlist(value){
 const name=asText(value?.name,80);
 if(!name||!Array.isArray(value.tracks)||value.tracks.length>500)throw error(400,'Playlist invalide.');
 const cover=typeof value.cover==='string'&&value.cover.length<=56000&&/^data:image\/jpeg;base64,[a-z0-9+/]+={0,2}$/i.test(value.cover)?value.cover:null;
 return {name,tracks:value.tracks.map(reference).filter(Boolean),cover};
}
function changes(input){
 if(input==null)return null;
 if(!input||typeof input!=='object')throw error(400,'Synchronisation invalide.');
 const output={};
 for(const [key,max] of [['favorites',3000],['playlists',300],['history',200]]){
  if(!own(input,key))continue;
  const items=input[key];
  if(!Array.isArray(items)||items.length>max)throw error(400,'Synchronisation trop volumineuse.');
  output[key]=items.map(item=>{
   if(key==='playlists'){
    if(!idOk(item?.id))throw error(400,'Identifiant de playlist invalide.');
    return {id:item.id,value:item.value==null?null:playlist(item.value),previous:item.previous?playlist(item.previous):null};
   }
   const ref=reference(item?.track);
   if(!ref)throw error(400,'Morceau synchronisé invalide.');
   return {id:trackKey(ref),track:ref,remove:item.remove===true};
  });
 }
 if(input.preferences&&typeof input.preferences==='object'){
  output.preferences=Object.fromEntries(Object.entries(input.preferences).flatMap(([key,value])=>{
   if(own(preferenceValues,key)&&preference(key,value))return [[key,value]];
   if(!studioPreferences.keys.includes(key)||!own(value,'value')||Object.keys(value).length!==1)return [];
   const valid=studioPreferences.validate(key,value.value);
   return valid===undefined?[]:[[key,{value:valid}]];
  }));
 }
 return output;
}
function mergeState(state,diff,now){
 if(!diff)return false;
 let updated=false;
 const assign=(collection,key,value)=>{
  if(value===null){if(own(collection,key)){delete collection[key];updated=true;}return;}
  if(JSON.stringify(collection[key])!==JSON.stringify(value)){collection[key]=value;updated=true;}
 };
 for(const {id,track,remove} of diff.favorites||[])assign(state.favorites,id,remove?null:track);
 for(const {id,value,previous} of diff.playlists||[]){
  const current=state.playlists[id];
  if(!value||!current||!previous){assign(state.playlists,id,value);continue;}
  const baseKeys=new Set(previous.tracks.map(trackKey));
  const nextKeys=new Set(value.tracks.map(trackKey));
  const removed=new Set([...baseKeys].filter(key=>!nextKeys.has(key)));
  const kept=new Set(current.tracks.map(trackKey));
  const rearranged=JSON.stringify(previous.tracks.map(trackKey))!==JSON.stringify(value.tracks.map(trackKey));
  const ordered=rearranged?value.tracks.filter(ref=>!baseKeys.has(trackKey(ref))||kept.has(trackKey(ref))):current.tracks;
  const dates=new Map(current.tracks.filter(ref=>ref.addedAt).map(ref=>[trackKey(ref),ref.addedAt]));
  const dated=ordered.map(ref=>!ref.addedAt&&dates.has(trackKey(ref))?{...ref,addedAt:dates.get(trackKey(ref))}:ref);
  const seen=new Set(ordered.map(trackKey));
  const added=current.tracks.filter(ref=>!seen.has(trackKey(ref))&&!removed.has(trackKey(ref)));
  assign(state.playlists,id,{name:value.name!==previous.name?value.name:current.name,
   cover:value.cover!==previous.cover?value.cover:current.cover,tracks:[...dated,...added].slice(0,500)});
 }
 for(const {id,track,remove} of [...(diff.history||[])].reverse())assign(state.history,id,remove?null:{track,at:now,sequence:++state.historyClock});
 for(const [key,value] of Object.entries(diff.preferences||{}))assign(state.preferences,key,value);
 if(Object.keys(state.favorites).length>3000||Object.keys(state.playlists).length>300||JSON.stringify(state).length>2_500_000)
  throw error(413,'Limite Connect atteinte pour les favoris ou playlists.');
 const history=Object.entries(state.history).sort((a,b)=>b[1].sequence-a[1].sequence);
 for(const [id] of history.slice(200))delete state.history[id];
 if(updated)state.revision++;
 return updated;
}
function snapshot(input,now){
 if(!input||typeof input!=='object')return null;
 const track=reference(input.track);
 return {track,position:Number.isFinite(input.position)?Math.max(0,Math.min(input.position,86400)):0,
  paused:input.paused!==false||!track,queue:cleanedQueue(input.queue||[]),
  volume:Number.isFinite(input.volume)?Math.max(0,Math.min(input.volume,1)):null,volumeSupported:input.volumeSupported===true,at:now};
}
function enqueue(doc,target,kind,value,now){
 const pending=doc.commands.filter(command=>command.target===target);
 if(pending.length>=24)throw error(429,'Trop de commandes en attente.');
 const command={id:crypto.randomUUID(),target,kind,value,expires:now+COMMAND_TTL};
 doc.commands.push(command);
 return command;
}
function activeDevices(doc,now){
 return Object.values(doc.devices).map(({id,name,type,lastSeen,volumeSupported})=>({id,name,type,lastSeen,volumeSupported,online:now-lastSeen<DEVICE_ALIVE}));
}
function sweep(doc,now){
 doc.commands=doc.commands.filter(command=>command.expires>now);
 if(doc.transfer&&doc.transfer.expires<=now){doc.transfer=null;doc.feedback='Le transfert a expiré.';}
}
function digestEqual(a,b){
 return typeof a==='string'&&typeof b==='string'&&a.length===b.length&&crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
}
function safeMaps(doc){
 for(const key of ['devices'])doc[key]=Object.assign(map(),doc[key]);
 for(const key of ['favorites','playlists','history','preferences'])doc.state[key]=Object.assign(map(),doc.state[key]);
 return doc;
}

module.exports=function mountConnect(app,express,{db,publicMode,publicTracks,publishedAudioSize,socialAdmin={}}){
 const url=process.env.SPICIFY_DATABASE_URL;
 let site;
 try{const parsed=new URL(process.env.SPICIFY_CONNECT_ORIGIN||process.env.SPICIFY_PUBLIC_ORIGIN);if(parsed.protocol==='https:')site=parsed;}catch{}
 const enabled=!publicMode||Boolean(url&&site);
 const registrationMode=process.env.SPICIFY_REGISTRATION_MODE ?? 'open';
 const inviteHash=process.env.SPICIFY_INVITE_SHA256 || '';
 if(!['open','closed','invite'].includes(registrationMode) ||
   (registrationMode==='invite' && !/^[a-f0-9]{64}$/.test(inviteHash)))
  throw Error('Configuration des inscriptions Spicify invalide.');
 const mailKey=process.env.SPICIFY_RESEND_API_KEY;
 const mailFrom=process.env.SPICIFY_MAIL_FROM;
 const totpKey=totp.configKey(process.env.SPICIFY_TOTP_KEY);
 const emailReady=Boolean(publicMode&&enabled&&mailKey&&mailFrom);
 let pool,initialized;
 if(publicMode&&enabled){
  const {Pool}=require('pg');
  pool=new Pool({connectionString:url,max:5,connectionTimeoutMillis:5000});
  pool.on('error',()=>console.error('Connexion PostgreSQL Connect interrompue.'));
 }else if(!publicMode)db.exec('CREATE TABLE IF NOT EXISTS connect_accounts (id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL, data TEXT NOT NULL)');
 const accounts=pool?'spicify_connect_accounts':'connect_accounts';
 const socialSchema=`
   CREATE TABLE IF NOT EXISTS spicify_social_pairs (
    a text NOT NULL REFERENCES ${accounts}(id) ON DELETE CASCADE,
    b text NOT NULL REFERENCES ${accounts}(id) ON DELETE CASCADE,
    state text NOT NULL CHECK(state IN ('none','pending','friends')),
    sender text, block_a integer NOT NULL, block_b integer NOT NULL,
    updated bigint NOT NULL, revision integer NOT NULL, PRIMARY KEY(a,b)
   );
   CREATE INDEX IF NOT EXISTS spicify_social_pairs_by_second ON spicify_social_pairs(b);
   CREATE TABLE IF NOT EXISTS spicify_collaborative_playlists (
    id text PRIMARY KEY, owner text NOT NULL REFERENCES ${accounts}(id) ON DELETE CASCADE,
    data text NOT NULL, audience text NOT NULL, updated bigint NOT NULL, revision integer NOT NULL
   );
   CREATE INDEX IF NOT EXISTS spicify_collaborative_playlists_by_owner ON spicify_collaborative_playlists(owner);
   CREATE TABLE IF NOT EXISTS spicify_social_reports (
    id text PRIMARY KEY, reporter text NOT NULL REFERENCES ${accounts}(id) ON DELETE CASCADE,
    target text NOT NULL REFERENCES ${accounts}(id) ON DELETE CASCADE, category text NOT NULL,
    created bigint NOT NULL, bucket bigint NOT NULL, status text NOT NULL, reviewed bigint,
    UNIQUE(reporter,target,bucket)
   );
   CREATE INDEX IF NOT EXISTS spicify_social_reports_recent ON spicify_social_reports(created);
   CREATE TABLE IF NOT EXISTS spicify_social_moderation_log (
    id text PRIMARY KEY, target text NOT NULL REFERENCES ${accounts}(id) ON DELETE CASCADE,
    decision text NOT NULL, created bigint NOT NULL, UNIQUE(target,created)
   );
 `;
 if(!pool&&!publicMode)db.exec(socialSchema);
 async function ensure(){
  if(!pool)return;
  initialized ||= pool.query(`
   CREATE TABLE IF NOT EXISTS spicify_connect_accounts (id text PRIMARY KEY, username text UNIQUE NOT NULL, data jsonb NOT NULL);
   CREATE UNIQUE INDEX IF NOT EXISTS spicify_verified_email_v1 ON spicify_connect_accounts ((data->>'email')) WHERE data ? 'email';
   ${socialSchema}
  `)
    .catch(failure=>{initialized=null;throw failure;});
  await initialized;
 }
 async function byName(username){
  if(pool){await ensure();return (await pool.query('SELECT id,data FROM spicify_connect_accounts WHERE username=$1',[username])).rows[0];}
  const row=db.prepare('SELECT id,data FROM connect_accounts WHERE username=?').get(username);
  return row?{id:row.id,data:JSON.parse(row.data)}:null;
 }
 async function byEmail(email){
  if(!emailReady||!email)return null;
  await ensure();
  return (await pool.query("SELECT id,data FROM spicify_connect_accounts WHERE data ? 'email' AND data->>'email'=$1",[email])).rows[0];
 }
 function normalizedEmail(value){
  const email=typeof value==='string'?value.trim().toLowerCase():'';
  return email.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)?email:'';
 }
 function issue(doc,field,now,ttl,details={}){
  if(doc[field]?.sentAt>now-60_000)return null;
  const secret=crypto.randomBytes(32).toString('base64url');
  doc[field]={...details,digest:hash(secret),sentAt:now,expires:now+ttl};
  return secret;
 }
 function parseMailLink(input){
  const match=typeof input==='string'&&/^([a-f0-9-]{36})\.([A-Za-z0-9_-]{43})$/.exec(input);
  if(!match)throw error(400,'Lien invalide ou expiré.');
  return {id:match[1],digest:hash(match[2])};
 }
 function validMailLink(pending,digest,now){
  if(!pending||pending.expires<=now||!digestEqual(pending.digest,digest))
   throw error(400,'Lien invalide ou expiré.');
 }
 async function sendAccountMail(to,id,secret,kind){
  const url=new URL('/',site);
  url.hash=kind+'='+id+'.'+secret;
  const label=kind==='verify-email'?'Confirmer mon adresse':'Choisir un nouveau mot de passe';
  const response=await fetch('https://api.resend.com/emails',{
   method:'POST',signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+mailKey,'Content-Type':'application/json'},
   body:JSON.stringify({from:mailFrom,to:[to],subject:'Spicify · '+label,text:label+' : '+url.href,
    html:'<h1 style="color:#e96532">Spicify</h1><p><a href="'+url.href+'">'+label+'</a></p><p>Si tu n’as pas demandé ce lien, tu peux ignorer cet e-mail.</p>'})
  });
  if(!response.ok)throw error(503,'Impossible d’envoyer le message pour le moment.');
 }
 function securityMail(to,action){
  if(!emailReady||!to)return;
  void fetch('https://api.resend.com/emails',{
   method:'POST',signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+mailKey,'Content-Type':'application/json'},
   body:JSON.stringify({from:mailFrom,to:[to],subject:'Spicify · Modification de sécurité',
    text:'Spicify : '+action+' Si tu n’es pas à l’origine de cette modification, consulte la sécurité de ton compte.',
    html:'<h1 style="color:#e96532">Spicify</h1><p>'+action+'</p><p>Si tu n’es pas à l’origine de cette modification, consulte la sécurité de ton compte.</p>'})
  }).then(response=>{if(!response.ok)console.warn('Notification de sécurité Connect indisponible.');})
    .catch(()=>console.warn('Notification de sécurité Connect indisponible.'));
 }
 async function create(id,username,doc){
  if(pool){await ensure();return (await pool.query('INSERT INTO spicify_connect_accounts(id,username,data) VALUES($1,$2,$3) ON CONFLICT(username) DO NOTHING',[id,username,JSON.stringify(doc)])).rowCount>0;}
  return Boolean(db.prepare('INSERT OR IGNORE INTO connect_accounts(id,username,data) VALUES(?,?,?)').run(id,username,JSON.stringify(doc)).changes);
 }
 async function mutate(id,action){
  if(!pool)return db.transaction(()=>{
   const row=db.prepare('SELECT data FROM connect_accounts WHERE id=?').get(id);
   if(!row)throw error(401,'Session Connect invalide.');
   const doc=safeMaps(JSON.parse(row.data));const result=action(doc);
   if(result===removeAccount)db.prepare('DELETE FROM connect_accounts WHERE id=?').run(id);
   else db.prepare('UPDATE connect_accounts SET data=? WHERE id=?').run(JSON.stringify(doc),id);
   return result;
  })();
  await ensure();
  const client=await pool.connect();
  try{
   await client.query('BEGIN');
   const row=(await client.query('SELECT data FROM spicify_connect_accounts WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!row)throw error(401,'Session Connect invalide.');
   const doc=safeMaps(row.data);const result=action(doc);
   if(result===removeAccount)await client.query('DELETE FROM spicify_connect_accounts WHERE id=$1',[id]);
   else await client.query('UPDATE spicify_connect_accounts SET data=$1 WHERE id=$2',[JSON.stringify(doc),id]);
   await client.query('COMMIT');return result;
  }catch(failure){await client.query('ROLLBACK').catch(()=>{});throw failure;}
  finally{client.release();}
 }
 function authenticate(req,action){
  const token=/^Bearer ([\da-f-]{36})\.([A-Za-z0-9_-]{43})$/i.exec(req.get('authorization')||'');
  if(!token)throw error(401,'Connecte-toi à Spicify Connect.');
  const digest=hash(token[2]),now=Date.now();
  return mutate(token[1],doc=>{
   const device=Object.values(doc.devices).find(item=>digestEqual(item.token,digest)&&item.expires>now);
   if(!device)throw error(401,'Session Connect expirée ou appareil déconnecté.');
   sweep(doc,now);return action(doc,device,now,token[1]);
  });
 }
 function profile(doc){
  return {username:doc.username,displayName:doc.displayName||doc.username,email:doc.email||null,
   createdAt:doc.createdAt||null,lastLoginAt:doc.lastLoginAt||null,emailReady,
   mfaEnabled:Boolean(doc.mfa),mfaAvailable:Boolean(totpKey),recoveryRemaining:doc.mfa?.recovery?.length||0};
 }
 function sessions(doc,device,now){
  return Object.values(doc.devices).filter(item=>item.expires>now).map(item=>({
   id:item.id,name:item.name,type:item.type,createdAt:item.createdAt||null,lastSeen:item.lastSeen,
   expires:item.expires,current:item.id===device.id
  }));
 }
 function revokeSessions(doc,device){
  doc.devices=device?Object.assign(map(),{[device.id]:device}):map();
  Object.assign(doc,{commands:[],activeDevice:device?.id||null,playback:null,transfer:null});
 }
 function secondFactor(doc,id,now,code){
  if(!doc.mfa)return null;
  if(!totpKey)return {status:503,message:'La double authentification est temporairement indisponible.'};
  if(doc.mfa.lockedUntil>now)return {status:429,message:'Trop de codes incorrects. Réessaie dans quelques minutes.'};
  if(typeof code!=='string'||!code.trim())return {status:401,required:true,message:'Saisis ton code de sécurité.'};
  let step;
  try{step=totp.acceptedStep(totp.open(totpKey,id,doc.mfa.secret),code.trim(),now,doc.mfa.lastStep);}
  catch{return {status:503,message:'La double authentification est temporairement indisponible.'};}
  if(step!==null||totp.burnRecovery(doc.mfa.recovery,code)){
   if(step!==null)doc.mfa.lastStep=step;
   doc.mfa.failed=0;delete doc.mfa.lockedUntil;
   return null;
  }
  doc.mfa.failed=(doc.mfa.failed||0)+1;
  if(doc.mfa.failed>=5){doc.mfa.failed=0;doc.mfa.lockedUntil=now+5*60_000;}
  return {status:401,message:'Code incorrect, expiré ou déjà utilisé.'};
 }
 function requireSecondFactor(result){
  if(result?.factorFailure)throw error(result.factorFailure.status,result.factorFailure.message);
  return result;
 }
 async function reauthenticate(req,action,prepare){
  const password=req.body?.password;
  if(typeof password!=='string'||!password||password.length>160)throw error(400,'Saisis ton mot de passe actuel.');
  const proof=await authenticate(req,(doc,device)=>({deviceId:device.id,salt:doc.salt,derived:doc.derived}));
  const candidate=(await scrypt(password,proof.salt,64)).toString('hex');
  if(!digestEqual(candidate,proof.derived))throw error(401,'Mot de passe incorrect.');
  const prepared=prepare?await prepare():undefined;
  const result=await authenticate(req,(doc,device,now,id)=>{
   if(device.id!==proof.deviceId||!digestEqual(candidate,doc.derived))throw error(401,'Reconnecte-toi.');
   const failure=secondFactor(doc,id,now,req.body?.securityCode);
   if(failure)return {factorFailure:failure};
   return action(doc,device,now,id,prepared);
  });
  return requireSecondFactor(result);
 }
 function createDevice(doc,id,input){
  const now=Date.now();
  const type=['iphone','windows','android','web'].includes(input?.type)?input.type:'web';
  const existing=idOk(input?.deviceId)?doc.devices[input.deviceId]:null;
  if(!existing&&Object.keys(doc.devices).length>=15)throw error(409,'Déconnecte un ancien appareil avant d’en ajouter un autre.');
  const value=crypto.randomBytes(32).toString('base64url');
  const deviceId=existing?.id||crypto.randomUUID();
  doc.lastLoginAt=new Date(now).toISOString();
  doc.loginAudit=[{at:doc.lastLoginAt,name:asText(input?.deviceName,48)||type,type},...(doc.loginAudit||[])].slice(0,25);
  doc.devices[deviceId]={id:deviceId,createdAt:now,name:asText(input?.deviceName,48)||existing?.name||type,type,lastSeen:now,
   token:hash(value),expires:now+SESSION,volumeSupported:false};
  if(!doc.activeDevice)doc.activeDevice=deviceId;
  return {token:id+'.'+value,deviceId,username:doc.username};
 }
 const router=express.Router();
 router.use((req,res,next)=>{
  res.set('Cache-Control','no-store');res.vary('Origin');
  const origin=req.get('origin');
  const host=req.get('host');
  if(publicMode){
   if(!enabled)return res.status(503).json({error:'Spicify Connect attend PostgreSQL et l’adresse HTTPS du site.'});
   if(host!==site.host||req.get('x-forwarded-proto')!=='https')return res.sendStatus(403);
   // WebView2 uses a fixed local origin. Connect uses a Bearer token and no cookies.
   if(origin==='http://127.0.0.1:3005'){
    res.set('Access-Control-Allow-Origin',origin);
    res.set('Access-Control-Allow-Methods','POST, OPTIONS');
    res.set('Access-Control-Allow-Headers','Content-Type, Authorization');
    res.set('Access-Control-Max-Age','600');
   }else if(origin&&origin!==site.origin)return res.sendStatus(403);
  }else if(!['127.0.0.1:'+req.socket.localPort,'localhost:'+req.socket.localPort].includes(host)||origin&&origin!=='http://'+host)return res.sendStatus(403);
  if(req.method==='OPTIONS')return res.sendStatus(204);
  if(req.method!=='GET'&&(req.method!=='POST'||!req.is('application/json')))return res.sendStatus(415);
  next();
 });
 router.use(express.json({limit:'3mb'}));
 const wrap=handler=>(req,res)=>Promise.resolve().then(()=>handler(req,res)).catch(failure=>{
  if(failure.connect)return res.status(failure.status).json({error:failure.message});
  res.status(503).json({error:'Spicify Connect est temporairement indisponible.'});
 });
 const authLimit=rateLimit({windowMs:15*60000,limit:30,keyGenerator:()=> 'connect',standardHeaders:false,legacyHeaders:false,
  validate:{xForwardedForHeader:false},handler:(req,res)=>res.status(429).json({error:'Trop de tentatives. Réessaie plus tard.'})});
 const accountLimit=rateLimit({windowMs:15*60000,limit:30,keyGenerator:req=>hash(req.get('authorization')||''),
  standardHeaders:false,legacyHeaders:false,validate:{xForwardedForHeader:false},
  handler:(req,res)=>res.status(429).json({error:'Trop de tentatives. Réessaie plus tard.'})});
 router.get('/status',(req,res)=>res.json({enabled,cloud:Boolean(pool),emailReady}));
 const analysisLimit=rateLimit({windowMs:60000,limit:160,keyGenerator:()=> 'audio-analysis',standardHeaders:false,legacyHeaders:false,
  message:{error:'Trop de demandes d’analyse. Réessaie dans un instant.'}});
 router.post('/audio-analysis',analysisLimit,wrap(async(req,res)=>{
  const input=req.body||{};
  if(!/^Bearer [\da-f-]{36}\.[A-Za-z0-9_-]{43}$/i.test(req.get('authorization')||''))throw error(401,'Connecte-toi à Spicify Connect.');
  if(!idOk(input.track)||!Number.isSafeInteger(input.size)||input.size<1)throw error(400,'Référence audio invalide.');
  const validSize=publishedAudioSize?await publishedAudioSize(input.track):null;
  const analysis=await authenticate(req,doc=>{
   if(validSize!==input.size)throw error(404,'Titre indisponible dans le catalogue.');
   const records=Array.isArray(doc.audioAnalysis)?doc.audioAnalysis:[];
   if(input.measurements===undefined)return records.find(record=>record.track===input.track&&record.size===validSize)?.measurements||null;
   const source=input.measurements;
   if(!source||source.method!==2||!Number.isFinite(source.seconds)||source.seconds<=0||source.seconds>90)
    throw error(400,'Mesures audio invalides.');
   const bounds={rms:[-240,30],peak:[-240,30],crest:[0,120],dynamicRange:[0,120],centroid:[0,24000],bpm:[35,300],lufs:[-70,30]};
   const measurements={method:2,seconds:source.seconds,...Object.fromEntries(Object.entries(bounds).map(([field,[min,max]])=>{
    const value=source[field];
    if(value===undefined||value===null)return [field,null];
    if(!Number.isFinite(value)||value<min||value>max)throw error(400,'Mesures audio invalides.');
    return [field,Number(value.toFixed(3))];
   }))};
   if(source.key!==undefined&&source.key!==null){
    if(typeof source.key!=='string'||!/^[A-G]#? (?:major|minor)$/.test(source.key))throw error(400,'Tonalité invalide.');
    measurements.key=source.key;
   }
   doc.audioAnalysis=[{track:input.track,size:validSize,measurements},...records.filter(record=>record.track!==input.track)].slice(0,120);
   return measurements;
  });
  res.json({analysis});
 }));
 router.post('/register',authLimit,wrap(async(req,res)=>{
  if(registrationMode==='closed')throw error(403,'Les inscriptions sont fermées.');
  if(registrationMode==='invite'){
   const invite=req.body?.invite;
   if(typeof invite!=='string'||!invite||invite.length>128||!digestEqual(hash(invite.trim()),inviteHash))
    throw error(403,'Un code d’invitation valide est nécessaire.');
  }
  const username=asText(req.body?.username,36).toLowerCase();
  const password=req.body?.password;
  if(!/^[a-z0-9][a-z0-9._-]{2,35}$/.test(username)||typeof password!=='string'||password.length<12||password.length>160)
   throw error(400,'Choisis un identifiant de 3 à 36 caractères et un mot de passe de 12 caractères minimum.');
  const id=crypto.randomUUID(),salt=crypto.randomBytes(16).toString('hex');
  const derived=(await scrypt(password,salt,64)).toString('hex');
  const doc={username,salt,derived,createdAt:new Date().toISOString(),devices:map(),commands:[],activeDevice:null,playback:null,transfer:null,
    state:{revision:0,historyClock:0,favorites:map(),playlists:map(),history:map(),preferences:map()}};
  if(emailReady){
   const email=normalizedEmail(req.body?.email);
   if(!email||password!==req.body?.confirmation)
    throw error(400,'Saisis une adresse e-mail valide et confirme ton mot de passe.');
   if(await byEmail(email))throw error(409,'Ce compte ne peut pas être créé avec ces informations.');
   doc.awaitingActivation=true;
   const secret=issue(doc,'pendingEmail',Date.now(),30*60_000,{email});
   if(!await create(id,username,doc))throw error(409,'Cet identifiant est déjà pris.');
   try{await sendAccountMail(email,id,secret,'verify-email');}
   catch{
    return res.status(202).json({pendingVerification:true,mailSent:false});
   }
   return res.status(202).json({pendingVerification:true,mailSent:true});
  }
  const credentials=createDevice(doc,id,req.body);
  if(!await create(id,username,doc))throw error(409,'Cet identifiant est déjà pris.');
  res.status(201).json(credentials);
 }));
 router.post('/login',authLimit,wrap(async(req,res)=>{
  const identity=asText(req.body?.username,254).toLowerCase(),password=req.body?.password;
  const account=identity.includes('@')?await byEmail(normalizedEmail(identity)):await byName(identity);
  if(typeof password!=='string'||!password||password.length>160)throw error(401,'Identifiant ou mot de passe incorrect.');
  const candidate=(await scrypt(password,account?.data.salt||'dummy-connect-salt',64)).toString('hex');
  if(!account||!digestEqual(candidate,account.data.derived))throw error(401,'Identifiant ou mot de passe incorrect.');
  const credentials=await mutate(account.id,doc=>{
   if(!digestEqual(candidate,doc.derived))throw error(401,'Identifiant ou mot de passe incorrect.');
   if(doc.awaitingActivation){
    const previous=doc.pendingEmail;
    const secret=emailReady&&previous?issue(doc,'pendingEmail',Date.now(),30*60_000,{email:previous.email}):null;
    return {pendingVerification:true,resend:secret?{email:previous.email,secret}:null};
   }
   const failure=secondFactor(doc,account.id,Date.now(),req.body?.securityCode);
   if(failure)return {factorFailure:failure};
   return createDevice(doc,account.id,req.body);
  });
  if(credentials.factorFailure?.required)return res.status(202).json({requiresTotp:true});
  requireSecondFactor(credentials);
  if(credentials.pendingVerification){
   let mailSent=false;
   if(credentials.resend){
    try{
     await sendAccountMail(credentials.resend.email,account.id,credentials.resend.secret,'verify-email');
     mailSent=true;
    }catch{}
   }
   return res.status(202).json({pendingVerification:true,mailSent});
  }
  res.json(credentials);
 }));
 router.post('/email-enroll',authLimit,wrap(async(req,res)=>{
  if(!emailReady)throw error(503,'La vérification par e-mail est indisponible.');
  const email=normalizedEmail(req.body?.email),password=req.body?.password;
  if(!email||typeof password!=='string'||!password||password.length>160)
   throw error(400,'Saisis une adresse valide et ton mot de passe actuel.');
  const {id,secret}=await reauthenticate(req,(doc,device,now,id)=>{
   const secret=issue(doc,'pendingEmail',now,30*60_000,{email});
   if(!secret)throw error(429,'Attends une minute avant de demander un autre e-mail.');
   return {id,secret};
  });
  await sendAccountMail(email,id,secret,'verify-email');
  res.json({ok:true});
 }));
 router.post('/verify-email',authLimit,wrap(async(req,res)=>{
  if(!emailReady)throw error(503,'La vérification par e-mail est indisponible.');
  const {id,digest}=parseMailLink(req.body?.token);
  const password=req.body?.password;
  if(typeof password!=='string'||!password||password.length>160)throw error(400,'Saisis ton mot de passe actuel.');
  try{
   const proof=await mutate(id,doc=>{
    validMailLink(doc.pendingEmail,digest,Date.now());
    return {salt:doc.salt,derived:doc.derived};
   });
   const candidate=(await scrypt(password,proof.salt,64)).toString('hex');
   const previousEmail=await mutate(id,doc=>{
    validMailLink(doc.pendingEmail,digest,Date.now());
    if(!digestEqual(candidate,doc.derived))throw error(401,'Mot de passe incorrect.');
    delete doc.awaitingActivation;
    const previousEmail=doc.email;
    doc.email=doc.pendingEmail.email;
    delete doc.pendingEmail;
    delete doc.pendingReset;
    return previousEmail;
   });
   securityMail(previousEmail,'L’adresse e-mail de ton compte a été modifiée.');
  }catch(failure){
   if(failure.code==='23505')throw error(409,'Cette adresse ne peut pas être associée à ce compte.');
   if(failure.status===401&&!failure.message.includes('Mot de passe'))throw error(400,'Lien invalide ou expiré.');
   throw failure;
  }
  res.json({ok:true});
 }));
 router.post('/forgot-password',authLimit,wrap(async(req,res)=>{
  if(!emailReady)throw error(503,'La récupération par e-mail est indisponible.');
  const email=normalizedEmail(req.body?.email);
  if(!email)throw error(400,'Saisis une adresse e-mail valide.');
  const account=await byEmail(email);
  if(account){
   const secret=await mutate(account.id,doc=>doc.email===email?issue(doc,'pendingReset',Date.now(),20*60_000):null);
   if(secret)void sendAccountMail(email,account.id,secret,'reset-password').catch(()=>console.warn('Envoi de la récupération Connect indisponible.'));
  }
  res.json({ok:true});
 }));
 router.post('/reset-password',authLimit,wrap(async(req,res)=>{
  if(!emailReady)throw error(503,'La récupération par e-mail est indisponible.');
  const {id,digest}=parseMailLink(req.body?.token);
  const password=req.body?.password;
  if(typeof password!=='string'||password.length<12||password.length>160||password!==req.body?.confirmation)
   throw error(400,'Choisis un mot de passe de 12 caractères minimum et confirme-le.');
  const salt=crypto.randomBytes(16).toString('hex');
  const derived=(await scrypt(password,salt,64)).toString('hex');
  try{
   await mutate(id,doc=>{
    validMailLink(doc.pendingReset,digest,Date.now());
    delete doc.pendingReset;
    delete doc.pendingEmail;
    Object.assign(doc,{salt,derived,devices:map(),commands:[],activeDevice:null,playback:null,transfer:null});
   });
  }catch(failure){
   if(failure.status===401)throw error(400,'Lien invalide ou expiré.');
   throw failure;
  }
  res.json({ok:true});
 }));
 router.post('/account',wrap(async(req,res)=>{
  const result=await authenticate(req,(doc,device,now)=>({profile:profile(doc),sessions:sessions(doc,device,now),loginAudit:doc.loginAudit||[]}));
  res.json(result);
 }));
 router.post('/account-profile',accountLimit,wrap(async(req,res)=>{
  const displayName=asText(req.body?.displayName,64);
  if(!displayName)throw error(400,'Choisis un nom affiché.');
  const result=await authenticate(req,doc=>{doc.displayName=displayName;return profile(doc);});
  res.json(result);
 }));
 router.post('/account-export',accountLimit,wrap(async(req,res)=>{
  const result=await reauthenticate(req,(doc,device,now)=>({
   format:'spicify-connect-export',version:1,exportedAt:new Date(now).toISOString(),
   profile:profile(doc),sessions:sessions(doc,device,now),loginAudit:doc.loginAudit||[],library:doc.state,
   playback:doc.playback||null,social:doc.social||null
  }));
  res.json(result);
 }));
 router.post('/account-password',accountLimit,wrap(async(req,res)=>{
  const next=req.body?.newPassword;
  if(typeof next!=='string'||next.length<12||next.length>160||next!==req.body?.confirmation)
   throw error(400,'Choisis un nouveau mot de passe de 12 caractères minimum et confirme-le.');
  const email=await reauthenticate(req,(doc,device,now,id,credentials)=>{
   Object.assign(doc,credentials);
   delete doc.pendingReset;
   delete doc.pendingEmail;
   revokeSessions(doc,device);
   return doc.email;
  },async()=>{
   const salt=crypto.randomBytes(16).toString('hex');
   return {salt,derived:(await scrypt(next,salt,64)).toString('hex')};
  });
  securityMail(email,'Le mot de passe de ton compte a été modifié.');
  res.json({ok:true});
 }));
 router.post('/account-totp-start',accountLimit,wrap(async(req,res)=>{
  if(!totpKey)throw error(503,'La double authentification doit être configurée sur le serveur.');
  const result=await reauthenticate(req,(doc,device,now,id)=>{
   if(doc.mfa)throw error(409,'La double authentification est déjà activée.');
   const secret=crypto.randomBytes(20);
   doc.pendingMfa={secret:totp.seal(totpKey,id,secret),expires:now+10*60_000,failed:0,device:device.id};
   return {secret:totp.base32(secret),username:doc.username};
  });
  const label=encodeURIComponent('Spicify:'+result.username);
  const uri='otpauth://totp/'+label+'?secret='+result.secret+'&issuer=Spicify&algorithm=SHA1&digits=6&period=30';
  const qr=await require('qrcode').toDataURL(uri,{errorCorrectionLevel:'M',width:240,margin:4});
  res.json({secret:result.secret,qr});
 }));
 router.post('/account-totp-confirm',accountLimit,wrap(async(req,res)=>{
  if(!totpKey)throw error(503,'La double authentification est indisponible.');
  const result=await reauthenticate(req,(doc,device,now,id)=>{
   const pending=doc.pendingMfa;
   if(doc.mfa||!pending||pending.expires<=now||pending.device!==device.id||
      pending.failed>=5)return {factorFailure:{status:409,message:'Recommence la configuration du code.'}};
   const step=totp.acceptedStep(totp.open(totpKey,id,pending.secret),req.body?.activationCode,now);
   if(step===null){pending.failed++;return {factorFailure:{status:401,message:'Code incorrect ou expiré.'}};}
   const {codes,digests}=totp.recoveryCodes();
   doc.mfa={secret:pending.secret,lastStep:step,recovery:digests,failed:0};
   delete doc.pendingMfa;
   delete doc.pendingEmail;
   revokeSessions(doc,device);
   return {codes,email:doc.email};
  });
  securityMail(result.email,'La double authentification est activée.');
  res.json({codes:result.codes});
 }));
 router.post('/account-totp-disable',accountLimit,wrap(async(req,res)=>{
  const email=await reauthenticate(req,(doc,device)=>{
   if(!doc.mfa)throw error(409,'La double authentification est déjà désactivée.');
   delete doc.mfa;delete doc.pendingMfa;delete doc.pendingEmail;
   revokeSessions(doc,device);
   return doc.email;
  });
  securityMail(email,'La double authentification est désactivée.');
  res.json({ok:true});
 }));
 router.post('/account-logout-all',accountLimit,wrap(async(req,res)=>{
  await reauthenticate(req,doc=>revokeSessions(doc));
  res.json({ok:true});
 }));
 router.post('/account-delete',accountLimit,wrap(async(req,res)=>{
  await reauthenticate(req,doc=>{
   if(req.body?.confirmation!==doc.username)throw error(400,'Confirme avec ton identifiant exact.');
   return removeAccount;
  });
  res.json({ok:true});
 }));
 router.post('/sync',wrap(async(req,res)=>{
  const diff=changes(req.body?.changes),acks=Array.isArray(req.body?.acks)?req.body.acks.slice(0,24):[];
  const result=await authenticate(req,(doc,device,now)=>{
   device.lastSeen=now;
   const playback=snapshot(req.body?.playback,now);
   if(playback)device.volumeSupported=playback.volumeSupported;
   for(const ack of acks){
    const command=doc.commands.find(item=>item.id===ack?.id&&item.target===device.id);
    if(!command)continue;
    doc.commands=doc.commands.filter(item=>item.id!==command.id);
    const success=ack.ok===true;
    if(command.kind==='transfer'&&doc.transfer?.id===command.id){
     const old=doc.transfer.source;doc.transfer=null;
     if(success){
      doc.activeDevice=device.id;doc.playback=playback;
      if(old&&old!==device.id&&doc.devices[old]){
       doc.commands=doc.commands.filter(item=>item.target!==old);
       enqueue(doc,old,'pause',null,now);
      }
      doc.feedback='Lecture transférée.';
     }else doc.feedback='Le transfert n’a pas abouti. La lecture source a été conservée.';
    }else if(!success)doc.feedback=asText(ack.reason,160)||'Commande non exécutée.';
   }
   if(!doc.activeDevice)doc.activeDevice=device.id;
   if(doc.activeDevice===device.id&&playback&&(playback.track||!doc.playback?.track))doc.playback=playback;
   const patchId=idOk(req.body?.patchId)?req.body.patchId:null;
   if(!patchId||device.lastPatch!==patchId){
    mergeState(doc.state,diff,now);
    if(patchId)device.lastPatch=patchId;
   }
   return {
    username:doc.username,displayName:doc.displayName||doc.username,self:device.id,devices:activeDevices(doc,now),activeDevice:doc.activeDevice,
    playback:doc.playback,feedback:doc.feedback||'',transfer:doc.transfer?{target:doc.transfer.target,expires:doc.transfer.expires}:null,
    revision:doc.state.revision,studioPreferences:true,
    state:Number(req.body?.revision)===doc.state.revision?null:doc.state,
    commands:doc.commands.filter(command=>command.target===device.id)
   };
  });
  res.json(result);
 }));
 router.post('/device',wrap(async(req,res)=>{
  const input=req.body||{};
  const result=await authenticate(req,(doc,self,now)=>{
   const target=idOk(input.target)&&doc.devices[input.target];
   if(!target)throw error(404,'Appareil introuvable.');
   if(input.action==='rename'){
    const name=asText(input.name,48);if(!name)throw error(400,'Donne un nom à cet appareil.');
    target.name=name;
   }else if(input.action==='disconnect'){
    delete doc.devices[target.id];
    doc.commands=doc.commands.filter(command=>command.target!==target.id);
    if(doc.transfer?.target===target.id||doc.transfer?.source===target.id)doc.transfer=null;
    if(doc.activeDevice===target.id){doc.activeDevice=null;doc.playback=null;}
   }else if(input.action==='select'){
    if(now-target.lastSeen>=DEVICE_ALIVE)throw error(409,'Cet appareil est hors ligne.');
    if(doc.transfer)throw error(409,'Attends la fin du transfert de lecture.');
    if(doc.activeDevice!==target.id){doc.activeDevice=target.id;}
   }else throw error(400,'Action inconnue.');
   return {ok:true,self:self.id};
  });
  res.json(result);
 }));
 router.post('/command',wrap(async(req,res)=>{
  const input=req.body||{};
  res.json(await authenticate(req,(doc,self,now)=>{
   const target=idOk(input.target)&&doc.devices[input.target];
   if(!target||now-target.lastSeen>=DEVICE_ALIVE)throw error(409,'Appareil hors ligne. Garde Spicify ouvert sur cet appareil.');
   const kind=input.kind;
   if(kind==='transfer'){
    if(doc.transfer)throw error(409,'Un transfert est déjà en cours.');
    if(!doc.playback?.track||target.id===doc.activeDevice)throw error(409,'Choisis un autre appareil après avoir lancé un titre.');
    const source=doc.devices[doc.activeDevice];
    if(!source || now-source.lastSeen>=DEVICE_ALIVE)throw error(409,'L’appareil de lecture est hors ligne.');
    const media={...doc.playback};
    if(!media.paused)media.position=Math.min(media.track.duration||86400,media.position+Math.max(0,now-media.at)/1000);
    const item=enqueue(doc,target.id,kind,media,now);
    doc.transfer={id:item.id,target:target.id,source:source.id,expires:item.expires};
    doc.feedback='Transfert en attente de l’appareil cible.';
   }else{
    if(target.id!==doc.activeDevice)throw error(409,'Choisis d’abord l’appareil actif.');
    if(!['play','pause','next','prev','seek','volume','queue','resume'].includes(kind))throw error(400,'Commande inconnue.');
    let value=null;
    if(kind==='seek'||kind==='volume'){
     if(!Number.isFinite(input.value))throw error(400,'Valeur de commande invalide.');
     if(kind==='volume'&&!target.volumeSupported)throw error(409,'Cet appareil ne permet pas de régler le volume à distance.');
     value=Math.max(0,Math.min(input.value,kind==='seek'?86400:1));
    }
    if(kind==='queue')value=cleanedQueue(input.value);
    if(kind==='resume'){if(!doc.playback?.track)throw error(409,'Aucun titre à reprendre.');value={...doc.playback,paused:false};}
    enqueue(doc,target.id,kind,value,now);doc.feedback='';
   }
   return {ok:true};
  }));
 }));
 const socialReads=new Set(['/social/me','/social/find','/social/notifications','/social/blend',
  '/social/playlists','/social/playlist-open','/social/jams','/social/jam-open','/social/recap-open']);
 const socialLimit=rateLimit({windowMs:60000,limit:40,keyGenerator:req=>
  hash(req.get('authorization')||'')+(socialReads.has(req.path)?':read':':write'),
  standardHeaders:false,legacyHeaders:false,message:{error:'Trop de demandes sociales. Réessaie dans un instant.'}});
 async function socialQuery(sql,args){
  if(pool){
   await ensure();
   let parameter=0;
   return pool.query(sql.replace(/\?/g,()=>'$'+(++parameter)),args);
  }
  const statement=db.prepare(sql);
  return statement.reader?{rows:statement.all(...args)}:{rowCount:statement.run(...args).changes};
 }
 const pausedExpression=pool?"u.data->'social'->>'paused' = 'true'":"json_extract(u.data,'$.social.paused') = 1";
 if(enabled)socialAdmin.cloudStats=async()=>{
  if(pool){
   await ensure();
   const result=await pool.query(`SELECT count(DISTINCT a.id) AS accounts,
    count(s.device) FILTER (WHERE CASE WHEN jsonb_typeof(s.device->'expires')='number' THEN (s.device->'expires')::numeric>$1 ELSE false END) AS sessions
    FROM spicify_connect_accounts a LEFT JOIN LATERAL
    jsonb_each(CASE WHEN jsonb_typeof(a.data->'devices')='object' THEN a.data->'devices' ELSE '{}'::jsonb END)
    AS s(id,device) ON true`,[Date.now()]);
   const {accounts,sessions}=result.rows[0]||{};
   return {accounts:accounts==null?null:Number(accounts),sessions:sessions==null?null:Number(sessions)};
  }
  const now=Date.now();
  const row=db.prepare(`SELECT COUNT(DISTINCT a.id) AS accounts,
   COALESCE(SUM(CASE WHEN json_extract(s.value,'$.expires')>? THEN 1 ELSE 0 END),0) AS sessions
   FROM connect_accounts a LEFT JOIN json_each(a.data,'$.devices') s ON true`).get(now);
  return row;
 };
 if(enabled)require('./social')({router,wrap,authenticate,storage:{query:socialQuery,accounts,pausedExpression},middleware:socialLimit,error,
  publicTracks,admin:socialAdmin});
 app.use('/api/connect',router);
 return enabled;
};
