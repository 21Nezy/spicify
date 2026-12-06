require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const Database = require('better-sqlite3');
const mm = require('music-metadata');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {gzip} = require('node:zlib');
const compress = require('node:util').promisify(gzip);
const {parse:parseYaml} = require('yaml');
const libraryManager=require('./library-manager');
const mountConnect=require('./connect');
const { execFile } = require('node:child_process');
let desktopRelease;
let desktopReleasePending;
async function desktopAvailable(){
 const now=Date.now();
 if(desktopRelease?.expires>now)return desktopRelease.available;
 if(!desktopReleasePending){
  const url='https://github.com/21Nezy/spotify-test/releases/latest/download/Spicify-Setup.exe';
  desktopReleasePending=fetch(url,{method:'HEAD',signal:AbortSignal.timeout(5000)})
   .then(response=>response.ok).catch(()=>false)
   .then(available=>{desktopRelease={available,expires:now+(available?300000:60000)};return available;})
   .finally(()=>{desktopReleasePending=null;});
 }
 return desktopReleasePending;
}
const {rateLimit} = require('express-rate-limit');
const {version}=require('../package.json');
const operations=require('./operations')(version);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const publicMode = process.env.SPICIFY_PUBLIC === '1' && process.env.SPICIFY_DESKTOP !== '1';
const HOST = publicMode ? (process.env.SPICIFY_PUBLIC_HOST || '0.0.0.0') : '127.0.0.1';
const DATA_DIR = path.resolve(publicMode ? (process.env.SPICIFY_PUBLIC_DATA || './public-data') : (process.env.DATA_DIR || './data'));
const MUSIC_DIR = path.resolve(publicMode ? (process.env.SPICIFY_PUBLIC_MUSIC || './public-music') : (process.env.MUSIC_DIR || '../music'));
const WEB_DIR = path.resolve(__dirname, '../../dist');
const AUDIO_EXT = new Set(['.mp3','.m4a','.mp4','.aac','.wav','.ogg','.oga','.opus','.flac','.aiff','.aif','.wma']);

