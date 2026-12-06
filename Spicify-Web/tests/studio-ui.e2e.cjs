const fs=require('fs'),path=require('path'),{spawn}=require('child_process');
const root=path.resolve(__dirname,'..'), scratch=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'spicify-studio-ui-'));
const music=path.join(scratch,'music');fs.mkdirSync(music);
const wav=Buffer.alloc(160044);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
for(let i=44;i<wav.length;i+=2)wav.writeInt16LE(Math.round(10000*Math.sin((i-44)*Math.PI*440/8000)),i);fs.writeFileSync(path.join(music,'Test.wav'),wav);fs.writeFileSync(path.join(music,'Test.lrc'),'[00:00.00]Première ligne de test\n[00:02.00]Deuxième ligne de test');
const server=spawn(process.execPath,['src/server.js'],{cwd:path.join(root,'server'),env:{...process.env,PORT:'0',DATA_DIR:path.join(scratch,'data'),MUSIC_DIR:music,AUTO_SCAN:'false',SPICIFY_DESKTOP:'1',SPICIFY_OPEN_BROWSER:'0'},stdio:['pipe','pipe','pipe']});
let edge;let ws;let log='';const pause=ms=>new Promise(r=>setTimeout(r,ms));
server.stderr.on('data',b=>log+=b);server.stdout.on('data',b=>log+=b);
(async()=>{for(let i=0;i<80&&!log.includes('Bibliothèque analysée');i++)await pause(100);const url=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];if(!url)throw Error(log);
 const edgeDir=path.join(scratch,'edge'),portFile=path.join(edgeDir,'DevToolsActivePort');
 edge=spawn(process.env.SPICIFY_TEST_BROWSER||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+edgeDir,'about:blank'],{stdio:'ignore',windowsHide:true});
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
 let id=0;const m=new Map();const errors=[];ws.onmessage=({data})=>{const p=JSON.parse(data);if(p.id){m.get(p.id)?.(p);m.delete(p.id);}if(p.method==='Runtime.exceptionThrown'){const d=p.params.exceptionDetails;errors.push(d.exception?.description||d.text);}};
 const send=(method,params={})=>new Promise(resolve=>{m.set(++id,resolve);ws.send(JSON.stringify({id,method,params}));});
 const ev=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true})).result;
 await send('Runtime.enable');await send('Page.bringToFront');await send('Page.navigate',{url});
 for(let i=0;i<70;i++){await pause(100);if((await ev("document.body?.classList.contains('authenticated')")).result?.value)break;}
 const assert=require('node:assert/strict');
 const run=async fn=>{
   const result=await ev('('+fn+')()');
   if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description);
   return result.result.value;
 };
 await send('Emulation.setDeviceMetricsOverride',{width:1280,height:840,deviceScaleFactor:1,mobile:false});
 const layout=await run(async()=>{
   $('open-studio').click();
   const panel=document.querySelector('.studio-layout');
   panel.open=true;
   const select=panel.querySelector('select');
   const left=panel.querySelector('input[type=range]');
   const home=$('highlights');
   select.value='library';select.dispatchEvent(new Event('change'));
   const width=getComputedStyle(document.querySelector('.workspace')).getPropertyValue('--studio-library-width');
   left.value='301';left.dispatchEvent(new Event('change'));
   const first=home.firstElementChild.dataset.homeSection;
   panel.querySelector('li button:last-child').click();
   const moved=first===home.children[1].dataset.homeSection;
   panel.querySelector('li:nth-child(2) input').click();
   return {width,moved,hidden:home.children[1].hidden,stored:read('studio-layout',null)};
 });
 assert.equal(layout.width,'320px');
 assert.equal(layout.stored.left,301);
 assert.ok(layout.moved&&layout.hidden);
 await send('Page.reload',{ignoreCache:true});
 for(let i=0;i<60;i++){
   if((await ev("Boolean(document.querySelector('.studio-layout'))")).result?.value)break;
   await pause(80);
 }
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await pause(150);
 const result=await run(()=>{
   const home=$('highlights');
   const restored=home.children[1].dataset.homeSection==='resume'&&home.children[1].hidden;
   $('open-studio').click();
   const panel=document.querySelector('.studio-layout');
   panel.open=true;
   const fits=panel.getBoundingClientRect().right<=innerWidth;
   panel.querySelector(':scope > button').click();
   return {restored,fits,reset:home.children[0].dataset.homeSection==='resume'&&!home.children[0].hidden};
 });
 assert.deepEqual(result,{restored:true,fits:true,reset:true});
 await send('Emulation.setDeviceMetricsOverride',{width:1280,height:840,deviceScaleFactor:1,mobile:false});
 await pause(150);
 const profiles=await run(()=>{
   const panel=document.querySelector('.studio-layout');
   const name=panel.querySelector('input[maxlength="40"]');
   const click=label=>[...panel.querySelectorAll('button')].find(button=>button.textContent===label).click();
   name.value='Grand écran';click('Enregistrer un profil');
   const saved=read('studio-layout-profiles',[])[0];
   click('Restaurer la disposition et l’accueil');
   click('Appliquer le profil');
   const width=document.querySelector('.workspace').style.getPropertyValue('--studio-library-width');
   return {name:saved?.name,width,isolated:read('studio-layout-mobile',null)?.left===0};
 });
 assert.deepEqual(profiles,{name:'Grand écran',width:'301px',isolated:true});
 await run(()=>{
   const studio=$('design-studio');
   [...studio.querySelectorAll('button')].find(button=>button.textContent==='Ouvrir le visualiseur').click();
 });
 const visual=await run(async()=>{
   await playTrack(tracks()[0]);
   const lab=$('audio-lab');
   for(let i=0;i<80&&!lab.open;i++)await new Promise(r=>setTimeout(r,50));
   const view=lab.querySelector('select[aria-label="Visualisation du signal"]');
   view.value='circle';view.dispatchEvent(new Event('change'));
   for(let i=0;i<60&&soundEngine.context?.state!=='running';i++)await new Promise(r=>setTimeout(r,50));
   const canvas=lab.querySelector('canvas'), brush=canvas.getContext('2d');
   let drawn=false;
   for(let i=0;i<30&&!drawn;i++){
     await new Promise(r=>setTimeout(r,80));
     drawn=brush.getImageData(0,0,canvas.width,canvas.height).data.some((value,index)=>index%4===3&&value>0);
   }
   const bins=new Uint8Array(soundEngine.analyser.frequencyBinCount);
   soundEngine.analyser.getByteFrequencyData(bins);
   const signal=Math.max(...bins)>0;
   const eq=$('eq-enabled');
   const sliders=[...$('eq-bands').querySelectorAll('input[type=range]')];
   const original=sliders.map(slider=>slider.value);
   const originallyEnabled=eq.checked;
   const gain=(slider,value)=>{slider.value=value;slider.dispatchEvent(new Event('input'));};
   const enable=value=>{if(eq.checked!==value)eq.click();};
   const measure=async()=>{
     await new Promise(resolve=>setTimeout(resolve,240));
     const samples=new Float32Array(soundEngine.analyser.fftSize);
     soundEngine.analyser.getFloatTimeDomainData(samples);
     return Math.sqrt(samples.reduce((sum,value)=>sum+value*value,0)/samples.length);
   };
   sliders.forEach(slider=>gain(slider,0));
   enable(false);
   const bypass=await measure();
   enable(true);
   gain(sliders[4],-6);
   const filtered=await measure();
   sliders.forEach((slider,index)=>gain(slider,original[index]));
   enable(originallyEnabled);
   if(!(bypass>0&&filtered/bypass<.85))throw Error('440 Hz signal did not respond to graphic EQ');
   const eqAttenuationDb=Number((20*Math.log10(filtered/bypass)).toFixed(2));
   const saved=read('studio-visualizer',null)?.mode;
   const position=audio.currentTime;
   const modes=[];
   for(const option of view.options){
     view.value=option.value;view.dispatchEvent(new Event('input'));
     if(audio.currentTime>7)audio.currentTime=1;
     brush.clearRect(0,0,canvas.width,canvas.height);
     // Observe a rendered frame rather than assuming a fixed Device/CPU timing.
     for(let frame=0;frame<24;frame++){
       await new Promise(r=>setTimeout(r,50));
       if(brush.getImageData(0,0,canvas.width,canvas.height).data.some((value,index)=>index%4===3&&value>0)){
         modes.push(option.value);break;
       }
     }
   }
   const nativeProjection=lab.requestFullscreen;
   lab.requestFullscreen=undefined;
   const projection=[...lab.querySelectorAll('button')].find(item=>item.textContent==='Projection plein écran');
   projection.click();
   const projected=lab.classList.contains('visual-projection');
   projection.click();
   const restored=!lab.classList.contains('visual-projection');
   lab.requestFullscreen=nativeProjection;
   lab.close();audio.pause();
   return {drawn,saved,state:soundEngine.context?.state,signal,position,modes,projected,restored,eqAttenuationDb};
 });
 assert.ok(visual.drawn&&visual.signal&&visual.saved==='circle',JSON.stringify(visual));
 assert.equal(visual.modes.length,12,JSON.stringify(visual));
 assert.ok(visual.projected&&visual.restored);
 const controls=await run(()=>{
   $('open-studio').click();
   const studio=$('design-studio');
   const shortcut=[...studio.querySelectorAll('details')].find(item=>item.querySelector('summary')?.textContent==='Raccourcis personnalisés');
   const selects=shortcut.querySelectorAll('select');
   selects[11].value='KeyJ';selects[11].dispatchEvent(new Event('change'));
   selects[12].value='KeyJ';selects[12].dispatchEvent(new Event('change'));
   const conflict=selects[12].value===''&&shortcut.querySelector('[role=status]').textContent.includes('déjà');
   studio.close();
   document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyJ',altKey:true,shiftKey:true,bubbles:true}));
   const opened=studio.open;studio.close();
   const track=tracks()[0];track.artist='Artiste de contrôle';track.album='Album de contrôle';
   const album=spicifyNavigation.groups('albums',tracks())[0];
   spicifyNavigation.open('albums',album);
   [...$('group-details').querySelectorAll('button')].find(button=>button.textContent==='Épingler à l’accueil').click();
   view='home';groupSelection=null;render();
   const pinned=$('studio-pinned-groups').textContent.includes('Album de contrôle')&&!$('studio-pinned-groups').hidden;
   $('command-open').click();
   $('command-search').value='Album de contrôle';$('command-search').dispatchEvent(new Event('input'));
   const palette=$('command-results').textContent.includes('Album de contrôle');
   $('command-center').close();
   return {conflict,opened,pinned,palette};
 });
 assert.deepEqual(controls,{conflict:true,opened:true,pinned:true,palette:true});
 const cover=await run(async()=>{
   const list=makeLocalPlaylist('Studio Test',[tracks()[0].id]);
   playlists.push(list);view=list.id;render();
   $('playlist-studio').click();
   const panel=$('studio-dialog'),input=panel.querySelector('input[type=file]');
   const picture=document.createElement('canvas');picture.width=48;picture.height=48;
   const art=picture.getContext('2d');art.fillStyle='#ff7000';art.fillRect(0,0,48,48);
   const blob=await new Promise(r=>picture.toBlob(r));
   const files=new DataTransfer();
   files.items.add(new File([blob],'demo.png',{type:'image/png'}));
   input.files=files.files;input.dispatchEvent(new Event('change'));
   const status=panel.querySelector('.studio-status');
   for(let i=0;i<60&&!status.textContent;i++)await new Promise(r=>setTimeout(r,50));
   const imported=status.textContent.includes('importées');
   [...panel.querySelectorAll('button')].find(button=>button.textContent==='Appliquer la pochette').click();
   for(let i=0;i<60&&!status.textContent.includes('enregistrée');i++)await new Promise(r=>setTimeout(r,50));
   panel.close();
   return {imported,saved:Boolean(playlists.find(item=>item.id===list.id)?.cover?.startsWith('data:image/jpeg;base64,'))};
 });
 assert.deepEqual(cover,{imported:true,saved:true});
 const details=await run(async()=>{
   const studio=$('design-studio');
   $('open-studio').click();
   const select=studio.querySelector('select[aria-label^="Thème"]');
   const paints=[];
   for(const option of [...select.options].filter(item=>item.value.startsWith('preset:'))){
     select.value=option.value;select.dispatchEvent(new Event('change'));
     paints.push(['--studio-bg','--studio-panel','--studio-accent'].map(property=>
       document.documentElement.style.getPropertyValue(property)).join('/'));
   }
   const adaptive=document.documentElement.dataset.studioFinish==='adaptive';
   const distinct=new Set(paints).size;
   const widgets=[...studio.querySelectorAll('details')].find(item=>item.querySelector('summary').textContent==='Widgets de l’accueil');
   widgets.querySelector('input').click();
   const widget=$('studio-home-widgets').textContent.includes('Morceau actuel');
   studio.close();
   stage.showModal();
   $('lyrics-stage').hidden=false;
   const mode=stage.querySelector('.stage-display-mode');
   mode.value='focus';mode.dispatchEvent(new Event('change'));
   const focus=getComputedStyle(stage.querySelector('.stage-player')).display!=='none'&&getComputedStyle($('lyrics-stage')).display==='none';
   mode.value='split';mode.dispatchEvent(new Event('change'));stage.close();
   settings.volume=.65;
   await playTrack(tracks()[0]);
   $('open-studio').click();
   const sleep=studio.querySelector('select[aria-label="Durée du minuteur"]');
   sleep.value='track';sleep.dispatchEvent(new Event('change'));
   sleep.parentElement.querySelector('input[type=checkbox]').checked=true;
   [...sleep.parentElement.querySelectorAll('button')].find(button=>button.textContent==='Démarrer').click();
   studio.close();
   audio.currentTime=audio.duration-2;
   for(let i=0;i<50&&(deckVolume.get(audio)??1)>=.6;i++)await new Promise(r=>setTimeout(r,40));
   const fading=(deckVolume.get(audio)??1)<.6&&settings.volume===.65;
   const isStopped=()=>audio.paused&&settings.volume===.65&&Math.abs(deckVolume.get(audio)-.65)<.01;
   for(let i=0;i<170&&!isStopped();i++)await new Promise(r=>setTimeout(r,40));
   const stopped=isStopped();
   if(!stopped)throw Error('Minuteur : '+JSON.stringify({time:audio.currentTime,duration:audio.duration,
     paused:audio.paused,loop:audio.loop,volume:deckVolume.get(audio),gain:window.spicifySleepGain()}));
   return {adaptive,distinct,widget,focus,fading,stopped};
 });
 assert.deepEqual(details,{adaptive:true,distinct:11,widget:true,focus:true,fading:true,stopped:true});
 const sizes=[];
 for(const [width,height] of [[1280,720],[1920,1080],[2560,1440],[3840,2160],[3440,1440],[860,540],[390,844],[844,390]]){
   await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<850});
   await pause(80);
   const sizesFit=await run(()=>{
     $('open-studio').click();
     const studio=$('design-studio'),rect=studio.getBoundingClientRect();
     const fits=rect.left>=0&&rect.right<=innerWidth+1&&rect.height<=innerHeight+1;
     studio.close();return fits;
   });
   assert.ok(sizesFit,width+' × '+height);
   sizes.push([width,height]);
 }
 await send('Emulation.setDeviceMetricsOverride',{width:1280,height:840,deviceScaleFactor:1,mobile:false});
 const largeLibrary=await run(()=>{
   const original=catalogue;
   const originalPersonal=personal;
   const sample=tracks()[0];
   catalogue=Array.from({length:5000},(_,i)=>({...sample,id:'perf-'+i,title:'Musique '+i,
     artist:'Artiste '+i%50,album:'Album '+i%150,artwork:null}));
   personal=[];
   view='all';
   const start=performance.now();render();
   const libraryMs=Math.round(performance.now()-start);
   const mounted=document.querySelectorAll('#tracks > .track-row').length;
   $('command-open').click();
   const paletteStart=performance.now();
   $('command-search').value='Musique 4999';
   $('command-search').dispatchEvent(new Event('input'));
   const paletteMs=Math.round(performance.now()-paletteStart);
   const found=$('command-results').textContent.includes('Musique 4999');
   $('command-center').close();
   catalogue=original;personal=originalPersonal;render();
   return {tracks:5000,mounted,libraryMs,paletteMs,found};
 });
 assert.ok(largeLibrary.found&&largeLibrary.mounted>0&&largeLibrary.mounted<150,JSON.stringify(largeLibrary));
 await run(async()=>{
   const entry=tracks()[0];
   await playTrack(entry);
   seekFromSystem(1);
 });
 for(let i=0;i<50;i++){
   const repeated=await run(async()=>{
     pausePlayback();
     const paused=audio.paused&&spareAudio.paused;
     const resumed=await resumePlayback();
     return paused&&resumed&&!audio.paused&&audio.playbackRate===1&&spareAudio.paused;
   });
   assert.ok(repeated,'Pause/reprise '+(i+1));
 }
 await run(()=>pausePlayback());
 const cached=await run(async()=>{
   const ready=await Promise.race([navigator.serviceWorker.ready,new Promise(resolve=>setTimeout(()=>resolve(null),15000))]);
   if(!ready)return false;
   const studio=await caches.match(new URL('./studio-widgets.js?v=1',location.href));
   const searchAsset=await caches.match(document.querySelector('script[src^="./smart-search.js?"]').src);
   return Boolean(studio?.ok&&searchAsset?.ok);
 });
 assert.ok(cached,'Les nouveaux modules Studio sont disponibles dans le cache PWA');
 const smart=await run(()=>{
   const track=tracks()[0], before=track.bpm;
   track.bpm=135;
   $('search').value='bpm:>120';
   $('search').dispatchEvent(new Event('input',{bubbles:true}));
   const found=available().some(item=>item.id===track.id);
   $('smart-search-open').click();
   const panel=$('smart-search-title').closest('dialog');
   const saveButton=[...panel.querySelectorAll('button')].find(item=>item.textContent==='Enregistrer la recherche actuelle');
   saveButton.click();
   const saved=read('smart-search-saved',[]).includes('bpm:>120');
   panel.close();
   track.bpm=before;
   $('search').value='';render();
   return {found,saved};
 });
 assert.deepEqual(smart,{found:true,saved:true});
 const lyricSearch=await run(async()=>{
   const track=tracks()[0];
   await playTrack(track);
   for(let i=0;i<60&&!$('lyrics-sidebar').textContent.includes('Première ligne de test');i++){
     await new Promise(resolve=>setTimeout(resolve,50));
   }
   $('search').value='paroles:"premiere lig ne de test"';render();
   const wrong=available().length;
   $('search').value='paroles:"premiere ligme de test"';render();
   const correct=available().some(item=>item.id===track.id);
   $('search').value='';render();pausePlayback();
   return {wrong,correct};
 });
 assert.deepEqual(lyricSearch,{wrong:0,correct:true});
 const measurements=await run(async()=>{
   const track=tracks()[0];
   $('open-intelligence').click();
   document.querySelector('[data-intelligence=analysis]').click();
   $('intelligence-content').querySelector('.intel-primary').click();
   let record;
   for(let i=0;i<80;i++){
     record=read('intelligence-audio',{})[track.id];
     if(record)break;
     await new Promise(resolve=>setTimeout(resolve,50));
   }
   $('close-intelligence').click();
   return record;
 });
 assert.ok(measurements?.seconds>=9&&Number.isFinite(measurements.lufs),JSON.stringify(measurements));
 const radio=await run(async()=>{
   const original=catalogue, first=tracks()[0];
   catalogue=[
     {...first,id:'radio-seed',artist:'Artiste radio',artists:[],title:'Graine',genre:'Jazz',year:2013,bpm:140},
     {...first,id:'radio-answer',artist:'Artiste radio',artists:[],title:'Titre lié',genre:'Jazz',year:2017,bpm:130},
     {...first,id:'radio-other',artist:'Autre artiste',artists:[],title:'Autre titre',genre:'Rock',year:1994,bpm:80},
     {...first,id:'graph-track',artist:'Autre jazz',artists:[],title:'Autre jazz',genre:'Jazz',year:1994,bpm:82}
   ];
   $('open-intelligence').click();
   const mixContent=$('intelligence-content');
   [...mixContent.querySelectorAll('button')].find(item=>item.textContent==='Nouvelle règle').click();
   const form=mixContent.querySelector('form');
   form.elements.namedItem('name').value='Jazz 2017';
   form.elements.namedItem('include').value='genre:jazz\nyear:2017';
   form.requestSubmit();
   const ruleSaved=read('intelligence-rules',[]).find(rule=>rule.name==='Jazz 2017');
   const card=[...mixContent.querySelectorAll('.intel-rule button')].find(item=>item.textContent.includes('Jazz 2017'));
   card.click();
   const worked=selectedMix.ids.length===1&&selectedMix.ids[0]==='radio-answer';
   $('open-intelligence').click();
   document.querySelector('[data-intelligence=dj]').click();
   const [mode,target]=$('intelligence-content').querySelectorAll('select');
   mode.value='rule';mode.dispatchEvent(new Event('change'));
   target.value=ruleSaved?.id;target.dispatchEvent(new Event('change'));
   const dj=window.spicifyIntelligence.djNext(catalogue,'radio-seed')?.id==='radio-answer';
   mode.value='calm';mode.dispatchEvent(new Event('change'));
   const calm=['radio-other','graph-track'].includes(window.spicifyIntelligence.djNext(catalogue,'radio-seed')?.id);
   $('open-intelligence').click();
   document.querySelector('[data-intelligence=explore]').click();
   const explored=$('intelligence-content').textContent.includes('Décennies');
   const toggle=$('intelligence-content').querySelector('input[type=checkbox]');
   toggle.click();
   const optedOut=read('recommendation-options',{}).enabled===false;
   $('intelligence-content').querySelector('input[type=checkbox]').click();
   const graph=$('intelligence-content').querySelector('.intel-artist-graph');
   graph.open=true;
   const anchor=graph.querySelector('select');
   anchor.value=[...anchor.options].find(option=>option.textContent==='Artiste radio').value;
   anchor.dispatchEvent(new Event('change'));
   const connected=graph.querySelector('.intel-graph-edges').textContent.includes('Autre jazz');
   window.spicifyIntelligence.radio('Graine',[catalogue[0]]);
   const related=selectedMix.ids.includes('radio-answer')&&!selectedMix.ids.includes('radio-other');
   const reason=document.querySelector('.radio-reason')?.textContent.includes('Artiste');
   catalogue=original;view='all';render();
   return {explored,related,reason,optedOut,worked,dj,calm,connected};
 });
 assert.deepEqual(radio,{explored:true,related:true,reason:true,optedOut:true,worked:true,dj:true,calm:true,connected:true});
 const immersive=await run(async()=>{
   const track=tracks()[0];
   await playTrack(track);
   const nativeFullscreen=stage.requestFullscreen;
   stage.requestFullscreen=undefined;
   $('fullscreen').click();
   stage.requestFullscreen=nativeFullscreen;
   stage.dispatchEvent(new Event('pointerdown'));
   const control=stage.querySelector('.stage-display-mode');
   const select=value=>{control.value=value;control.dispatchEvent(new Event('change'));};
   select('cinema');
   for(let i=0;i<60&&!stage.hasAttribute('data-idle');i++)await new Promise(resolve=>setTimeout(resolve,100));
   const idle=stage.hasAttribute('data-idle');
   stage.dispatchEvent(new Event('pointermove'));
   const awake=!stage.hasAttribute('data-idle');
   const queueButton=stage.querySelector('[aria-controls=immersive-queue]');
   queue.push(track.id);renderQueue();queueButton.click();
   const queueVisible=!$('immersive-queue').hidden&&$('immersive-queue').textContent.includes(track.title);
   queueButton.click();queue.length=0;renderQueue();
   select('vinyl');
   settings.motion=true;
   document.documentElement.dataset.motion='true';
   if(audio.paused)await resumePlayback();
   await new Promise(resolve=>setTimeout(resolve,30));
   const spinning=stage.dataset.playing==='true'&&getComputedStyle($('stage-cover')).animationName==='immersive-vinyl';
   const state={data:{...stage.dataset},paused:audio.paused,hidden:document.hidden,
     animation:getComputedStyle($('stage-cover')).animationName,prefersReduced:matchMedia('(prefers-reduced-motion: reduce)').matches};
   pausePlayback();
   const paused=stage.dataset.playing==='false'&&getComputedStyle($('stage-cover')).animationPlayState==='paused';
   select('ambient');
   const ambient=getComputedStyle(stage.querySelector('.immersive-ambient')).display!=='none'&&$('audio-visualizer').hidden;
   const clock=[...stage.querySelectorAll('.immersive-toggle')].find(item=>item.textContent==='Horloge');
   clock.click();
   const ticking=Boolean(stage.querySelector('.immersive-clock').textContent);
   select('audiophile');
   const details=stage.querySelector('.immersive-technical');
   for(let i=0;i<60&&!details.textContent.includes('kHz');i++)await new Promise(resolve=>setTimeout(resolve,50));
   const source=!details.hidden&&details.textContent.includes('8 kHz');
   $('stage-close').click();
   return {idle,awake,queueVisible,spinning,paused,ambient,ticking,source,closed:!stage.open,state};
 });
 const {state:immersiveState,...immersiveChecks}=immersive;
 assert.deepEqual(immersiveChecks,{idle:true,awake:true,queueVisible:true,spinning:true,paused:true,ambient:true,ticking:true,source:true,closed:true},
   JSON.stringify(immersiveState));
 const editing=await run(async()=>{
   const track=tracks()[0], dialog=$('lyrics-dialog');
   dialog.showModal();
   $('lyrics-options').hidden=false;
   const editor=dialog.querySelector('.lyric-editor');
   editor.open=true;
   editor.dispatchEvent(new Event('toggle'));
   await new Promise(resolve=>setTimeout(resolve,150));
   const file=editor.querySelector('input[type=file]'), area=editor.querySelector('textarea');
   const draft=new DataTransfer();
   draft.items.add(new File(['[00:00.10]Texte original fourni pour le test'], 'fixture.lrc'));
   file.files=draft.files;file.dispatchEvent(new Event('change'));
   for(let i=0;i<30&&!area.value;i++)await new Promise(resolve=>setTimeout(resolve,30));
   const getButton=title=>[...editor.querySelectorAll('button')].find(item=>item.textContent===title);
   const imported=area.value.startsWith('[00:00.10]');
   getButton('Retarder de 250 ms').click();
   const shifted=area.value.startsWith('[offset:-250]');
   getButton('Annuler').click();
   const undone=!area.value.includes('[offset:');
   getButton('Rétablir').click();
   const redone=area.value.startsWith('[offset:-250]');
   getButton('Enregistrer sur cet appareil').click();
   let saved;
   for(let i=0;i<30&&!saved;i++){
     saved=await storage('readonly',store=>store.get(track.id),'lyrics');
     if(!saved)await new Promise(resolve=>setTimeout(resolve,30));
   }
   dialog.close();
   return {imported,shifted,undone,redone,saved:saved===area.value};
 });
 assert.deepEqual(editing,{imported:true,shifted:true,undone:true,redone:true,saved:true});
 const groupPages=await run(()=>{
   const original=catalogue, first=tracks()[0];
   catalogue=[
     {...first,id:'disc-two',title:'Deuxième disque',album:'Album double',albumArtist:'Duo',artist:'Duo',artists:['Duo','Invité'],genre:'Jazz',discNumber:2,trackNumber:1,year:2024},
     {...first,id:'disc-one',title:'Premier disque',album:'Album double',albumArtist:'Duo',artist:'Duo',artists:['Duo'],genre:'Jazz',discNumber:1,trackNumber:4,year:2024},
     {...first,id:'jazz-extra',title:'Autre album',album:'Clair',artist:'Trio',artists:['Trio'],genre:'Jazz'}
   ];
   const groups=window.spicifyNavigation;
   const album=groups.groups('albums',catalogue).find(item=>item.name==='Album double');
   groups.open('albums',album);
   const ordered=available().map(item=>item.id).join(',')==='disc-one,disc-two';
   const discs=$('group-details').textContent.includes('Lire le disque 2');
   const year=$('group-details').textContent.includes('2024');
   groups.open('artists',groups.groups('artists',catalogue).find(item=>item.name==='Duo'));
   const details=$('group-details').textContent;
   const credits=details.includes('Crédits en commun')&&details.includes('Invité');
   const related=details.includes('Artistes aux genres proches')&&details.includes('Trio');
   catalogue=original;view='all';groupSelection=null;render();
   return {ordered,discs,year,credits,related};
 });
 assert.deepEqual(groupPages,{ordered:true,discs:true,year:true,credits:true,related:true});
 const administrator=await run(async()=>{
   const loaded=()=>Boolean(document.querySelector('script[src^="./library-manager.js?"]'));
   const deferred=!loaded();
   $('manage-library').click();
   let tab;
   for(let i=0;i<60;i++){
     tab=$('library-tabs').querySelector('[data-section=cloud]');
     if(tab&&!$('library-manager-body').hidden)break;
     await new Promise(resolve=>setTimeout(resolve,30));
   }
   tab?.click();
   const chart=document.querySelector('.library-cloud-metrics');
   for(let i=0;i<60&&!chart?.childElementCount;i++)await new Promise(resolve=>setTimeout(resolve,30));
   const count=chart?.textContent.includes('Titres du catalogue');
   $('library-manager').close();
   return {deferred,loaded:loaded(),count};
 });
 assert.deepEqual(administrator,{deferred:true,loaded:true,count:true});
 const ultimate=await run(async()=>{
   const launch=$('open-ultimate-control'), panel=document.querySelector('.ultimate-panel');
   launch.click();
   const volume=panel.querySelector('input[type=range]');
   volume.value='.42';volume.dispatchEvent(new Event('input'));
   const changedVolume=settings.volume===.42;
   const eq=panel.querySelector('input[type=checkbox]');
   const before=Boolean(settings.eqEnabled);eq.click();
   const changedEq=Boolean(settings.eqEnabled)!==before;
   eq.click();panel.close();
   [...document.querySelectorAll('[data-settings-id="support"] button')].find(item=>item.textContent==='Premiers pas').click();
   [...panel.querySelectorAll('button')].find(item=>item.textContent==='Suivant').click();
   const next=panel.textContent.includes('Thème et disposition');
   [...panel.querySelectorAll('button')].find(item=>item.textContent==='Passer').click();
   const dismissed=read('ultimate-tour-seen',false);
   window.spicifyUltimate.open('help');
   const filter=panel.querySelector('input[type=search]');
   filter.value='sauvegardes';filter.dispatchEvent(new Event('input'));
   const help=[...panel.querySelectorAll('article h3')].some(item=>item.textContent==='Sauvegardes et mises à jour');
   const firstSearch=panel.querySelector('article button');
   firstSearch.click();
   const settingsSection=[...$('settings-nav').children].find(item=>item.textContent==='Stockage');
   const storage=$('settings-dialog').open&&settingsSection?.getAttribute('aria-pressed')==='true';
   const diagnostics=Boolean($('settings-dialog').querySelector('[data-settings-id=diagnostics]'));
   $('settings-dialog').close();
   const about=await fetch('./about.html').then(result=>result.text());
   const landing=about.includes('Ta musique, à ta façon.')&&!about.includes('library-manager');
   $('open-intelligence').click();document.querySelector('[data-intelligence=insights]').click();
   const saveJson=window.spicifyBackup.saveJson;
   let listeningReport;
   window.spicifyBackup.saveJson=(_name,data)=>{listeningReport=data;};
   [...$('intelligence-content').querySelectorAll('button')].find(item=>item.textContent==='Exporter cette période').click();
   window.spicifyBackup.saveJson=saveJson;
   const exported=listeningReport?.format==='spicify-listening-report'&&listeningReport.titles.length>0;
   $('close-intelligence').click();
   const network=window.fetch;
   window.fetch=(url,...options)=>url==='/api/health'?Promise.reject(new TypeError('Fixture offline')):network(url,...options);
   await checkPrivateSession();
   const prompted=!$('reconnect-entry').hidden;
   window.fetch=network;
   await $('reconnect-entry').onclick();
   const retry=prompted&&$('reconnect-entry').hidden&&document.body.classList.contains('authenticated');
   return {changedVolume,changedEq,next,dismissed,help,storage,diagnostics,landing,exported,retry};
 });
 assert.deepEqual(ultimate,{changedVolume:true,changedEq:true,next:true,dismissed:true,help:true,storage:true,diagnostics:true,landing:true,exported:true,retry:true});
 assert.deepEqual(errors,[]);
 console.log({desktop:layout,mobile:result,profiles,visual,controls,cover,details,sizes,largeLibrary,pauseResume:50,pwaCache:cached});
})().catch(error=>{console.error(error,log);process.exitCode=1;}).finally(()=>{ws?.close();edge?.kill();server.stdin.end();setTimeout(()=>server.kill(),1000).unref();});
