// Run with Node 22 and Edge installed. Install the existing server dependencies first.
// Set SPICIFY_TEST_BROWSER to the path of a Chromium browser if needed.
const fs=require('fs'),path=require('path'),{spawn}=require('child_process');
const os=require('node:os');
const root=path.resolve(__dirname,'..'), scratch=fs.mkdtempSync(path.join(os.tmpdir(),'spicify-audio-test-'));
const music=path.join(scratch,'music');fs.mkdirSync(music);
const wav=Buffer.alloc(160044);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
for(let index=0;index<9;index++)fs.writeFileSync(path.join(music,'Piste-'+index+'.wav'),wav);
const server=spawn(process.execPath,['src/server.js'],{cwd:path.join(root,'server'),env:{...process.env,PORT:'0',DATA_DIR:path.join(scratch,'data'),MUSIC_DIR:music,AUTO_SCAN:'false',SPICIFY_DESKTOP:'1',SPICIFY_OPEN_BROWSER:'0'},stdio:['pipe','pipe','pipe']});
let edge;let ws;let log='';const pause=ms=>new Promise(r=>setTimeout(r,ms));
server.stderr.on('data',b=>log+=b);server.stdout.on('data',b=>log+=b);
(async()=>{for(let i=0;i<80&&!log.includes('Bibliothèque analysée');i++)await pause(100);const url=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];if(!url)throw Error(log);
 const edgeDir=path.join(scratch,'edge'),portFile=path.join(edgeDir,'DevToolsActivePort');
 edge=spawn(process.env.SPICIFY_TEST_BROWSER||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--disable-gpu','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling','--autoplay-policy=no-user-gesture-required','--no-first-run','--remote-debugging-port=0','--user-data-dir='+edgeDir,'about:blank'],{stdio:'ignore',windowsHide:true});
 let port;
 for(let i=0;i<90&&!port;i++){
   try{port=fs.readFileSync(portFile,'utf8').split('\n')[0].trim();}
   catch(error){if(!['ENOENT','EBUSY'].includes(error.code))throw error;}
   if(!port)await pause(100);
 }
 if(!port)throw Error('Edge ne publie pas la connexion de test.');
 const pages=await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());
 const page=pages.find(item=>item.type==='page' && item.url==='about:blank');
 if (!page) throw Error(JSON.stringify(pages.map(item=>[item.type,item.url])));
 ws=new WebSocket(page.webSocketDebuggerUrl);
 await new Promise((ok,fail)=>{ws.onopen=ok;ws.onerror=fail;});
 let cloudRequests=0, rejectDirect=false;
 const cloudHost='https://'+'a'.repeat(32)+'.r2.cloudflarestorage.com';
 let id=0,stage='connexion DevTools';const m=new Map();const errors=[];ws.onmessage=({data})=>{
  const p=JSON.parse(data);
  if(p.id){m.get(p.id)?.(p);m.delete(p.id);}
  if(p.method==='Fetch.requestPaused'){
    const {requestId,request}=p.params;
    const match=/^bytes=(\d+)-(\d*)$/.exec(request.headers.Range||request.headers.range||'');
    const start=match?Number(match[1]):0;
    const end=match?.[2]?Math.min(Number(match[2]),wav.length-1):wav.length-1;
    const body=rejectDirect?Buffer.alloc(0):wav.subarray(start,end+1);
    const headers={'Access-Control-Allow-Origin':url,'Content-Type':'audio/wav','Accept-Ranges':'bytes','Content-Length':String(body.length)};
    if(match&&!rejectDirect)headers['Content-Range']='bytes '+start+'-'+end+'/'+wav.length;
    cloudRequests++;
    send('Fetch.fulfillRequest',{requestId,responseCode:rejectDirect?403:match?206:200,
      responseHeaders:Object.entries(headers).map(([name,value])=>({name,value})),body:body.toString('base64')});
  }
  if(p.method==='Runtime.exceptionThrown'){const d=p.params.exceptionDetails;errors.push(d.exception?.description||d.text);}
  if(p.method==='Runtime.consoleAPICalled'&&p.params.args[0]?.value==='[test audio]'){
    stage=p.params.args[1].value;console.log('Audio · '+stage);
  }
 };
 const send=(method,params={})=>new Promise((resolve,reject)=>{
  const message=++id;
  const timeout=setTimeout(()=>{m.delete(message);reject(Error(method+' sans réponse · '+stage));},45000);
  m.set(message,response=>{clearTimeout(timeout);resolve(response);});
  ws.send(JSON.stringify({id:message,method,params}));
 });
 const ev=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true})).result;
 await send('Runtime.enable');await send('Page.enable');await send('Emulation.setFocusEmulationEnabled',{enabled:true});await send('Page.bringToFront');if(process.env.SPICIFY_TEST_CLOUD_DIRECT==='1'){
  await send('Page.setBypassCSP',{enabled:true});
  await send('Fetch.enable',{patterns:[{urlPattern:cloudHost+'/*'}]});
 }
 await send('Page.navigate',{url});
 for(let i=0;i<70;i++){await pause(100);if((await ev("document.body?.classList.contains('authenticated')")).result?.value)break;}
 const assert=require('node:assert/strict');
 const run=async fn=>{const out=await ev("("+fn+")()");if(out.exceptionDetails)throw Error(out.exceptionDetails.exception?.description||out.exceptionDetails.text);return out.result.value;};
 async function preparePage(){
 await run(async()=>{
  window.waitForAudio=async(test,label,tries=80)=>{
    for(let i=0;i<tries;i++){if(test())return;await new Promise(r=>setTimeout(r,60));}
    throw Error(label+' '+JSON.stringify({audio:audioRecovery.snapshot(),current,queue,hidden:document.hidden,
      direct:audioDirectMode(),crossfade:settings.crossfade,gapless:settings.gapless,fadeAttempted,playbackRequest}));
  };
  await waitForAudio(()=>tracks().length>=9,'catalogue');
  // Keep the preload test independent from Chromium's changing estimate of a loopback connection.
  Object.defineProperty(navigator,'connection',{configurable:true,value:{effectiveType:'4g',downlink:10,saveData:false}});
  document.querySelector('[data-view=all]').click();
 });
 }
 if(process.env.SPICIFY_TEST_IOS_ONLY==='1'){
  await verifyIosControls();
  assert.deepEqual(errors,[]);
  console.log('Commandes système iPhone simulées : vérifiées.');
  return;
 }
 await preparePage();
 if(process.env.SPICIFY_TEST_CLOUD_DIRECT==='1'){
  await run(async()=>{
   const host='https://'+'a'.repeat(32)+'.r2.cloudflarestorage.com';
   const nativeFetch=window.fetch;
   window.fetch=(input,init)=>String(input).endsWith('/audio-link')?
    Promise.resolve(Response.json({url:host+'/fixture/spicify/audio/'+String(input).split('/').at(-2)+'.wav?X-Amz-Signature=synthetic',expiresAt:Date.now()+900000})):nativeFetch(input,init);
   const track={...tracks()[0],directAudio:true};
   settings.eqEnabled=true;
   await playTrack(track);
   await waitForAudio(()=>deckDirect.has(audio)&&audio.currentTime>.2,'lecture R2');
   if(!soundEngine?.context)throw Error('Contexte Web Audio absent en mode R2');
   audio.currentTime=5;
   await waitForAudio(()=>!audio.seeking&&audio.currentTime>=5,'seek R2');
   const downloaded=await fetchDownload(track);
   if(downloaded.file.size!==160044||mediaNetwork.downloads.r2!==160044)throw Error('Téléchargement R2 incomplet');
   const next=tracks()[2];
   next.directAudio=true;
   queue.unshift(next.id);
   settings.crossfade=2;
   settings.autoplay=true;
   audio.currentTime=7;
   await waitForAudio(()=>transition?.started&&deckDirect.has(transition.incoming),'fondu R2');
   await waitForAudio(()=>current===next.id&&deckDirect.has(audio)&&!transition,'fin du fondu R2');
   pausePlayback();
  });
  assert.ok(cloudRequests>0);
  rejectDirect=true;
  await run(async()=>{
   await playTrack({...tracks()[1],directAudio:true},2);
   await waitForAudio(()=>!deckDirect.has(audio)&&!audio.paused&&audio.currentTime>=2,'secours après 403 R2');
   if(!mediaNetwork.fallbacks)throw Error('Secours R2 non compté');
  });
  assert.deepEqual(errors,[]);
  console.log('Edge : lecture directe, Web Audio, déplacement, téléchargement, fondu et secours sur 403 vérifiés avec un hôte R2 simulé.');
  return;
 }
 const flow=await run(async()=>{
  const wav=tracks().find(track=>track.title==='Piste-0');
  const next=tracks().find(track=>track.title==='Piste-1');
  console.log('[test audio]','démarrage et 50 pauses/reprises');
  await playTrack(wav);
  const started=audio.duration===10&&!audio.paused;
  for(let i=0;i<50;i++){
    pausePlayback();
    if(!audio.paused||!spareAudio.paused)throw Error('Pause '+i);
    if(!await resumePlayback()||audio.paused)throw Error('Reprise '+i);
  }
  const collection=available();
  console.log('[test audio]','100 changements rapides');
  const expected=collection[(collection.indexOf(wav)+100)%collection.length];
  const changes=await Promise.all(Array.from({length:100},()=>step(1)));
  const stable=current===expected.id&&changes.filter(Boolean).length===1&&!audio.paused&&spareAudio.paused&&audio.playbackRate===1;
  pausePlayback();
  return {started,stable};
 });
 Object.assign(flow,await run(async()=>{
  const until=window.waitForAudio;
  const wav=tracks().find(track=>track.title==='Piste-0');
  const next=tracks().find(track=>track.title==='Piste-1');
  queue=[next.id];renderQueue();
  console.log('[test audio]','préchargement et lecture sans coupure');
  settings.crossfade=0;settings.gapless=true;
  if(!await playTrack(wav))throw Error('Lecture du signal de test impossible.');
  await prepareNextTrack();
  await until(()=>preparedNext?.target.track.id===next.id&&preparedNext.deck.readyState>=2,'préparation');
  const prepared=preparedNext.deck;
  audio.currentTime=7;
  await until(()=>current===next.id,'enchaînement');
  const gapless=audio===prepared&&spareAudio.paused;
  pausePlayback();
  return {gapless};
 }));
 Object.assign(flow,await run(async()=>{
  const until=window.waitForAudio;
  const wav=tracks().find(track=>track.title==='Piste-0');
  const next=tracks().find(track=>track.title==='Piste-1');
  queue=[next.id];renderQueue();
  settings.crossfade=2;
  console.log('[test audio]','fondu entre les morceaux');
  if(!await playTrack(wav))throw Error('Lecture du signal de test impossible.');
  await prepareNextTrack();
  await until(()=>preparedNext?.target.track.id===next.id&&preparedNext.deck.readyState>=2,'préparation fondu');
  const fadeDeck=preparedNext.deck;
  audio.currentTime=6.6;
  await until(()=>transition?.started,'fondu');
  const overlap=transition.incoming===fadeDeck&&audioRecovery.snapshot().active===2;
  await until(()=>current===next.id,'fin fondu');
  const single=spareAudio.paused&&audio===fadeDeck;
  pausePlayback();
  return {overlap,single};
 }));
 Object.assign(flow,await run(async()=>{
  const until=window.waitForAudio;
  const wav=tracks().find(track=>track.title==='Piste-0');
  settings.crossfade=0;settings.shuffle=true;
  console.log('[test audio]','lecture aléatoire · ouverture');
  if(!await playTrack(wav))throw Error('Lecture du signal de test impossible.');
  await prepareNextTrack();
  await until(()=>preparedNext?.deck.readyState>=2,'shuffle préchargement');
  const shuffled=preparedNext.target.track.id;
  audio.currentTime=7;
  console.log('[test audio]','lecture aléatoire · enchaînement');
  await until(()=>current===shuffled,'shuffle stable');
  pausePlayback();
  return {shuffle:true};
 }));
 async function freshPlayback(ready='true'){
  await send('Page.reload',{ignoreCache:true});
  await send('Page.bringToFront');
  for(let i=0;i<80;i++){
   await pause(100);
   if((await ev("Boolean(document.body?.classList.contains('authenticated')&&typeof playTrack==='function'&&("+ready+"))")).result?.value){
    await preparePage();return;
   }
  }
  throw Error('Le lecteur de test ne redémarre pas.');
 }
 await freshPlayback();
 await run(async()=>{
  const wav=tracks().find(track=>track.title==='Piste-0');
  const next=tracks().find(track=>track.title==='Piste-1');
  settings.shuffle=false;
  settings.crossfade=3;
  console.log('[test audio]','annulation du fondu');
  queue=[next.id];renderQueue();
  console.log('[test audio]','annulation du fondu · ouverture de la source');
  if(!await playTrack(wav))throw Error('Lecture du signal de test impossible.');
  console.log('[test audio]','annulation du fondu · attente de la transition');
  audio.currentTime=7.6;
 });
 let overlap=false;
 for(let i=0;i<160&&!overlap;i++){
  await pause(40);
  overlap=await run(()=>Boolean(transition?.started));
 }
 if(!overlap){
  const reason=await run(()=>({audio:audioRecovery.snapshot(),current,queue,autoplay:settings.autoplay,
    crossfade:settings.crossfade,gapless:settings.gapless,loop:audio.loop,hidden:document.hidden,
    prepared:preparedNext?.deck.readyState,fadeAttempted,playbackRequest}));
  assert.fail('Le fondu à annuler doit avoir démarré. '+JSON.stringify(reason));
 }
 Object.assign(flow,await run(async()=>{
  const next=tracks().find(track=>track.title==='Piste-1');
  console.log('[test audio]','annulation du fondu · changement manuel');
  const changed=await playTrack(next);
  const cancellation=changed&&!transition&&spareAudio.paused&&current===next.id;
  pausePlayback();
  return {cancellation};
 }));
 await freshPlayback();
 Object.assign(flow,await run(async()=>{
  const until=window.waitForAudio;
  const wav=tracks().find(track=>track.title==='Piste-0');
  settings.crossfade=0;settings.repeat='one';applySettings();
  console.log('[test audio]','répétition et récupération audio');
  await playTrack(wav);seekFromSystem(9.4);
  await until(()=>audio.currentTime<.5,'répétition');
  const repeated=current===wav.id&&!preparedNext;
  const before=playbackRequest;
  audio.playbackRate=1.5;
  await until(()=>playbackRequest>before&&audio.playbackRate===1&&!audio.paused,'récupération vitesse');
  const recovery=audioRecovery.snapshot().totals.recoveries>=1;
  const diag=$('audio-lab').querySelector('.audio-diagnostics');
  const buttons=[...diag.querySelectorAll('button')].map(btn=>btn.textContent);
  const report=JSON.stringify(audioRecovery.snapshot());
  pausePlayback();
  return {repeated,recovery,
    diagnostics:buttons.includes('Tester le lecteur')&&buttons.includes('Réinitialiser la lecture')&&!/token|secret|password/i.test(report)};
 }));
 assert.ok(Object.values(flow).every(Boolean),JSON.stringify(flow));
 const duration=Number(process.env.SPICIFY_TEST_SOAK_SECONDS||0);
 if(!Number.isInteger(duration)||duration<0||duration>36000)throw Error('SPICIFY_TEST_SOAK_SECONDS doit être compris entre 0 et 36000.');
 if(duration){
  const before=await send('Runtime.getHeapUsage');
  await run(async()=>{
   settings.repeat='all';settings.shuffle=false;applySettings();
   await playTrack(tracks()[0]);
  });
  const until=Date.now()+duration*1000;
  let previous,sampled=0,stalled=0;
  while(Date.now()<until){
   await pause(Math.min(2000,Math.max(1,until-Date.now())));
   const sample=await run(()=>({id:current,position:audio.currentTime,paused:audio.paused,rate:audio.playbackRate,error:audio.error?.code||null}));
   assert.equal(sample.error,null);
   assert.equal(sample.rate,1);
   if(previous&&previous.id===sample.id&&Math.abs(previous.position-sample.position)<.01)stalled++;
   else stalled=0;
   assert.ok(stalled<4,'Lecture continue bloquée');
   previous=sample;sampled++;
  }
  await run(()=>pausePlayback());
  const after=await send('Runtime.getHeapUsage');
  console.log({soakSeconds:duration,samples:sampled,heapBefore:before.result?.usedSize,heapAfter:after.result?.usedSize});
 }
 await verifyIosControls();
 assert.deepEqual(errors,[]);
 console.log({flow,rapidChanges:100,pauseResume:50});

 async function verifyIosControls(){
 await send('Page.addScriptToEvaluateOnNewDocument',{source:`(() => {
  Object.defineProperty(navigator,'userAgent',{value:'iPhone Safari'});
  const session=navigator.mediaSession;
  const setActionHandler=session.setActionHandler.bind(session);
  window.mediaTestActions=new Map();
  window.nativeTrackRegistrations=0;
  session.setActionHandler=(action,handler)=>{
    setActionHandler(action,handler);
    window.mediaTestActions.set(action,handler);
    if(action==='nexttrack')window.nativeTrackRegistrations++;
  };
 })();`});
 await freshPlayback('window.mediaTestActions');
 await run(async()=>{
  const assertMedia=(condition,message)=>{if(!condition)throw Error(message);};
  const wav=tracks().find(track=>track.title==='Piste-0');
  const next=tracks().find(track=>track.title==='Piste-1');
  const actions=window.mediaTestActions;
  console.log('[test audio]','commandes système iPhone simulées');
  assertMedia(iosDirectAudio(),'Le mode direct iPhone doit être actif');
  for(const name of ['play','pause','seekbackward','seekforward']){
    assertMedia(actions.get(name)===null,'Commande native attendue : '+name);
  }
  const registration=window.nativeTrackRegistrations;
  assertMedia(await playTrack(wav),'Lecture initiale');
  await waitForAudio(()=>window.nativeTrackRegistrations>registration,'réenregistrement des commandes');
  const firstSource=audio.src;
  seekFromSystem(2);
  await waitForAudio(()=>!audio.seeking,'position avant pause');
  audio.pause();
  await waitForAudio(()=>!audioRecovery.wantsPlayback(),'pause native');
  const position=audio.currentTime;
  await audio.play();
  await waitForAudio(()=>audioRecovery.wantsPlayback()&&audio.currentTime>position+.15,'reprise native');
  assertMedia(audio=== $('audio')&&audio.src===firstSource&&audioRecovery.snapshot().context==='direct','La reprise doit conserver la source directe');
  queue=[next.id];renderQueue();
  actions.get('nexttrack')();
  await waitForAudio(()=>current===next.id&&!audio.paused&&navigator.mediaSession.metadata?.title===next.title,'titre suivant');
  assertMedia(audio=== $('audio')&&audio.src!==firstSource&&spareAudio.paused,'Le suivant doit conserver le lecteur natif');
  actions.get('previoustrack')();
  await waitForAudio(()=>current===wav.id&&!audio.paused,'titre précédent');
  pausePlayback();
 });
 }
})().catch(error=>{console.error(error,log);process.exitCode=1;}).finally(()=>{ws?.close();edge?.kill();server.stdin.end();setTimeout(()=>server.kill(),1000).unref();});