for (const dir of [DATA_DIR, MUSIC_DIR, path.join(DATA_DIR, 'artwork')]) fs.mkdirSync(dir, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'library.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS tracks (
 id TEXT PRIMARY KEY, file_path TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
 artist TEXT NOT NULL, album TEXT NOT NULL DEFAULT '', duration REAL NOT NULL DEFAULT 0,
 mime TEXT NOT NULL DEFAULT 'audio/mpeg', mtime INTEGER NOT NULL, size INTEGER NOT NULL,
 artwork TEXT, added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS playlists (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS playlist_tracks (
 playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
 track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
 position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (playlist_id, track_id)
);
CREATE TABLE IF NOT EXISTS favorites (track_id TEXT PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS history (
 id INTEGER PRIMARY KEY AUTOINCREMENT, track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
 played_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);
db.exec(`
 CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE);
 INSERT OR IGNORE INTO profiles VALUES('principal','Principal');
 CREATE TABLE IF NOT EXISTS profile_favorites (
  profile_id TEXT NOT NULL REFERENCES profiles(id), track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  PRIMARY KEY(profile_id,track_id)
 );
`);
db.transaction(() => {
 for(const [name,type] of [['genre','TEXT'],['bpm','REAL'],['musical_key','TEXT'],['album_details','TEXT'],['tags_indexed','INTEGER NOT NULL DEFAULT 0']]){
  if(!db.pragma('table_info(tracks)').some(column=>column.name===name))db.exec('ALTER TABLE tracks ADD COLUMN '+name+' '+type);
 }
 if (!db.pragma('table_info(playlists)').some(column=>column.name==='cover')) db.exec('ALTER TABLE playlists ADD COLUMN cover TEXT');
 for (const table of ['profile_favorites','playlist_tracks']) {
  if (!db.pragma('table_info(' + table + ')').some(column=>column.name==='added_at')) {
   db.exec('ALTER TABLE ' + table + ' ADD COLUMN added_at TEXT');
  }
 }
 for (const table of ['playlists','history']) {
  if (!db.pragma('table_info(' + table + ')').some(column=>column.name==='profile_id')) {
   db.exec("ALTER TABLE " + table + " ADD COLUMN profile_id TEXT NOT NULL DEFAULT 'principal'");
  }
 }
 db.exec(`
  CREATE TABLE IF NOT EXISTS profile_migrations (name TEXT PRIMARY KEY);
  INSERT OR IGNORE INTO profile_favorites(profile_id,track_id)
    SELECT 'principal',track_id FROM favorites WHERE NOT EXISTS(SELECT 1 FROM profile_migrations WHERE name='favorites');
  INSERT OR IGNORE INTO profile_migrations VALUES('favorites');
  CREATE INDEX IF NOT EXISTS history_profile ON history(profile_id,id);
 `);
})();
const migrationMarker = path.join(DATA_DIR, 'original-library.json');
if (fs.existsSync(migrationMarker)) {
 const original = JSON.parse(fs.readFileSync(migrationMarker, 'utf8'));
 const tracks = db.prepare('SELECT id,file_path,artwork FROM tracks').all();
 const update = db.prepare('UPDATE tracks SET file_path=?, artwork=? WHERE id=?');
 const migrate = db.transaction(() => {
  for (const track of tracks) {
   const relative = path.relative(original.music, track.file_path);
   if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) continue;
   const file = path.join(MUSIC_DIR, relative);
   if (!fs.existsSync(file)) continue;
   const artwork = track.artwork ? path.join(DATA_DIR,'artwork',path.basename(track.artwork)) : null;
   update.run(file, artwork, track.id);
  }
 });
 migrate();
 fs.unlinkSync(migrationMarker);
}

function publicTrack(row) {
 const albumDetails = row.album_details ? JSON.parse(row.album_details) : {};
 return { id: row.id, title: row.title, artist: row.artist, album: row.album,
   year:albumDetails.year, discNumber:albumDetails.discNumber, trackNumber:albumDetails.trackNumber,
   albumArtist:albumDetails.albumArtist, guestArtists:albumDetails.guestArtists,
   duration: row.duration, genre:row.genre||'', bpm:row.bpm, musicalKey:row.musical_key, size: row.size, addedAt: row.added_at, filename: path.basename(row.file_path), local: false, url: `/api/tracks/${encodeURIComponent(row.id)}/stream`,
   artwork: row.artwork ? `/api/tracks/${encodeURIComponent(row.id)}/artwork` : null };
}
function trackId(filePath) { return crypto.createHash('sha256').update(filePath).digest('hex').slice(0, 24); }
function mimeFor(file) {
 return ({'.mp3':'audio/mpeg','.m4a':'audio/mp4','.mp4':'audio/mp4','.aac':'audio/aac','.wav':'audio/wav','.ogg':'audio/ogg','.oga':'audio/ogg','.opus':'audio/ogg','.flac':'audio/flac','.aiff':'audio/aiff','.aif':'audio/aiff','.wma':'audio/x-ms-wma'})[path.extname(file).toLowerCase()] || 'application/octet-stream';
}
let scanInProgress;
function scanLibrary() {
 if (!scanInProgress) scanInProgress = indexLibrary().finally(() => {
  scanInProgress = null;
  managedLibrary.invalidateCatalogue();
 });
 return scanInProgress;
}
async function indexLibrary() {
 const found = [];
 let complete = true;
 async function walk(dir) {
  let entries; try { entries = await fs.promises.readdir(dir, {withFileTypes:true}); } catch (e) { complete = false; console.error('Lecture du dossier impossible:', dir, e.message); return; }
  for (const entry of entries) {
   const full = path.join(dir, entry.name);
   if (entry.isSymbolicLink()) continue;
   if (entry.isDirectory() && !(dir===MUSIC_DIR && ['_spicify-quality','_spicify-managed'].includes(entry.name))) await walk(full);
   else if (entry.isFile() && AUDIO_EXT.has(path.extname(entry.name).toLowerCase())) found.push(full);
  }
 }
 await walk(MUSIC_DIR);
 const upsert = db.prepare(`INSERT INTO tracks(id,file_path,title,artist,album,duration,mime,mtime,size,artwork,genre,bpm,musical_key,album_details,tags_indexed)
 VALUES(@id,@file_path,@title,@artist,@album,@duration,@mime,@mtime,@size,@artwork,@genre,@bpm,@musicalKey,@albumDetails,2)
 ON CONFLICT(file_path) DO UPDATE SET title=excluded.title,artist=excluded.artist,album=excluded.album,duration=excluded.duration,mime=excluded.mime,mtime=excluded.mtime,size=excluded.size,artwork=COALESCE(excluded.artwork,tracks.artwork),genre=excluded.genre,bpm=excluded.bpm,musical_key=excluded.musical_key,album_details=excluded.album_details,tags_indexed=excluded.tags_indexed`);
 for (const file of found) {
  try {
   const stat = await fs.promises.stat(file); const id = trackId(file);
   const old = db.prepare('SELECT title,artist,album,duration,mtime,size,artwork,genre,bpm,musical_key,album_details,tags_indexed FROM tracks WHERE file_path=?').get(file);
   let title = path.basename(file, path.extname(file)), artist = 'Artiste inconnu', album = '', duration = 0, artwork = old?.artwork || null;
   let genre=old?.genre||'',bpm=old?.bpm||null,musicalKey=old?.musical_key||null,albumDetails=old?.album_details||null;
   const changed=!old||old.mtime!==Math.trunc(stat.mtimeMs)||old.size!==stat.size;
   if(!changed&&old.tags_indexed>=2)continue;
   if(!changed)({title,artist,album,duration}=old);
    try {
     const meta = await mm.parseFile(file, {duration:true, skipCovers:!changed});
     if(changed){
      title=meta.common.title||title;artist=meta.common.artist||meta.common.albumArtist||artist;
      album=meta.common.album||'';duration=meta.format.duration||0;
     }
     genre=meta.common.genres?.join(', ')||'';
     bpm=Number.isFinite(meta.common.bpm)&&meta.common.bpm>0?meta.common.bpm:null;
     musicalKey=typeof meta.common.key==='string'?meta.common.key.slice(0,40):null;
     const position=value=>Number.isSafeInteger(value)&&value>0&&value<=999?value:null;
     albumDetails=JSON.stringify({
      year:Number.isSafeInteger(meta.common.year)&&meta.common.year>=1900&&meta.common.year<=new Date().getFullYear()?meta.common.year:null,
      albumArtist:typeof meta.common.albumArtist==='string'?meta.common.albumArtist.trim().slice(0,160):'',
      discNumber:position(meta.common.disk?.no),trackNumber:position(meta.common.track?.no),
      guestArtists:(meta.common.artists||[]).filter(name=>typeof name==='string'&&name&&name!==artist).slice(0,12).map(name=>name.trim().slice(0,160))
     });
     const pic = meta.common.picture?.[0];
     if (pic?.data?.length && pic.data.length < 12 * 1024 * 1024) {
      const ext = (pic.format || 'image/jpeg').includes('png') ? '.png' : '.jpg';
      const target = path.join(DATA_DIR,'artwork',id+ext); await fs.promises.writeFile(target,pic.data); artwork = target;
     }
    } catch (e) { console.warn('Métadonnées ignorées pour', path.basename(file), e.message); }
   upsert.run({id,file_path:file,title,artist,album,duration,mime:mimeFor(file),mtime:Math.trunc(stat.mtimeMs),size:stat.size,artwork,genre,bpm,musicalKey,albumDetails});
  } catch (e) { console.warn('Fichier ignoré:', file, e.message); }
 }
 // Keep playlist and history references if a file is moved or temporarily missing.
 if (!complete) console.warn('Analyse partielle : les entrées déjà indexées sont conservées.');
 console.log(`Bibliothèque analysée : ${found.length} fichier(s) audio.`);
}

function sendPrivateFile(res, filename, directory, headers) {
 let file, root;
 try { file = fs.realpathSync(filename); root = fs.realpathSync(directory); }
 catch { return res.sendStatus(404); }
 const relative = path.relative(root, file);
 if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return res.sendStatus(403);
 return res.sendFile(file, {headers}, error => {
  if (error && !res.headersSent) res.sendStatus(error.statusCode || 404);
 });
}

app.disable('x-powered-by');
const publicReadLimit=rateLimit({windowMs:60_000,limit:360,standardHeaders:'draft-7',legacyHeaders:false,
 keyGenerator:()=> 'public-metadata',validate:{xForwardedForHeader:false}});
const publicTicketLimit=rateLimit({windowMs:60_000,limit:2400,standardHeaders:'draft-7',legacyHeaders:false,
 keyGenerator:()=> 'public-media-links',validate:{xForwardedForHeader:false}});
const managedLibrary=libraryManager({db,MUSIC_DIR,DATA_DIR,publicMode,AUDIO_EXT,mimeFor,publicTrack,describeAudio,sendPrivateFile,operations});
const directMediaOrigins=managedLibrary.directMediaOrigin?[managedLibrary.directMediaOrigin]:[];
app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests:null, defaultSrc:["'self'"], scriptSrc:["'self'"], styleSrc:["'self'","'unsafe-inline'"], imgSrc:["'self'","data:","blob:",...directMediaOrigins], mediaSrc:["'self'","blob:",...directMediaOrigins], connectSrc:publicMode?["'self'",...directMediaOrigins]:["'self'",'https://*.onrender.com'], objectSrc:["'none'"], baseUri:["'self'"], frameAncestors:["'none'"] } }, crossOriginResourcePolicy:{policy:'same-origin'} }));
app.use('/api',operations.middleware);
const socialAdmin={};
managedLibrary.setup(app,express,socialAdmin);
const connectReady=mountConnect(app,express,{db,publicMode,publicTracks:publicMode?()=>managedLibrary.list():null,
 publishedAudioSize:managedLibrary.publishedAudioSize,socialAdmin});
