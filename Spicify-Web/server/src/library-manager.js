const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {Transform}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const {rateLimit}=require('express-rate-limit');
const mm=require('music-metadata');

function libraryManager({db,MUSIC_DIR,DATA_DIR,publicMode,AUDIO_EXT,mimeFor,publicTrack,describeAudio,sendPrivateFile,operations}){
 const maxFile=64*1024*1024, coverLimit=1024*1024;
 const localFiles=path.join(MUSIC_DIR,'_spicify-managed');
 const localArt=path.join(DATA_DIR,'artwork','managed');
 const quota=Number(process.env.SPICIFY_LIBRARY_QUOTA_BYTES)||8_000_000_000;
 let site;
 try{const parsed=new URL(process.env.SPICIFY_PUBLIC_ORIGIN);if(parsed.protocol==='https:')site=parsed;}catch{}
 const password=process.env.SPICIFY_ADMIN_PASSWORD||'';
 const secret=process.env.SPICIFY_ADMIN_SECRET||'';
 const bucket=process.env.SPICIFY_R2_BUCKET;
 const account=process.env.SPICIFY_R2_ACCOUNT_ID;
 const cloud=Boolean(publicMode && site && password.length>=16 && secret.length>=32 && bucket &&
  /^[a-f0-9]{32}$/i.test(account||'') && process.env.SPICIFY_R2_ACCESS_KEY_ID && process.env.SPICIFY_R2_SECRET_ACCESS_KEY && process.env.SPICIFY_DATABASE_URL);
 let pool,r2,signingClient,commands,signObject;
 const directMedia=cloud&&process.env.SPICIFY_R2_DIRECT_MEDIA==='1';
 const linkLifetime=900;
 if(cloud){
  const {Pool}=require('pg');
  commands=require('@aws-sdk/client-s3');
  pool=new Pool({connectionString:process.env.SPICIFY_DATABASE_URL,max:3,connectionTimeoutMillis:5000});
  pool.on('error',()=>console.error('Connexion de stockage PostgreSQL interrompue.'));
  const config={region:'auto',endpoint:'https://'+account+'.r2.cloudflarestorage.com',
   credentials:{accessKeyId:process.env.SPICIFY_R2_ACCESS_KEY_ID,secretAccessKey:process.env.SPICIFY_R2_SECRET_ACCESS_KEY},
   requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED'};
  r2=new commands.S3Client(config);
  if(directMedia){
   signingClient=new commands.S3Client({...config,forcePathStyle:true});
   signObject=require('@aws-sdk/s3-request-presigner').getSignedUrl;
  }
 }
 if(!publicMode)db.exec('CREATE TABLE IF NOT EXISTS managed_library (id TEXT PRIMARY KEY, digest TEXT UNIQUE, data TEXT NOT NULL)');
 let initialized;
 async function ready(){
  if(!cloud)return;
  if(!initialized){
   initialized=pool.query('CREATE TABLE IF NOT EXISTS spicify_managed_library (id text PRIMARY KEY, digest text UNIQUE, data jsonb NOT NULL)')
    .catch(error=>{initialized=null;throw error;});
  }
  await initialized;
 }
 const fail=(status,message)=>Object.assign(new Error(message),{status,library:true});
 const requestOrigin=req=>{
  if(publicMode)return cloud && req.get('host')===site.host && req.get('x-forwarded-proto')==='https' ? site.origin : null;
  const host=req.get('host'), port=req.socket.localPort;
  return ['localhost:'+port,'127.0.0.1:'+port].includes(host)?'http://'+host:null;
 };
 const signature=value=>crypto.createHmac('sha256',secret).update(value).digest('base64url');
 const equal=(a,b)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&crypto.timingSafeEqual(x,y);};
 const sessions=new Map();
 function adminToken(req){
  return (req.get('cookie')||'').split(';').map(value=>value.trim()).find(value=>value.startsWith('__Host-spicify-admin='))?.slice('__Host-spicify-admin='.length)||'';
 }
 function authorized(req){
  if(!requestOrigin(req))return false;
  if(!publicMode)return req.get('x-spicify-local')==='1';
  const token=adminToken(req);
  if(token.length!==90)return false;
  const parts=token.split('.');
  return parts.length===3&&sessions.get(parts[1])>Date.now()&&equal(signature(parts[0]+'.'+parts[1]),parts[2]);
 }
 const loginLimiter=rateLimit({windowMs:15*60000,limit:12,keyGenerator:()=> 'library',standardHeaders:false,legacyHeaders:false,
  validate:{xForwardedForHeader:false},handler:(req,res)=>res.status(429).json({error:'Trop de tentatives. Réessaie dans 15 minutes.'})});
 async function records(client){
  if(cloud){
   try{
    await ready();
    const data=(await (client||pool).query('SELECT data FROM spicify_managed_library')).rows.map(row=>row.data);
    operations?.observation('postgresql',true);
    return data;
   }catch(error){operations?.observation('postgresql',false);throw error;}
  }
  if(publicMode)return [];
  return db.prepare('SELECT data FROM managed_library').all().map(row=>JSON.parse(row.data));
 }
 async function one(id,client){
  if(cloud){await ready();return (await (client||pool).query('SELECT data FROM spicify_managed_library WHERE id=$1',[id])).rows[0]?.data;}
  if(publicMode)return undefined;
  const row=db.prepare('SELECT data FROM managed_library WHERE id=?').get(id);
  return row?JSON.parse(row.data):undefined;
 }
 async function write(row,client){
  const data=JSON.stringify(row);
  if(cloud){
   await (client||pool).query('INSERT INTO spicify_managed_library(id,digest,data) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET data=excluded.data',[row.id,row.digest||null,data]);
   return;
  }
  db.transaction(()=>{
   db.prepare('INSERT INTO managed_library(id,digest,data) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(row.id,row.digest||null,data);
   if(row.managed)db.prepare('INSERT OR IGNORE INTO tracks(id,file_path,title,artist,album,duration,mime,mtime,size) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(row.id,path.join(localFiles,row.audio),row.title,row.artist,row.album,row.duration,row.mime,0,row.size);
  })();
 }
 let pending=Promise.resolve();
 function transaction(work){
  if(cloud)return (async()=>{
   await ready();
   const client=await pool.connect();
   try{
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('spicify-managed-library'))");
    const result=await work(client);
    await client.query('COMMIT');
    invalidateCatalogue();
    return result;
   }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}
   finally{client.release();}
  })();
  const next=pending.then(async()=>{const result=await work(null);invalidateCatalogue();return result;});
  pending=next.catch(()=>{});
  return next;
 }
 function usage(rows){
  return rows.reduce((total,row)=>total+(row.managed?row.size:0)+(row.coverSize||0),0);
 }
 function cleanText(value,max=200){return typeof value==='string'?value.trim().slice(0,max):'';}
 function position(value){
  if(value==null||value==='')return null;
  const number=Number(value);
  return Number.isInteger(number)&&number>0&&number<=9999?number:null;
 }
 function artistNames(value){
  const names=Array.isArray(value)?value:typeof value==='string'?value.split(';'):[];
  return [...new Set(names.slice(0,32).map(name=>cleanText(name)).filter(Boolean))];
 }
 function cleanLyrics(value){
  if(typeof value!=='string')return '';
  return value.trim().slice(0,32_000);
 }
 function importedLyrics(tags){
  const timed=tags?.find(tag=>tag.timeStampFormat===2&&tag.syncText?.some(line=>Number.isFinite(line.timestamp)));
  if(timed){
   const lines=timed.syncText.slice(0,1000).filter(line=>Number.isFinite(line.timestamp)&&line.timestamp>=0&&typeof line.text==='string');
   return cleanLyrics(lines.map(line=>{
    const stamp=Math.floor(line.timestamp/10);
    return '['+Math.floor(stamp/6000)+':'+String(Math.floor(stamp/100)%60).padStart(2,'0')+'.'+String(stamp%100).padStart(2,'0')+']'+line.text.replace(/[\r\n]+/g,' ');
   }).join('\n'));
  }
  return cleanLyrics(tags?.find(tag=>typeof tag.text==='string')?.text);
 }
 function validateEdits(input){
  const title=cleanText(input?.title);
  if(!title)throw fail(400,'Le titre est requis.');
  const year=input.year===''||input.year==null?null:Number(input.year);
  if(year!==null&&(!Number.isInteger(year)||year<1||year>9999))throw fail(400,'Année invalide.');
  for(const name of ['trackNumber','discNumber']){
   if(input[name]!=null&&input[name]!==''&&position(input[name])===null)throw fail(400,'Numéro de piste ou de disque invalide.');
  }
  const artist=cleanText(input.artist);
  const fields={title,artist,album:cleanText(input.album),genre:cleanText(input.genre),year};
  if(Object.hasOwn(input,'albumArtist'))fields.albumArtist=cleanText(input.albumArtist);
  if(Object.hasOwn(input,'trackNumber'))fields.trackNumber=position(input.trackNumber);
  if(Object.hasOwn(input,'discNumber'))fields.discNumber=position(input.discNumber);
  if(Object.hasOwn(input,'guestArtists'))fields.guestArtists=artistNames(input.guestArtists).filter(name=>name!==artist);
  return fields;
 }
 function photo(buffer){
  if(!Buffer.isBuffer(buffer)&&!ArrayBuffer.isView(buffer))return null;
  const data=Buffer.from(buffer);
  if(data.length<16||data.length>coverLimit)return null;
  if(data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return {data,ext:'.png',mime:'image/png'};
  if(data[0]===255&&data[1]===216&&data[2]===255)return {data,ext:'.jpg',mime:'image/jpeg'};
  return null;
 }
 async function storeObject(kind,key,body,size,mime){
  if(cloud){
   await cloudObject('r2-put',new commands.PutObjectCommand({Bucket:bucket,Key:'spicify/'+kind+'/'+key,Body:body,ContentLength:size,ContentType:mime}));
   return;
  }
  const folder=kind==='audio'?localFiles:localArt;
  await fs.promises.mkdir(folder,{recursive:true});
  if(Buffer.isBuffer(body))await fs.promises.writeFile(path.join(folder,key),body,{flag:'wx'});
  else await pipeline(body,fs.createWriteStream(path.join(folder,key),{flags:'wx'}));
 }
 async function removeObject(kind,key){
  if(!key)return;
  if(cloud)await cloudObject('r2-delete',new commands.DeleteObjectCommand({Bucket:bucket,Key:'spicify/'+kind+'/'+key}));
  else await fs.promises.unlink(path.join(kind==='audio'?localFiles:localArt,key));
 }
 async function cloudObject(operation,command,options){
  try{
   const result=await r2.send(command,options);
   operations?.observation(operation,true);
   return result;
  }catch(error){
   if(!options?.abortSignal?.aborted)operations?.observation(operation,false);
   throw error;
  }
 }
 function packed(row,base){
  const source=base ? publicTrack(base) : {id:row.id,title:row.title,artist:row.artist,album:row.album,
    filename:row.filename,duration:row.duration,size:row.size,addedAt:row.addedAt,local:false,
    url:'/api/tracks/'+encodeURIComponent(row.id)+'/stream'};
  const guestArtists=row.fields?.guestArtists??row.guestArtists??source.guestArtists??[];
  return { ...source,
   ...(row.fields||{}), mime:row.mime||base?.mime, genre:row.fields?.genre??row.genre??base?.genre??'',year:row.fields?.year??row.year??source.year??null,
   artwork:row.cover?'/api/tracks/'+encodeURIComponent(row.id)+'/artwork?v='+row.cover:
    row.cover===null?null:base?.artwork?'/api/tracks/'+encodeURIComponent(row.id)+'/artwork':null,
   albumArtist:row.fields?.albumArtist??row.albumArtist??source.albumArtist??'',
   trackNumber:Object.hasOwn(row.fields||{},'trackNumber')?row.fields.trackNumber:row.trackNumber??source.trackNumber??null,
   discNumber:Object.hasOwn(row.fields||{},'discNumber')?row.fields.discNumber:row.discNumber??source.discNumber??null,
   guestArtists,isrc:row.isrc||null,
   artists:[...new Set([row.fields?.artist??row.artist??base?.artist,...guestArtists].filter(Boolean))],
   archivedAt:row.archivedAt||null,
   ...(directMedia&&row.published!==false&&!row.archived&&!row.deleting?{
    directAudio:Boolean(row.managed&&row.audio),directArtwork:Boolean(row.cover)
   }:{}),
   bpm:row.bpm??base?.bpm,musicalKey:row.musicalKey??base?.musical_key,managed:Boolean(row.managed),published:row.published!==false,archived:Boolean(row.archived),deleting:Boolean(row.deleting) };
 }
 const duplicateHashes=new Map();
 async function hideNumberedCopies(rows){
  const originals=new Map(rows.filter(track=>!track.managed).map(track=>[track.filename,track]));
  const hidden=new Set();
  async function digest(track){
   const file=db.prepare('SELECT file_path FROM tracks WHERE id=?').get(track.id).file_path;
   const stat=await fs.promises.stat(file);
   const cached=duplicateHashes.get(file);
   if(cached?.mtime===stat.mtimeMs&&cached.size===stat.size)return cached.hash;
   const hash=crypto.createHash('sha256');
   for await(const chunk of fs.createReadStream(file))hash.update(chunk);
   const value=hash.digest('hex');
   if(duplicateHashes.size>=256)duplicateHashes.delete(duplicateHashes.keys().next().value);
   duplicateHashes.set(file,{mtime:stat.mtimeMs,size:stat.size,hash:value});
   return value;
  }
  for(const copy of rows){
   const name=copy.filename?.replace(/ \(\d+\)(?=\.[^.]+$)/,'');
   const original=originals.get(name);
   if(copy.managed||!original||original.id===copy.id||original.size!==copy.size)continue;
   try{
    if(await digest(original)!==await digest(copy))continue;
    (original.duplicateIds??=[]).push(copy.id);
    hidden.add(copy.id);
   }catch(error){if(!['ENOENT','EACCES','EPERM'].includes(error.code))throw error;}
  }
  return rows.filter(track=>!hidden.has(track.id));
 }
 async function buildCatalogue(admin=false,stored){
  const overrides=new Map((stored||await records()).map(row=>[row.id,row]));
  const output=[];
  const root=await fs.promises.realpath(MUSIC_DIR);
  for(const base of db.prepare('SELECT * FROM tracks').all()){
   const row=overrides.get(base.id)||{id:base.id};
   overrides.delete(base.id);
   if(!admin&&(row.archived||publicMode&&row.published===false))continue;
   if(!admin&&!row.managed){
    try{
     const file=fs.realpathSync(base.file_path), relative=path.relative(root,file);
     if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative)||!fs.statSync(file).isFile())continue;
    }catch(error){
     if(['ENOENT','ENOTDIR','EACCES','EPERM','ELOOP'].includes(error.code))continue;
     throw error;
    }
   }
   output.push(packed(row,row.managed?null:base));
  }
  for(const row of overrides.values()){
   if(row.managed&&(admin||!row.archived&&(!publicMode||row.published!==false)))output.push(packed(row));
  }
  const visible=admin?output:await hideNumberedCopies(output);
  return visible.sort((a,b)=>a.artist.localeCompare(b.artist)||a.album.localeCompare(b.album)||a.title.localeCompare(b.title));
 }
 let catalogueGeneration=0, catalogueCache=null, cataloguePending=null;
 function invalidateCatalogue(){
  catalogueGeneration++;
  catalogueCache=null;
  cataloguePending=null;
 }
 async function catalogueSnapshot(){
  if(catalogueCache?.expires>Date.now())return catalogueCache;
  const generation=catalogueGeneration;
  if(!cataloguePending){
   const promise=buildCatalogue().then(rows=>{
    const body=JSON.stringify(rows);
    const etag='W/"catalogue-'+crypto.createHash('sha256').update(body).digest('base64url')+'"';
    const result={rows,body,etag,expires:Date.now()+4000};
    if(generation===catalogueGeneration)catalogueCache=result;
    return result;
   }).finally(()=>{if(cataloguePending===promise)cataloguePending=null;});
   cataloguePending=promise;
  }
  const snapshot=await cataloguePending;
  if(generation!==catalogueGeneration)return catalogueSnapshot();
  return snapshot;
 }
 async function list(admin=false){return admin?buildCatalogue(true):(await catalogueSnapshot()).rows;}
 async function duplicate(baseRows,size,digest){
  if(baseRows.some(row=>row.digest===digest))return true;
  const matches=db.prepare('SELECT file_path FROM tracks WHERE size=?').all(size);
  const root=await fs.promises.realpath(MUSIC_DIR);
  for(const row of matches){
   try{
    const file=await fs.promises.realpath(row.file_path);
    const relative=path.relative(root,file);
    if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))continue;
    const hash=crypto.createHash('sha256');
    for await(const chunk of fs.createReadStream(file))hash.update(chunk);
    if(hash.digest('hex')===digest)return true;
   }catch{}
  }
  return false;
 }
 async function receive(req,filename){
  const length=Number(req.get('content-length'));
  if(!Number.isInteger(length)||length<1)throw fail(411,'Taille du fichier requise.');
  if(length>maxFile)throw fail(413,'Fichier trop volumineux. Maximum 64 Mio.');
  let size=0;
  const hash=crypto.createHash('sha256');
  const limit=new Transform({transform(chunk,encoding,callback){
   size+=chunk.length;
   if(size>maxFile){callback(fail(413,'Fichier trop volumineux.'));return;}
   hash.update(chunk);callback(null,chunk);
  }});
  await pipeline(req,limit,fs.createWriteStream(filename,{flags:'wx'}));
  if(size!==length)throw fail(400,'Transfert incomplet.');
  return {size,digest:hash.digest('hex')};
 }
 async function upload(req){
  let filename;
  try{filename=path.basename(decodeURIComponent(req.get('x-spicify-filename')||'')).slice(0,240);}catch{}
  const extension=path.extname(filename||'').toLowerCase();
  if(!AUDIO_EXT.has(extension))throw fail(415,'Format audio non accepté.');
  const temp=await fs.promises.mkdtemp(path.join(os.tmpdir(),'spicify-audio-'));
  const file=path.join(temp,'upload'+extension);
  try{
   const {size,digest}=await receive(req,file);
   let metadata;
   try{metadata=await mm.parseFile(file,{duration:true});}catch{throw fail(422,'Fichier audio invalide.');}
   const {format,common}=metadata;
   if(!format.codec||!Number.isFinite(format.duration)||format.duration<=0||!format.sampleRate||!format.numberOfChannels)throw fail(422,'Fichier audio invalide.');
   const picture=photo(common.picture?.[0]?.data);
   const id=crypto.randomUUID();
   const audio=id+extension;
   const cover=picture?id+picture.ext:null;
   const publication=req.get('x-spicify-auto-publish');
   if(publication!==undefined&&!['0','1'].includes(publication))throw fail(400,'Choix de publication invalide.');
   const row={id,managed:true,published:!publicMode||publication!=='0',archived:false,digest,audio,cover,coverSize:picture?.data.length||0,
    coverMime:picture?.mime,filename,title:cleanText(common.title)||path.basename(filename,extension),artist:cleanText(common.artist||common.albumArtist)||'Artiste inconnu',
    album:cleanText(common.album),genre:cleanText(common.genres?.join(', ')),year:common.year||null,
    albumArtist:cleanText(common.albumArtist),trackNumber:position(common.track?.no),discNumber:position(common.disk?.no),
    guestArtists:artistNames(common.artists).filter(name=>name!==common.artist),
    isrc:(common.isrc||[]).find(value=>typeof value==='string'&&/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/i.test(value))||null,
    lyrics:importedLyrics(common.lyrics),
    bpm:Number.isFinite(common.bpm)&&common.bpm>0?common.bpm:null,musicalKey:cleanText(common.key,40)||null,
    mime:mimeFor(file),duration:format.duration,size,addedAt:new Date().toISOString(),
    technical:{format:format.container,codec:format.codec,bitrate:format.bitrate,sampleRate:format.sampleRate,
     channels:format.numberOfChannels,bits:format.bitsPerSample,lossless:format.lossless,replayGain:common.replayGainTrackGain?.dB}};
   let audioAttempted=false,coverAttempted=false,written=false;
   try{
    await transaction(async client=>{
     const rows=await records(client);
     if(await duplicate(rows,size,digest))throw fail(409,'Ce fichier existe déjà dans la bibliothèque.');
     if(usage(rows)+size+row.coverSize>quota)throw fail(413,'Quota Spicify atteint.');
     audioAttempted=true;
     await storeObject('audio',audio,fs.createReadStream(file),size,row.mime);
     if(picture){coverAttempted=true;await storeObject('covers',cover,picture.data,row.coverSize,row.coverMime);}
     await write(row,client);written=true;
    });
   }catch(error){
    // A failed COMMIT response may hide a successful commit. Keep its objects
    // unless a fresh read confirms that this upload is absent.
    if(written){
     let committed;
     try{committed=await one(id);}catch{throw error;}
     if(committed)return packed(committed);
    }
    if(audioAttempted)await removeObject('audio',audio).catch(()=>{});
    if(coverAttempted)await removeObject('covers',cover).catch(()=>{});
    throw error;
   }
   return packed(row);
  }finally{await fs.promises.rm(temp,{recursive:true,force:true}).catch(()=>{});}
 }
 async function sendObject(req,res,kind,key,mime,{publicAsset=false,size}={}){
  if(!cloud){
   res.type(mime);
   return sendPrivateFile(res,path.join(kind==='audio'?localFiles:localArt,key),kind==='audio'?localFiles:localArt,{'Cache-Control':'private, no-store'});
  }
  const validator='"'+crypto.createHash('sha256').update(kind+':'+key).digest('hex')+'"';
  let range=req.get('range');
  res.set('Cache-Control','private, no-store');
  res.set('Accept-Ranges','bytes');
  if(range&&!/^bytes=(?:\d+-\d*|-\d+)$/.test(range)){
   if(Number.isFinite(size))res.set('Content-Range','bytes */'+size);
   return res.sendStatus(416);
  }
  if(publicAsset){
   res.set('ETag',validator);
   res.set('Cache-Control','private, no-cache');
   if(req.fresh)return res.status(304).end();
  }
  if(range&&req.get('if-range')&&req.get('if-range')!==validator)range=undefined;
  const controller=new AbortController();
  const disconnect=()=>{if(!res.writableFinished)controller.abort();};
  res.once('close',disconnect);
  try{
   const command=req.method==='HEAD'?commands.HeadObjectCommand:commands.GetObjectCommand;
   const data=await cloudObject(req.method==='HEAD'?'r2-head':'r2-get',
    new command({Bucket:bucket,Key:'spicify/'+kind+'/'+key,Range:range}),{abortSignal:controller.signal});
   res.type(mime);
   if(data.ContentLength!=null)res.set('Content-Length',String(data.ContentLength));
   if(data.ContentRange)res.set('Content-Range',data.ContentRange);
   res.status(data.ContentRange?206:200);
   if(req.method==='HEAD')return res.end();
   const meter=new Transform({transform(chunk,encoding,callback){
    operations?.mediaBytes(kind,chunk.length);
    callback(null,chunk);
   }});
   await pipeline(data.Body,meter,res,{signal:controller.signal});
  }catch(error){
   if(controller.signal.aborted||res.destroyed)return;
   if(error.name==='InvalidRange'||error.$metadata?.httpStatusCode===416){
    if(Number.isFinite(size))res.set('Content-Range','bytes */'+size);
    return res.sendStatus(416);
   }
   throw error;
  }finally{res.off('close',disconnect);}
 }
 async function media(req,res,next){
  if(!['GET','HEAD'].includes(req.method))return next();
  const row=await one(req.params.id);
  if(['audio-link','artwork-link'].includes(req.params.kind)){
   const audio=req.params.kind==='audio-link';
   if(req.method!=='GET'||!directMedia||!row||row.published===false||row.archived||row.deleting)return res.sendStatus(404);
   const key=audio?(row.managed&&row.audio):row.cover;
   if(!key)return res.sendStatus(404);
   res.set('Cache-Control','private, no-store');
   const url=await signObject(signingClient,new commands.GetObjectCommand({Bucket:bucket,Key:'spicify/'+(audio?'audio':'covers')+'/'+key}),{expiresIn:linkLifetime});
   operations?.mediaTicket(audio?'audio':'covers');
   if(!audio)return res.redirect(307,url);
   return res.json({url,expiresAt:Date.now()+linkLifetime*1000});
  }
  if(!row)return next();
  if(row.archived||publicMode&&row.published===false&&!authorized(req))return res.sendStatus(404);
  if(req.params.kind==='artwork'){
   if(row.cover)return sendObject(req,res,'covers',row.cover,row.coverMime,{publicAsset:row.published!==false,size:row.coverSize});
   if(row.cover===null)return res.sendStatus(404);
  }
  if(!row.managed)return next();
  if(req.params.kind==='stream'){
   res.set('X-Spicify-Quality','original');
   return sendObject(req,res,'audio',row.audio,row.mime,{publicAsset:row.published!==false,size:row.size});
  }
  if(req.params.kind==='audio-info')return res.json({...row.technical,mime:row.mime,size:row.size,duration:row.duration,
    encoding:'original',qualities:row.technical?.lossless?['flac']:[]});
  const lyrics=row.lyrics||'';
  return res.json(/\[\d+:\d{2}/.test(lyrics)?{lrc:lyrics}:{lines:[],plainLyrics:lyrics});
 }
 function safe(handler){
  return (req,res,next)=>Promise.resolve(handler(req,res,next)).catch(error=>{
   if(res.headersSent){res.destroy();return;}
   if(error.library)return res.status(error.status).json({error:error.message});
   if(error.name==='InvalidRange')return res.sendStatus(416);
   return res.status(503).json({error:'Stockage indisponible. Réessaie plus tard.'});
  });
 }
 function setup(app,express,socialAdmin={}){
  let activeImports=0,integrityBusy=false;
  const router=express.Router();
  router.use((req,res,next)=>{
   res.set('Cache-Control','no-store');
   const origin=requestOrigin(req);
   if(!origin)return res.status(publicMode&&!cloud?503:403).json({error:publicMode&&!cloud?'Administration en ligne indisponible tant que R2 et PostgreSQL ne sont pas configurés.':'Origine invalide.'});
   if(!['GET','HEAD'].includes(req.method)&&(req.get('x-spicify-library')!=='1'||req.get('origin')!==origin))
    return res.status(403).json({error:'Requête refusée.'});
   next();
  });
  const json=express.json({limit:'2mb'});
  router.get('/session',(req,res)=>res.json({authorized:authorized(req),cloud}));
  router.post('/login',loginLimiter,json,(req,res)=>{
   if(!publicMode)return res.json({authorized:true});
   const value=typeof req.body?.password==='string'&&req.body.password.length<1025?req.body.password:'';
   const digest=text=>crypto.createHash('sha256').update(text).digest('hex');
   if(!equal(digest(value),digest(password)))return res.status(401).json({error:'Mot de passe incorrect.'});
   const ttl=8*3600, expires=Date.now()+ttl*1000, nonce=crypto.randomBytes(24).toString('base64url');
   for(const [key,value] of sessions)if(value<=Date.now())sessions.delete(key);
   if(sessions.size>=32)sessions.delete(sessions.keys().next().value);
   sessions.set(nonce,expires);
   const token=expires+'.'+nonce;
   res.cookie('__Host-spicify-admin',token+'.'+signature(token),{secure:true,httpOnly:true,sameSite:'strict',path:'/',maxAge:ttl*1000});
   res.json({authorized:true});
  });
  router.use((req,res,next)=>authorized(req)?next():res.status(401).json({error:'Connexion administrateur requise.'}));
  const moderate=action=>async(req,res)=>{
   if(!socialAdmin[action])return res.sendStatus(404);
   try{res.json(await socialAdmin[action](req.body));}
   catch(error){
    if(error.connect)return res.status(error.status).json({error:error.message});
    res.status(503).json({error:'Modération indisponible.'});
   }
  };
  router.get('/social-reports',moderate('list'));
  router.post('/social-reports',json,moderate('review'));
  router.post('/social-restriction',json,moderate('restrict'));
  router.get('/social-operations',moderate('operations'));
  router.post('/social-operations',json,moderate('cancel'));
  router.post('/logout',(req,res)=>{
   if(publicMode)sessions.delete(adminToken(req).split('.')[1]);
   res.clearCookie('__Host-spicify-admin',{secure:true,httpOnly:true,sameSite:'strict',path:'/'});res.json({ok:true});
  });
  router.get('/diagnostics',safe(async(req,res)=>{
   const [snapshot,accounts]=await Promise.all([catalogueSnapshot().catch(()=>null),socialAdmin.cloudStats?.().catch(()=>null)]);
   res.json({...operations?.snapshot(),catalogueTracks:snapshot?.rows.length??null,activeImports,integrityBusy,
    libraryStorage:cloud?'r2':'local',accounts:accounts?.accounts??null,sessions:accounts?.sessions??null});
  }));
  router.get('/integrity',safe(async(req,res)=>{
   if(!cloud)throw fail(409,'L’inspection R2 est disponible pour le catalogue cloud.');
   const offset=Number(req.query.offset??0);
   if(!Number.isSafeInteger(offset)||offset<0)throw fail(400,'Position de vérification invalide.');
   if(integrityBusy)throw fail(409,'Une vérification est déjà en cours.');
   integrityBusy=true;
   try{
    const managed=(await records()).filter(row=>row.managed&&!row.deleting).sort((a,b)=>a.id.localeCompare(b.id));
    const page=managed.slice(offset,offset+20),issues=[];
    async function check(row,kind,key,size){
     if(!/^[a-z0-9._-]{1,250}$/i.test(key||'')){
      issues.push({id:row.id,kind,reason:'invalid-reference'});return;
     }
     try{
      const {ContentLength}=await cloudObject('r2-head',new commands.HeadObjectCommand({Bucket:bucket,Key:'spicify/'+kind+'/'+key}),
       {abortSignal:AbortSignal.timeout(3000)});
      if(Number.isFinite(size)&&Number.isFinite(ContentLength)&&ContentLength!==size)issues.push({id:row.id,kind,reason:'size-mismatch'});
     }catch(error){
      const missing=['ENOENT','NotFound','NoSuchKey'].includes(error.code||error.name)||error.$metadata?.httpStatusCode===404;
      issues.push({id:row.id,kind,reason:missing?'missing':'unavailable'});
     }
    }
    for(let i=0;i<page.length;i+=3)await Promise.all(page.slice(i,i+3).map(async row=>{
     await check(row,'audio',row.audio,row.size);
     if(row.cover)await check(row,'covers',row.cover,row.coverSize);
    }));
    res.json({checked:page.length,total:managed.length,offset,next:offset+page.length<managed.length?offset+page.length:null,issues});
   }finally{integrityBusy=false;}
  }));
  router.get('/orphans',safe(async(req,res)=>{
   if(!cloud)throw fail(409,'L’inspection R2 est disponible pour le catalogue cloud.');
   const kind=req.query.kind, continuation=req.query.continuation;
   if(!['audio','covers'].includes(kind)||continuation!==undefined&&(typeof continuation!=='string'||continuation.length>2048))
    throw fail(400,'Paramètres de vérification invalides.');
   if(integrityBusy||activeImports)throw fail(409,'Attends la fin des importations ou de la vérification en cours.');
   integrityBusy=true;
   try{
    const prefix='spicify/'+kind+'/';
    const page=await cloudObject('r2-list',new commands.ListObjectsV2Command({Bucket:bucket,Prefix:prefix,
     MaxKeys:100,ContinuationToken:continuation}),{abortSignal:AbortSignal.timeout(6000)});
    const referenced=new Set((await records()).map(row=>row[kind==='audio'?'audio':'cover']).filter(Boolean).map(key=>prefix+key));
    const observed=page.Contents||[],threshold=Date.now()-60*60*1000;
    const suspects=observed.filter(item=>item.Key?.startsWith(prefix)&&Number.isFinite(item.LastModified?.getTime())&&
      item.LastModified.getTime()<=threshold&&!referenced.has(item.Key)).map(item=>({
     key:item.Key.slice(prefix.length),size:item.Size??null,modifiedAt:item.LastModified.toISOString()
    }));
    res.json({kind,checked:observed.length,next:page.NextContinuationToken||null,suspects});
   }finally{integrityBusy=false;}
  }));
  router.get('/tracks',safe(async(req,res)=>{
   const stored=await records();
   const managed=stored.filter(row=>row.managed);
   const formats=Object.create(null);
   for(const row of managed){
    const type=row.mime||'inconnu';
    formats[type]=(formats[type]||0)+(Number(row.size)||0);
   }
   const storage={audio:managed.length,covers:stored.filter(row=>row.cover).length,
    archivedBytes:usage(stored.filter(row=>row.archived)),formats};
   res.json({tracks:await buildCatalogue(true,stored),quota,used:usage(stored),cloud,storage});
  }));
  router.get('/tracks/:id',safe(async(req,res)=>{
   const row=await one(req.params.id);
   if(!row&&!db.prepare('SELECT 1 FROM tracks WHERE id=?').get(req.params.id))throw fail(404,'Titre introuvable.');
   res.json({lyrics:row?.lyrics||''});
  }));
  router.patch('/bulk',json,safe(async(req,res)=>{
   if(!cloud)throw fail(403,'Les actions groupées sont réservées au catalogue cloud.');
   const {ids,action,fields}=req.body||{};
   if(!Array.isArray(ids)||ids.length===0||ids.length>100||ids.some(id=>typeof id!=='string'||id.length>120))
    throw fail(400,'Sélectionne de 1 à 100 titres.');
   if(!['archive','restore','publish','unpublish','metadata'].includes(action))throw fail(400,'Action inconnue.');
   const edits=action==='metadata'?Object.fromEntries(Object.entries(fields||{}).filter(([name])=>['artist','album','genre','year','albumArtist'].includes(name))):null;
   if(action==='metadata'&&!Object.keys(edits).length)throw fail(400,'Aucune métadonnée à modifier.');
   const updated=await transaction(async client=>{
    let count=0;
    for(const id of new Set(ids)){
     const existing=await one(id,client);
     const base=existing?.managed?null:db.prepare('SELECT * FROM tracks WHERE id=?').get(id);
     if(!existing&&!base)throw fail(404,'Un des titres a disparu du catalogue.');
     const row=existing||{id};
     if(row.deleting)throw fail(409,'Un titre sélectionné est en cours de suppression.');
     if(action==='metadata')row.fields=validateEdits({...packed(row,base),...edits});
     if(action==='archive'||action==='restore'){
      row.archived=action==='archive';
      row.archivedAt=row.archived?(row.archivedAt||new Date().toISOString()):null;
     }
     if(action==='publish'||action==='unpublish'){
      if(row.archived)throw fail(409,'Restaure d’abord les titres archivés.');
      row.published=action==='publish';
     }
     await write(row,client);count++;
    }
    return count;
   });
   res.json({updated});
  }));
  router.post('/upload',safe(async(req,res)=>{
   if(activeImports>=6)throw fail(429,'Les imports sont momentanément occupés.');
   activeImports++;
   try{res.status(201).json(await upload(req));}finally{activeImports--;}
  }));
  router.patch('/tracks/:id',json,safe(async(req,res)=>{
   const id=req.params.id, input=req.body||{};
   await transaction(async client=>{
    const existing=await one(id,client);
    if(!existing&&!db.prepare('SELECT 1 FROM tracks WHERE id=?').get(id))throw fail(404,'Titre introuvable.');
    const row=existing||{id};
    if(row.deleting)throw fail(409,'La suppression de ce titre doit être terminée.');
    if(input.fields)row.fields=validateEdits(input.fields);
    if(typeof input.published==='boolean')row.published=input.published;
    if(typeof input.archived==='boolean'){
     row.archived=input.archived;
     row.archivedAt=row.archived?(row.archivedAt||new Date().toISOString()):null;
    }
    if(typeof input.lyrics==='string')row.lyrics=cleanLyrics(input.lyrics);
    const oldCover=row.cover;
    let newCover;
    if(typeof input.cover==='string'){
     const match=input.cover.match(/^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/);
     const image=match&&photo(Buffer.from(match[1],'base64'));
     if(!image)throw fail(422,'Choisis une image JPEG ou PNG de moins de 1 Mio.');
     if(usage(await records(client))-(row.coverSize||0)+image.data.length>quota)throw fail(413,'Quota Spicify atteint.');
     newCover=id+'-'+crypto.randomUUID()+image.ext;
     await storeObject('covers',newCover,image.data,image.data.length,image.mime);
     row.cover=newCover;row.coverSize=image.data.length;row.coverMime=image.mime;
    }else if(input.cover===null){row.cover=null;row.coverSize=0;delete row.coverMime;}
    try{await write(row,client);}
    catch(error){if(newCover)await removeObject('covers',newCover).catch(()=>{});throw error;}
    // Old objects are retained if commit status cannot be established.
    return {oldCover,row};
   }).then(({oldCover,row})=>{if(oldCover&&oldCover!==row.cover)return removeObject('covers',oldCover).catch(()=>{});});
   res.json({ok:true});
  }));
  router.delete('/tracks/:id',safe(async(req,res)=>{
   if(!cloud)throw fail(403,'La suppression définitive est réservée aux imports cloud.');
   const id=req.params.id;
   await transaction(async client=>{
    const row=await one(id,client);
    if(!row?.managed)throw fail(404,'Import introuvable.');
    if(!row.archived)throw fail(409,'Retire d’abord ce titre du catalogue.');
    if(!row.deleting){row.deleting=true;await write(row,client);}
   });
   await transaction(async client=>{
    const row=await one(id,client);
    if(!row?.deleting)return;
    const others=(await records(client)).filter(item=>item.id!==id);
    if(!others.some(item=>item.managed&&item.audio===row.audio))await removeObject('audio',row.audio);
    if(row.cover&&!others.some(item=>item.cover===row.cover))await removeObject('covers',row.cover);
    await client.query('DELETE FROM spicify_managed_library WHERE id=$1',[id]);
   });
   res.json({ok:true});
  }));
  router.get('/metadata',safe(async(req,res)=>{
   const rows=await records();
   res.json(rows.map(({id,fields,published,archived,managed,title,artist,album,genre,year})=>({id,fields:fields||(managed?{title,artist,album,genre,year}:undefined),published,archived})));
  }));
  async function restorePlan(input,client){
   if(!Array.isArray(input)||input.length>4000)throw fail(400,'Sauvegarde de métadonnées invalide.');
   const saved=new Map((await records(client)).map(row=>[row.id,row]));
   const base=new Set(db.prepare('SELECT id FROM tracks').all().map(row=>row.id));
   const seen=new Set(),additions=[];
   const summary={willRestore:0,existing:0,missing:0,invalid:0};
   for(const entry of input){
    if(typeof entry?.id!=='string'||entry.id.length>120||!entry.fields||typeof entry.fields!=='object'||
     Array.isArray(entry.fields)||seen.has(entry.id)){summary.invalid++;continue;}
    seen.add(entry.id);
    const current=saved.get(entry.id);
    if(!current&&!base.has(entry.id)){summary.missing++;continue;}
    if(current?.fields||current?.deleting){summary.existing++;continue;}
    try{additions.push({...current,id:entry.id,fields:validateEdits(entry.fields)});summary.willRestore++;}
    catch(error){if(!error.library)throw error;summary.invalid++;}
   }
   return {summary,additions};
  }
  router.post('/metadata/preview',json,safe(async(req,res)=>{
   const {summary}=await restorePlan(req.body);
   res.json(summary);
  }));
  router.post('/metadata',json,safe(async(req,res)=>{
   const restored=await transaction(async client=>{
    const {additions}=await restorePlan(req.body,client);
    for(const row of additions)await write(row,client);
    return additions.length;
   });
   operations?.observation('metadata-restore',true);
   res.json({restored});
  }));
  app.use('/api/admin/library',router);
 }
 async function publishedAudioSize(id){
  const record=await one(id);
  if(record?.archived||record?.deleting||record?.published===false)return null;
  if(record?.managed)return record.size??null;
  return db.prepare('SELECT size FROM tracks WHERE id=?').get(id)?.size??null;
 }
 return {setup,list,catalogueSnapshot,invalidateCatalogue,publishedAudioSize,publicAvailable:cloud,
  directMediaOrigin:directMedia?'https://'+account+'.r2.cloudflarestorage.com':null,media:safe(media)};
}
module.exports=libraryManager;
