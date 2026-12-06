const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'), scratch=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'spicify-range-test-'));
const hook=path.join(root,'tests','cloud.fixture.cjs');
const password='local-fixture-password-not-production';
const flags=flag=>path.join(scratch,flag);
let proc;
function wave(title,cover=true){
 const frame=(tag,data)=>{
  const head=Buffer.alloc(10);head.write(tag);head.writeUInt32BE(data.length,4);return Buffer.concat([head,data]);
 };
 const frames=['TIT2','TPE1','TALB'].map((tag,index)=>frame(tag,Buffer.from('\0'+[title,'Artiste test','Album test'][index])));
 if(cover){
  const image=fs.readFileSync(path.join(root,'dist','spicify-black-180.png'));
  frames.push(frame('APIC',Buffer.concat([Buffer.from('\0image/png\0\x03\0','binary'),image])));
 }
 const payload=Buffer.concat(frames), tag=Buffer.alloc(10);tag.write('ID3');tag[3]=3;
 for(let i=0;i<4;i++)tag[9-i]=(payload.length>>(i*7))&127;
 const chunk=Buffer.alloc(8);chunk.write('id3 ');chunk.writeUInt32LE(tag.length+payload.length,4);
 const wav=Buffer.alloc(16044);wav.write('RIFF');wav.write('WAVEfmt ',8);
 wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
 wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);
 wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
 const bytes=Buffer.concat([wav,chunk,tag,payload,Buffer.alloc(payload.length%2)]);
 bytes.writeUInt32LE(bytes.length-8,4);
 return bytes;
}
async function start(n){
 const env={...process.env,PORT:'0',SPICIFY_PUBLIC:'1',SPICIFY_DESKTOP:'0',SPICIFY_PUBLIC_HOST:'127.0.0.1',
 SPICIFY_PUBLIC_DATA:path.join(scratch,'temp'+n),SPICIFY_PUBLIC_MUSIC:path.join(scratch,'seed'),AUTO_SCAN:'false',MOCK_CLOUD:scratch,
 SPICIFY_R2_DIRECT_MEDIA:'1',SPICIFY_PUBLIC_ORIGIN:'https://demo.example',SPICIFY_ADMIN_PASSWORD:password,
 SPICIFY_ADMIN_SECRET:'fixture-secret-with-more-than-thirty-two-characters',SPICIFY_R2_BUCKET:'fixture',SPICIFY_R2_ACCOUNT_ID:'a'.repeat(32),
 SPICIFY_R2_ACCESS_KEY_ID:'fixture',SPICIFY_R2_SECRET_ACCESS_KEY:'fixture',SPICIFY_DATABASE_URL:'postgres://fixture'};
 proc=spawn(process.execPath,['--require',hook,'src/server.js'],{cwd:path.join(root,'server'),env,stdio:['ignore','pipe','pipe']});
 let output='';
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error(output)),12000);
  proc.stderr.on('data',b=>output+=b);
  proc.stdout.on('data',b=>{output+=b;const match=output.match(/http:\/\/127\.0\.0\.1:(\d+)/);if(match&&output.includes('Bibliothèque analysée')){clearTimeout(timer);resolve(Number(match[1]));}});
  proc.once('exit',()=>{clearTimeout(timer);reject(Error(output));});
 });
}
function request(port,url,method='GET',data,headers={}){
 const body=Buffer.isBuffer(data)?data:data?Buffer.from(JSON.stringify(data)):null;
 return new Promise((resolve,reject)=>{
  const req=http.request({hostname:'127.0.0.1',port,path:url,method,headers:{Host:'demo.example','X-Forwarded-Proto':'https',Origin:'https://demo.example','x-spicify-library':'1',
    ...(body?{'Content-Type':Buffer.isBuffer(data)?'application/octet-stream':'application/json','Content-Length':body.length}:{}),...headers}},res=>{
    const chunks=[];res.on('data',b=>chunks.push(b));res.on('end',()=>{const bytes=Buffer.concat(chunks);let json;try{json=JSON.parse(bytes);}catch{}resolve({status:res.statusCode,headers:res.headers,json,bytes});});
  });
  req.on('error',reject);req.end(body);
 });
}
(async()=>{
 let port=await start(1);
 const login=await request(port,'/api/admin/library/login','POST',{password});
 const cookie=login.headers['set-cookie']?.[0];
 assert.ok(cookie?.includes('HttpOnly')&&cookie.includes('Secure'));
 const auth={Cookie:cookie.split(';')[0]};
 const admin='/api/admin/library';
 const upload=(title,headers={})=>request(port,admin+'/upload','POST',wave(title),{...auth,'x-spicify-filename':'Test.wav',...headers});
 const count=()=>['audio','covers'].map(kind=>{
  const dir=path.join(scratch,'spicify',kind);
  return fs.existsSync(dir)?fs.readdirSync(dir).length:0;
 });
 assert.equal((await request(port,admin+'/tracks')).status,401);
 assert.deepEqual((await request(port,admin+'/session')).json,{authorized:false,cloud:true});
 assert.deepEqual((await request(port,admin+'/session','GET',null,auth)).json,{authorized:true,cloud:true});
 assert.equal((await request(port,admin+'/upload','POST',wave('Visiteur'),{'x-spicify-filename':'Test.wav'})).status,401);
 assert.equal((await upload('CSRF',{Origin:'https://other.example'})).status,403);
 assert.equal((await request(port,admin+'/upload','POST',Buffer.from('bad'),{...auth,'x-spicify-filename':'test.wav'})).status,422);
 const imports=await Promise.all([upload('Premier'),upload('Second'),upload('Premier')]);
 assert.deepEqual(imports.map(item=>item.status).sort(),[201,201,409]);
 const a=imports.find(item=>item.json?.title==='Premier').json;
 const b=imports.find(item=>item.json?.title==='Second').json;
 assert.ok(a.published&&b.published&&a.artwork&&b.artwork,JSON.stringify(imports.map(item=>item.json)));
 assert.deepEqual(count(),[2,2]);
 assert.equal((await request(port,a.url,'GET',null,{Range:'bytes=0-31'})).status,206);
 assert.equal((await request(port,a.artwork)).headers['content-type'],'image/png');
 const download=await request(port,a.url);
 assert.equal(download.status,200);
 assert.ok(download.headers.etag);
 assert.equal(download.headers['cache-control'],'private, no-cache');
 assert.equal((await request(port,a.url,'GET',null,{'If-None-Match':download.headers.etag})).status,304);
 const matching=await request(port,a.url,'GET',null,{Range:'bytes=0-31','If-Range':download.headers.etag});
 assert.equal(matching.status,206);assert.equal(matching.bytes.length,32);
 assert.equal((await request(port,a.url,'GET',null,{Range:'bytes=0-31','If-Range':'"obsolete"'})).status,200);
 const invalid=await request(port,a.url,'GET',null,{Range:'bytes=0-1,4-6'});
 assert.equal(invalid.status,416);assert.equal(invalid.headers['content-range'],'bytes */'+download.bytes.length);

 const linkPath=a.url.replace('/stream','/audio-link');
 const beforeLink=(await request(port,admin+'/diagnostics','GET',null,auth)).json.network;
 const ticket=await request(port,linkPath);
 assert.equal(ticket.status,200);
 assert.equal(ticket.headers['cache-control'],'private, no-store');
 for(const directive of ['img-src','media-src','connect-src']){
  const csp=ticket.headers['content-security-policy'].split(';').find(part=>part.trim().startsWith(directive+' '));
  assert.ok(csp?.includes('https://'+'a'.repeat(32)+'.r2.cloudflarestorage.com'));
 }
 const direct=new URL(ticket.json.url);
 assert.equal(direct.hostname,'a'.repeat(32)+'.r2.cloudflarestorage.com');
 assert.equal(direct.searchParams.get('X-Amz-Expires'),'900');
 assert.ok(ticket.json.expiresAt>Date.now()+890000);
 assert.equal((await request(port,linkPath,'HEAD')).status,404);
 const artTicket=await request(port,a.artwork.replace('/artwork','/artwork-link'));
 assert.equal(artTicket.status,307);
 assert.equal(artTicket.headers['cache-control'],'private, no-store');
 assert.equal(new URL(artTicket.headers.location).hostname,direct.hostname);
 const afterLink=(await request(port,admin+'/diagnostics','GET',null,auth)).json.network;
 assert.deepEqual(afterLink.r2ViaRender,beforeLink.r2ViaRender);
 assert.deepEqual(afterLink.r2Links,{audio:1,covers:1});
 const publicList=await request(port,'/api/tracks');
 const compressed=await request(port,'/api/tracks','GET',null,{'Accept-Encoding':'gzip'});
 assert.equal(compressed.headers['content-encoding'],'gzip');
 assert.match(compressed.headers.vary,/Accept-Encoding/i);
 assert.deepEqual(require('node:zlib').gunzipSync(compressed.bytes),publicList.bytes);
 const unchanged=await request(port,'/api/tracks','GET',null,{'Accept-Encoding':'gzip','If-None-Match':publicList.headers.etag});
 assert.equal(unchanged.status,304);
 assert.equal(unchanged.bytes.length,0);
 assert.ok(publicList.json.find(track=>track.id===a.id).directAudio);
 console.log('Mesure locale : audio relayé '+download.bytes.length+' octets, lien '+ticket.bytes.length+
  ' octets, catalogue '+publicList.bytes.length+' octets → '+compressed.bytes.length+' octets gzip, 304 sans corps.');
 assert.ok(publicList.json.some(track=>track.id===a.id&&track.album==='Album test'&&track.artist==='Artiste test'));
 assert.equal((await request(port,'/api/tracks','GET',null,{'If-None-Match':publicList.headers.etag})).status,304);
 assert.equal((await request(port,admin+'/diagnostics')).status,401);
 assert.equal((await request(port,admin+'/integrity')).status,401);
 const diagnostic=await request(port,admin+'/diagnostics','GET',null,auth);
 assert.equal(diagnostic.status,200);
 assert.equal(diagnostic.headers['cache-control'],'no-store');
 assert.match(diagnostic.headers['x-request-id'],/^[0-9a-f-]{36}$/);
 assert.equal(diagnostic.json.catalogueTracks,2);
 assert.ok(diagnostic.json.backends['r2-get'].ok>0);
 assert.ok(!JSON.stringify(diagnostic.json).includes(password));
 const integrity=await request(port,admin+'/integrity','GET',null,auth);
 assert.deepEqual(integrity.json,{checked:2,total:2,offset:0,next:null,issues:[]});
 const samplePath=path.join(scratch,'spicify','audio',a.id+'.wav');
 const sampleBytes=fs.readFileSync(samplePath);
 fs.writeFileSync(samplePath,sampleBytes.subarray(0,40));
 const mismatch=await request(port,admin+'/integrity','GET',null,auth);
 assert.deepEqual(mismatch.json.issues,[{id:a.id,kind:'audio',reason:'size-mismatch'}]);
 fs.writeFileSync(samplePath,sampleBytes);
 const orphanPath=path.join(scratch,'spicify','audio','fixture-orphan.wav');
 fs.writeFileSync(orphanPath,Buffer.alloc(10));
 fs.utimesSync(orphanPath,0,0);
 const orphans=await request(port,admin+'/orphans?kind=audio','GET',null,auth);
 assert.deepEqual(orphans.json.suspects,[{key:'fixture-orphan.wav',size:10,modifiedAt:'1970-01-01T00:00:00.000Z'}]);
 assert.ok(fs.existsSync(orphanPath));
 fs.unlinkSync(orphanPath);
 const metadataDraft=[{id:a.id,fields:{title:'Prévisualisation',artist:'Artiste test',album:'Album test'}},{id:'missing-asset',fields:{title:'Absent'}}];
 const metadataPreview=await request(port,admin+'/metadata/preview','POST',metadataDraft,auth);
 assert.deepEqual(metadataPreview.json,{willRestore:1,existing:0,missing:1,invalid:0});
 assert.equal((await request(port,'/api/tracks')).json.find(track=>track.id===a.id).title,'Premier');
 const restoreDraft=[{id:b.id,fields:{title:'Second',artist:'Artiste test',album:'Album test',genre:'Genre existant'}}];
 assert.deepEqual((await request(port,admin+'/metadata','POST',restoreDraft,auth)).json,{restored:1});
 const blockedOverwrite=[{id:b.id,fields:{title:'Écrasement'}}];
 assert.deepEqual((await request(port,admin+'/metadata','POST',blockedOverwrite,auth)).json,{restored:0});
 assert.equal((await request(port,'/api/tracks')).json.find(track=>track.id===b.id).title,'Second');
 assert.equal((await request(port,admin+'/bulk','PATCH',{ids:[a.id],action:'archive'})).status,401);
 const inserted=await request(port,admin+'/tracks','GET',null,auth);
 assert.deepEqual(inserted.json.storage.audio,2);
 assert.deepEqual(inserted.json.storage.covers,2);
 const group=await request(port,admin+'/bulk','PATCH',{ids:[a.id,b.id],action:'metadata',fields:{genre:'Genre de test'}},auth);
 assert.equal(group.status,200);assert.equal(group.json.updated,2);
 assert.ok((await request(port,'/api/tracks')).json.every(track=>track.genre==='Genre de test'));
 const edited=await request(port,admin+'/tracks/'+a.id,'PATCH',{fields:{...a,artist:'Artiste test',guestArtists:'Invité A; Invité B',trackNumber:7,discNumber:2},lyrics:'[00:01.00]Test'},auth);
 assert.equal(edited.status,200);
 const editedTrack=(await request(port,'/api/tracks')).json.find(track=>track.id===a.id);
 assert.deepEqual(editedTrack.artists,['Artiste test','Invité A','Invité B']);
 assert.equal(editedTrack.trackNumber,7);
 assert.equal(editedTrack.discNumber,2);
 assert.equal((await request(port,'/api/tracks/'+a.id+'/lyrics')).json.lrc,'[00:01.00]Test');
 const pauseCatalogue=await request(port,admin+'/bulk','PATCH',{ids:[a.id,b.id],action:'archive'},auth);
 assert.equal(pauseCatalogue.status,200);
 assert.equal((await request(port,'/api/tracks')).json.length,0);
 const archive=(await request(port,admin+'/tracks','GET',null,auth)).json;
 assert.ok(archive.tracks.every(track=>track.archived&&track.archivedAt));
 assert.ok(archive.storage.archivedBytes>0);
 assert.equal((await request(port,admin+'/bulk','PATCH',{ids:[a.id,b.id],action:'restore'},auth)).status,200);
 assert.equal((await request(port,'/api/tracks')).json.length,2);
 for(const failure of ['fail-cover','fail-db','fail-commit']){
  fs.writeFileSync(flags(failure),'1');
  assert.equal((await upload(failure)).status,503);
  fs.unlinkSync(flags(failure));
  assert.deepEqual(count(),[2,2]);
  assert.equal((await request(port,'/api/tracks')).json.length,2);
 }
 const draft=await upload('Privé',{'x-spicify-auto-publish':'0'});
 assert.equal(draft.status,201);assert.equal(draft.json.published,false);
 assert.equal((await request(port,draft.json.url.replace('/stream','/audio-link'),'GET',null,auth)).status,404);
 assert.equal((await request(port,draft.json.url)).status,404);
 assert.equal((await request(port,admin+'/tracks/'+a.id,'PATCH',{published:false},auth)).status,200);
 assert.equal((await request(port,linkPath)).status,404);
 assert.equal((await request(port,a.url,'GET',null,{'If-None-Match':download.headers.etag})).status,404);
 const preview=await request(port,a.url,'GET',null,auth);
 assert.equal(preview.headers['cache-control'],'private, no-store');
 assert.equal((await request(port,admin+'/tracks/'+a.id,'DELETE',null,auth)).status,409);
 assert.equal((await request(port,admin+'/tracks/'+a.id,'PATCH',{archived:true},auth)).status,200);
 assert.equal((await request(port,admin+'/tracks/'+a.id,'DELETE',null,auth)).status,200);
 assert.deepEqual(count(),[2,2]);
 proc.kill();await new Promise(resolve=>proc.once('exit',resolve));port=await start(2);
 const after=await request(port,'/api/tracks');
 assert.deepEqual(after.json.map(item=>item.id),[b.id]);
 console.log('Publication, fichiers et pochette, concurrence, ETag, autorisation, erreurs R2/SQL/COMMIT, dépublication, suppression et redémarrage vérifiés.');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>proc?.kill());