app.use('/api', (req,res,next) => {
 res.set('Cache-Control', 'no-store');
 if (publicMode) {
  const readable = ['/health','/tracks','/lyrics/search','/desktop-release'].includes(req.path) ||
   /^\/tracks\/[^/]+\/(stream|lyrics|artwork|audio-info|audio-link|artwork-link)$/.test(req.path);
  if (!readable || !['GET','HEAD'].includes(req.method)) return res.sendStatus(403);
  if(req.path.endsWith('/audio-link')||req.path.endsWith('/artwork-link'))return publicTicketLimit(req,res,next);
  return ['/tracks','/lyrics/search'].includes(req.path)?publicReadLimit(req,res,next):next();
 }
 const port = req.socket.localPort;
 const hosts = ['127.0.0.1:' + port, 'localhost:' + port];
 const origin = req.get('origin');
 if (!hosts.includes(req.get('host')) || (origin && !hosts.some(host=>origin==='http://' + host))) return res.sendStatus(403);
 if (!['GET','HEAD'].includes(req.method) && req.get('x-spicify-local') !== '1') return res.sendStatus(403);
 next();
});
app.all('/api/tracks/:id/:kind(stream|audio-info|lyrics|artwork|audio-link|artwork-link)',managedLibrary.media);
const parseDefault=express.json({limit:'64kb'}), parseRestore=express.json({limit:'4mb'});
app.use((req,res,next)=>(req.path==='/api/profile-backup'?parseRestore:parseDefault)(req,res,next));
app.get('/api/profiles',(req,res)=>res.json(db.prepare("SELECT id,name FROM profiles ORDER BY id='principal' DESC,name COLLATE NOCASE").all()));
app.post('/api/profiles',(req,res)=>{
 const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
 if (!name || name.length > 40) return res.status(400).json({error:'Choisis un nom de 1 à 40 caractères.'});
 const id=crypto.randomUUID();
 const result=db.prepare('INSERT OR IGNORE INTO profiles(id,name) VALUES(?,?)').run(id,name);
 if (!result.changes) return res.status(409).json({error:'Ce nom est déjà utilisé.'});
 res.status(201).json({id,name});
});
app.use('/api',(req,res,next)=>{
 if (publicMode) return next();
 const id=req.get('x-spicify-profile') || 'principal';
 if (!db.prepare('SELECT 1 FROM profiles WHERE id=?').get(id)) return res.status(404).json({error:'Profil introuvable.'});
 req.profileId=id;
 next();
});
app.get('/api/library/duplicates', async (req,res,next) => {
 try {
  const candidates = db.prepare('SELECT id,file_path FROM tracks WHERE size IN (SELECT size FROM tracks GROUP BY size HAVING count(*) > 1)').all();
  const groups = new Map();
  const root = await fs.promises.realpath(MUSIC_DIR);
  for (const track of candidates) {
   try {
    const filename = await fs.promises.realpath(track.file_path);
    const relative = path.relative(root,filename);
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) continue;
    const hash = crypto.createHash('sha256');
    for await (const chunk of fs.createReadStream(filename)) hash.update(chunk);
    const digest = hash.digest('hex');
    if (!groups.has(digest)) groups.set(digest,[]);
    groups.get(digest).push(track.id);
   } catch (error) {
    if (!['ENOENT','EACCES','EPERM'].includes(error.code)) throw error;
   }
  }
  res.json([...groups.values()].filter(group => group.length > 1));
 } catch (error) { next(error); }
});

app.get('/api/tracks',async(req,res,next)=>{
 try{
  const snapshot=await managedLibrary.catalogueSnapshot();
  if(publicMode)res.set('Cache-Control','private, no-cache');
  res.vary('Accept-Encoding').set('ETag',snapshot.etag).type('json');
  if(req.fresh)return res.status(304).end();
  if(Buffer.byteLength(snapshot.body)>=1024&&req.acceptsEncodings('gzip','identity')==='gzip'){
   snapshot.gzip??=compress(snapshot.body).catch(error=>{delete snapshot.gzip;throw error;});
   const body=await snapshot.gzip;
   return res.set('Content-Encoding','gzip').send(body);
  }
  res.send(snapshot.body);
 }catch(error){next(error);}
});
app.post('/api/library/scan',async(req,res,next)=>{try{await scanLibrary();res.json({ok:true,count:db.prepare('SELECT count(*) n FROM tracks').get().n});}catch(error){next(error);}});
app.patch('/api/tracks/:id', (req,res) => {
 const {title,artist,album} = req.body || {};
 if (![title,artist,album].every(value => typeof value === 'string' && value.length <= 200) || !title.trim()) return res.status(400).json({error:'Titre requis et 200 caractères maximum par champ.'});
 const result = db.prepare('UPDATE tracks SET title=?,artist=?,album=? WHERE id=?').run(title.trim(),artist.trim(),album.trim(),req.params.id);
 if (!result.changes) return res.sendStatus(404);
 managedLibrary.invalidateCatalogue();
 res.json({ok:true});
});
const qualityFolder = '_spicify-quality';
const audioQualities = {
 aac96: {bitrate:96000,ext:'m4a',mime:'audio/mp4',codec:/aac/i},
 aac128:{bitrate:128000,ext:'m4a',mime:'audio/mp4',codec:/aac/i},
 aac256:{bitrate:256000,ext:'m4a',mime:'audio/mp4',codec:/aac/i},
 mp3320:{bitrate:320000,ext:'mp3',mime:'audio/mpeg',codec:/layer\s*3|mp3/i},
};
const audioInfoCache = new Map();
async function describeAudio(file,mime) {
 const info=await fs.promises.stat(file);
 if(!info.isFile())throw Error('Audio file missing');
 const cached=audioInfoCache.get(file);
 if(cached?.mtime===info.mtimeMs&&cached?.size===info.size)return cached.data;
 const {format,common}=await mm.parseFile(file,{skipCovers:true});
 const data={mime,format:format.container,codec:format.codec,bitrate:format.bitrate,
  sampleRate:format.sampleRate,channels:format.numberOfChannels,bits:format.bitsPerSample,
  duration:format.duration,size:info.size,lossless:format.lossless,replayGain:common.replayGainTrackGain?.dB,bpm:common.bpm,musicalKey:common.key};
 if(audioInfoCache.size>=320)audioInfoCache.delete(audioInfoCache.keys().next().value);
 audioInfoCache.set(file,{mtime:info.mtimeMs,size:info.size,data});
 return data;
}
function within(root,file){
 const relative=path.relative(root,file);
 return Boolean(relative&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative));
}
async function inspectVariant(row,code){
 const profile=Object.hasOwn(audioQualities,code)?audioQualities[code]:null;
 if(!profile)return null;
 try{
  const library=await fs.promises.realpath(MUSIC_DIR);
  const original=await fs.promises.realpath(row.file_path);
  const reserved=path.join(library,qualityFolder);
  if(!within(library,original))return null;
  const variants=path.join(reserved,code);
  const relative=path.relative(library,original);
  const candidate=await fs.promises.realpath(path.join(variants,relative+'.'+profile.ext));
  if(!within(variants,candidate))return null;
  const data=await describeAudio(candidate,profile.mime);
  if(!profile.codec.test(data.codec||'')||Math.abs(data.bitrate-profile.bitrate)>profile.bitrate*.12||
     !Number.isFinite(data.bitrate)||!Number.isFinite(data.duration)||Math.abs(data.duration-row.duration)>1.5)return null;
  return {file:candidate,root:variants,data,mime:profile.mime,code};
 }catch{return null;}
}
app.get('/api/tracks/:id/stream',async(req,res)=>{
 const row=db.prepare('SELECT file_path,mime,duration FROM tracks WHERE id=?').get(req.params.id);
 if(!row)return res.sendStatus(404);
 const requested=typeof req.query.quality==='string'?req.query.quality:'original';
 const variant=await inspectVariant(row,requested);
 res.set('X-Spicify-Quality',variant?.code || 'original');
 res.type(variant?.mime || row.mime);
 return sendPrivateFile(res,variant?.file || row.file_path,variant?.root || MUSIC_DIR,{'Cache-Control':'private, no-store'});
});
app.get('/api/tracks/:id/audio-info',async(req,res)=>{
 const row=db.prepare('SELECT file_path,mime,duration FROM tracks WHERE id=?').get(req.params.id);
 if(!row)return res.sendStatus(404);
 try{
  const file=await fs.promises.realpath(row.file_path);
  if(!within(await fs.promises.realpath(MUSIC_DIR),file))return res.sendStatus(403);
  const original=await describeAudio(file,row.mime);
  const variants=(await Promise.all(Object.keys(audioQualities).map(code=>inspectVariant(row,code)))).filter(Boolean);
  const chosen=typeof req.query.quality==='string'?variants.find(item=>item.code===req.query.quality):null;
  res.json({...chosen?.data || original,encoding:chosen?.code || 'original',
   qualities:[...variants.map(item=>item.code),...(original.lossless===true?['flac']:[])]});
 }catch{res.status(404).json({error:'Métadonnées indisponibles.'});}
});
function wordSyncedLines(record) {
 if (record.hasWordSync !== true || typeof record.lyricsfile !== 'string' || record.lyricsfile.length > 300_000) return [];
 try {
  const data = parseYaml(record.lyricsfile,{maxAliasCount:0,logLevel:'silent'});
  if (!Array.isArray(data?.lines)) return [];
  const timestamp = n => Number.isFinite(n) && n >= 0 ? n / 1000 : undefined;
  return data.lines.slice(0,2000).filter(line=>typeof line?.text === 'string' && timestamp(line.start_ms) !== undefined).map(line=>({
   time:timestamp(line.start_ms), end:timestamp(line.end_ms), text:line.text.slice(0,1000),
   words:Array.isArray(line.words) ? line.words.slice(0,200).filter(word=>
    typeof word?.text === 'string' && timestamp(word.start_ms) !== undefined
   ).map(word=>({text:word.text.slice(0,250), time:timestamp(word.start_ms), end:timestamp(word.end_ms)})) : [],
  }));
 } catch { return []; }
}
app.get('/api/lyrics/search',async (req,res)=>{
 const {track_name:title,artist_name:artist} = req.query;
 if (![title,artist].every(value=>typeof value === 'string' && value.trim() && value.length <= 250)) {
  return res.status(400).json({error:'Titre et artiste requis.'});
 }
 const url = new URL('https://lrclib.net/api/search');
 url.search = new URLSearchParams({track_name:title,artist_name:artist});
 try {
  const response = await fetch(url,{
   signal:AbortSignal.timeout(7000),
   headers:{'User-Agent':'Spicify V5.35'},
   redirect:'error',
  });
  if (!response.ok) return res.sendStatus(response.status === 429 ? 429 : 502);
  const items = await response.json();
  if (!Array.isArray(items)) return res.sendStatus(502);
  res.set('Cache-Control','private, no-store');
  res.json(items.filter(item=>item && (typeof item.syncedLyrics === 'string' ||
   typeof item.plainLyrics === 'string' || item.hasWordSync === true || item.instrumental === true)).slice(0,20)
   .map(item=>{
    const {trackName,artistName,albumName,duration,syncedLyrics,plainLyrics,instrumental}=item;
    return {trackName,artistName,albumName,duration,syncedLyrics,plainLyrics,instrumental,lines:wordSyncedLines(item)};
   }));
 } catch {
  res.sendStatus(502);
 }
});
app.get('/api/tracks/:id/lyrics',async (req,res,next)=>{
 const row=db.prepare('SELECT file_path FROM tracks WHERE id=?').get(req.params.id);
 if (!row) return res.sendStatus(404);
 const insideLibrary = (root,file) => {
  const relative = path.relative(root,file);
  return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
 };
 try {
  const root = await fs.promises.realpath(MUSIC_DIR);
  const file = await fs.promises.realpath(row.file_path);
  if (!insideLibrary(root,file)) return res.sendStatus(403);
  const sidecar = row.file_path.slice(0,-path.extname(row.file_path).length) + '.lrc';
  try {
   const lyrics = await fs.promises.realpath(sidecar);
   if (!insideLibrary(root,lyrics)) return res.sendStatus(403);
   const info = await fs.promises.stat(lyrics);
   if (!info.isFile() || info.size > 256 * 1024) return res.status(422).json({error:'Fichier de paroles invalide ou trop volumineux.'});
   return res.json({lrc:await fs.promises.readFile(lyrics,'utf8')});
  } catch (error) {
   if (error.code !== 'ENOENT') throw error;
  }
  const {common} = await mm.parseFile(file,{skipCovers:true});
  for (const tag of common.lyrics || []) {
   if (tag.timeStampFormat === 2 && tag.syncText?.length) {
    return res.json({lines:tag.syncText.slice(0,2000).map(line=>({time:line.timestamp / 1000,text:line.text}))});
   }
   if (typeof tag.text === 'string' && /\[\d+:\d{2}/.test(tag.text)) return res.json({lrc:tag.text.slice(0,256 * 1024)});
  }
  res.sendStatus(404);
 } catch (error) {
  if (error.code === 'ENOENT') return res.sendStatus(404);
  next(error);
 }
});
app.get('/api/tracks/:id/artwork',(req,res)=>{
 const row=db.prepare('SELECT artwork FROM tracks WHERE id=?').get(req.params.id);
 if(!row?.artwork) return res.sendStatus(404);
 return sendPrivateFile(res,row.artwork,path.join(DATA_DIR,'artwork'),{'Cache-Control':publicMode?'private, no-cache':'private, max-age=300'});
});
function readFavorites(profile){
 return db.prepare('SELECT track_id FROM profile_favorites WHERE profile_id=?').all(profile).map(row=>row.track_id);
}
app.get('/api/favorites',(req,res)=>res.json(readFavorites(req.profileId)));
app.put('/api/favorites/:id',(req,res)=>{
 if(!db.prepare('SELECT 1 FROM tracks WHERE id=?').get(req.params.id)) return res.sendStatus(404);
 if(req.body?.liked===true) db.prepare('INSERT OR IGNORE INTO profile_favorites(profile_id,track_id,added_at) VALUES(?,?,?)').run(req.profileId,req.params.id,new Date().toISOString());
 else db.prepare('DELETE FROM profile_favorites WHERE profile_id=? AND track_id=?').run(req.profileId,req.params.id);
 res.json({ok:true});
});
function readPlaylists(profile){
 const lists=db.prepare('SELECT id,name,created_at,cover FROM playlists WHERE profile_id=? ORDER BY created_at').all(profile);
 const items=db.prepare('SELECT t.playlist_id,t.track_id,t.added_at FROM playlist_tracks t JOIN playlists p ON t.playlist_id=p.id WHERE p.profile_id=? ORDER BY t.position').all(profile);
 const byId=new Map(lists.map(list=>[list.id,{...list,ids:[],addedDates:{}}]));
 for(const item of items) {
  const list=byId.get(item.playlist_id);
  list.ids.push(item.track_id);
  if(item.added_at)list.addedDates[item.track_id]=item.added_at;
 }
 return [...byId.values()];
}
app.get('/api/playlists',(req,res)=>res.json(readPlaylists(req.profileId)));
app.post('/api/playlists',(req,res)=>{
 const name=String(req.body?.name||'').trim().slice(0,80); if(!name) return res.status(400).json({error:'Nom requis.'});
 const requested=req.body?.ids ?? [];
 if (!Array.isArray(requested) || requested.length > 500 || requested.some(id=>typeof id !== 'string')) return res.status(400).json({error:'Liste de morceaux invalide.'});
 const id=crypto.randomUUID();
 const exists=db.prepare('SELECT 1 FROM tracks WHERE id=?');
 const add=db.prepare('INSERT INTO playlist_tracks(playlist_id,track_id,position,added_at) VALUES(?,?,?,?)');
 const now=new Date().toISOString();
 const create=db.transaction(()=>{
  const ids=[...new Set(requested)].filter(trackId=>exists.get(trackId));
  if(requested.length && !ids.length) return null;
  db.prepare('INSERT INTO playlists(id,name,profile_id) VALUES(?,?,?)').run(id,name,req.profileId);
  ids.forEach((trackId,index)=>add.run(id,trackId,index,now));
  return ids;
 });
 const ids=create();
 if (!ids) return res.status(400).json({error:'Aucun morceau trouvé dans la bibliothèque.'});
 res.status(201).json({id,name,ids,addedDates:Object.fromEntries(ids.map(trackId=>[trackId,now]))});
});
app.put('/api/playlists/:id',(req,res)=>{
 const p=db.prepare('SELECT id FROM playlists WHERE id=? AND profile_id=?').get(req.params.id,req.profileId); if(!p) return res.sendStatus(404);
 const name=String(req.body?.name||'').trim().slice(0,80); if(!name) return res.status(400).json({error:'Nom requis.'});
 const ids=req.body?.ids;
 if(!Array.isArray(ids)||ids.length>500||ids.some(id=>typeof id!=='string'||id.length>120))return res.status(400).json({error:'Liste de morceaux invalide.'});
 const update=db.transaction(()=>{
  const previous=new Map(db.prepare('SELECT track_id,added_at FROM playlist_tracks WHERE playlist_id=?').all(p.id).map(row=>[row.track_id,row.added_at]));
  const now=new Date().toISOString();
  const addedDates=Object.create(null);
  db.prepare('UPDATE playlists SET name=? WHERE id=?').run(name,p.id);
  db.prepare('DELETE FROM playlist_tracks WHERE playlist_id=?').run(p.id);
  const insert=db.prepare('INSERT OR IGNORE INTO playlist_tracks(playlist_id,track_id,position,added_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM tracks WHERE id=?)');
  ids.forEach((id,index)=>{
   const date=previous.has(id)?previous.get(id):now;
   if(insert.run(p.id,id,index,date,id).changes && date)addedDates[id]=date;
  });
  return addedDates;
 });
 res.json({ok:true,addedDates:update()});
});
app.delete('/api/playlists/:id',(req,res)=>{db.prepare('DELETE FROM playlists WHERE id=? AND profile_id=?').run(req.params.id,req.profileId);res.json({ok:true});});
app.put('/api/playlists/:id/cover',(req,res)=>{
 const cover=req.body?.cover;
 if (cover !== null && (typeof cover !== 'string' || cover.length > 56000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(cover))) {
  return res.status(400).json({error:'Pochette JPEG invalide.'});
 }
 const result=db.prepare('UPDATE playlists SET cover=? WHERE id=? AND profile_id=?').run(cover,req.params.id,req.profileId);
 if (!result.changes) return res.sendStatus(404);
 res.json({ok:true});
});
function readHistory(profile){
 return db.prepare('SELECT track_id,played_at FROM history WHERE profile_id=? ORDER BY id DESC LIMIT 200').all(profile);
}
app.get('/api/history',(req,res)=>res.json(readHistory(req.profileId)));
app.get('/api/profile-state',(req,res)=>{
 const profile=req.profileId;
 const favoriteDates=Object.fromEntries(db.prepare('SELECT track_id,added_at FROM profile_favorites WHERE profile_id=? AND added_at IS NOT NULL').all(profile).map(row=>[row.track_id,row.added_at]));
 res.json({favorites:readFavorites(profile),favoriteDates,playlists:readPlaylists(profile),history:readHistory(profile)});
});
app.post('/api/history/:id',(req,res)=>{if(!db.prepare('SELECT 1 FROM tracks WHERE id=?').get(req.params.id))return res.sendStatus(404);db.prepare('INSERT INTO history(track_id,profile_id) VALUES(?,?)').run(req.params.id,req.profileId);db.prepare('DELETE FROM history WHERE profile_id=? AND id NOT IN (SELECT id FROM history WHERE profile_id=? ORDER BY id DESC LIMIT 200)').run(req.profileId,req.profileId);res.json({ok:true});});
app.delete('/api/history',(req,res)=>{db.prepare('DELETE FROM history WHERE profile_id=?').run(req.profileId);res.json({ok:true});});
app.get('/api/profile-backup',(req,res)=>{
 const profile=req.profileId;
 const playlists=readPlaylists(profile).map(({id,name,cover,ids})=>({id,name,cover,ids}));
 res.json({playlists,favorites:readFavorites(profile),history:readHistory(profile)});
});
app.post('/api/profile-backup',(req,res)=>{
 const {playlists,favorites,history}=req.body||{};
 if(![playlists,favorites,history].every(Array.isArray)||playlists.length>500||favorites.length>10000||history.length>200)
  return res.status(400).json({error:'Sauvegarde de profil invalide.'});
 const profile=req.profileId;
 const trackExists=db.prepare('SELECT 1 FROM tracks WHERE id=?');
 const exists=db.prepare('SELECT 1 FROM playlists WHERE id=?');
 const tx=db.transaction(()=>{
  for(const entry of playlists){
   if(typeof entry?.id!=='string'||entry.id.length>120||!Array.isArray(entry.ids)||typeof entry.name!=='string'||!entry.name.trim()||exists.get(entry.id))continue;
   const cover=typeof entry.cover==='string'&&entry.cover.length<=56000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(entry.cover)?entry.cover:null;
   db.prepare('INSERT INTO playlists(id,name,cover,profile_id) VALUES(?,?,?,?)').run(entry.id,entry.name.trim().slice(0,80),cover,profile);
   const insert=db.prepare('INSERT OR IGNORE INTO playlist_tracks(playlist_id,track_id,position) VALUES(?,?,?)');
   entry.ids.slice(0,500).forEach((id,index)=>{if(typeof id==='string'&&trackExists.get(id))insert.run(entry.id,id,index);});
  }
  const add=db.prepare('INSERT OR IGNORE INTO profile_favorites(profile_id,track_id) VALUES(?,?)');
  for(const id of favorites)if(typeof id==='string'&&trackExists.get(id))add.run(profile,id);
  const eventExists=db.prepare('SELECT 1 FROM history WHERE profile_id=? AND track_id=? AND played_at=?');
  const eventAdd=db.prepare('INSERT INTO history(profile_id,track_id,played_at) VALUES(?,?,?)');
  for(const event of [...history].reverse()){
   if(typeof event?.track_id==='string'&&typeof event.played_at==='string'&&event.played_at.length<=40&&Number.isFinite(Date.parse(event.played_at))&&trackExists.get(event.track_id)&&!eventExists.get(profile,event.track_id,event.played_at))
    eventAdd.run(profile,event.track_id,event.played_at);
  }
 });
 tx();res.json({ok:true});
});
app.get('/api/health',(req,res)=>res.json({ok:true,version,publicCatalogue:publicMode,libraryCloud:managedLibrary.publicAvailable,connectReady,scanning:Boolean(scanInProgress)}));
app.get('/api/desktop-release',async(req,res)=>{
 if(!publicMode)return res.sendStatus(404);
 res.set('Cache-Control','public, max-age=60').json({available:await desktopAvailable()});
});
app.post('/api/backup', async (req,res,next) => {
 try {
  const folder = path.join(DATA_DIR,'backups');
  fs.mkdirSync(folder,{recursive:true});
  const name = 'spicify-' + new Date().toISOString().replace(/[:.]/g,'-') + '.sqlite';
  await db.backup(path.join(folder,name));
  res.json({name});
 } catch (error) { next(error); }
});
app.use('/api', (req,res) => res.status(404).json({error:'Action inconnue.'}));
app.use((error,req,res,next) => {
 if (res.headersSent) return next(error);
 const status = error.status >= 400 && error.status < 500 ? error.status : 500;
 res.status(status).json({error:status === 500 ? 'Erreur du serveur local.' : 'Requête invalide.'});
});

app.use(express.static(WEB_DIR,{index:'index.html',dotfiles:'deny',etag:true,maxAge:'1h',setHeaders(res,file){
 const extension = path.extname(file);
 if (extension === '.html') res.setHeader('Cache-Control','no-store');
 else if (['.js','.css','.webmanifest'].includes(extension)) res.setHeader('Cache-Control','no-cache');
}}));
const server = app.listen(PORT,HOST,()=>{
 const address = `http://${HOST}:${server.address().port}`;
 console.log(`Spicify disponible sur ${address}`);
 if (process.platform === 'win32' && process.env.SPICIFY_OPEN_BROWSER === '1') {
  execFile('explorer.exe', [address], error => {
   if (error) console.log(`Ouvre ${address} dans ton navigateur.`);
  });
 }
 const scan = () => scanLibrary().catch(error => console.error('Analyse impossible :',error.message));
 scan();
 if (process.env.AUTO_SCAN !== 'false') setInterval(scan, 60_000).unref();
});
if (process.env.SPICIFY_DESKTOP === '1') {
 process.stdin.resume();
 process.stdin.once('end', () => server.close(() => process.exit(0)));
}
server.on('error', error => {
 if (error.code === 'EADDRINUSE') {
  console.error(`Le port ${PORT} est déjà utilisé. Si Spicify est déjà ouvert, utilise http://${HOST}:${PORT}.`);
  console.error('Sinon, ferme l’ancien serveur ou lance Aide\\DEMARRER-3001.bat pour utiliser le port 3001.');
 } else {
  console.error('Impossible de démarrer Spicify :', error.message);
 }
 db.close();
 process.exitCode = 1;
});
