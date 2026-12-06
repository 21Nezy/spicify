const fs=require('fs'),path=require('path'),{spawn}=require('child_process');
const root=path.resolve(process.env.SPICIFY_MOBILE_TEST_ROOT||path.join(__dirname,'..')), scratch=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'spicify-studio-ui-'));
const music=path.join(scratch,'music');fs.mkdirSync(music);
const wav=Buffer.alloc(160044);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
for(let i=44;i<wav.length;i+=2)wav.writeInt16LE(Math.round(10000*Math.sin((i-44)*Math.PI*440/8000)),i);fs.writeFileSync(path.join(music,'Test.wav'),wav);for(let n=0;n<16;n++)fs.writeFileSync(path.join(music,'Signal '+n+'.wav'),wav);fs.writeFileSync(path.join(music,'Test.lrc'),'[00:00.00]Première ligne de test\n[00:02.00]Deuxième ligne de test');
const server=spawn(process.execPath,['src/server.js'],{cwd:path.join(root,'server'),env:{...process.env,PORT:'0',DATA_DIR:path.join(scratch,'data'),MUSIC_DIR:music,AUTO_SCAN:'false',SPICIFY_DESKTOP:'1',SPICIFY_OPEN_BROWSER:'0'},stdio:['pipe','pipe','pipe']});
let edge;let ws;let log='';const pause=ms=>new Promise(r=>setTimeout(r,ms));
server.stderr.on('data',b=>log+=b);server.stdout.on('data',b=>log+=b);
(async()=>{for(let i=0;i<180&&!log.includes('Bibliothèque analysée');i++)await pause(100);const url=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];if(!url)throw Error(log||'Le serveur de test ne répond pas');
 const edgeDir=path.join(scratch,'edge'),portFile=path.join(edgeDir,'DevToolsActivePort');
 edge=spawn(process.env.SPICIFY_TEST_BROWSER||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--disable-gpu','--disable-extensions','--no-first-run','--remote-debugging-port=0','--user-data-dir='+edgeDir,'about:blank'],{stdio:'ignore',windowsHide:true});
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
 let id=0;const m=new Map();const errors=[];const workerErrors=[];ws.onmessage=({data})=>{const p=JSON.parse(data);if(p.id){m.get(p.id)?.(p);m.delete(p.id);}if(p.method==='Runtime.exceptionThrown'){const d=p.params.exceptionDetails;errors.push(d.exception?.description||d.text);}if(p.method==='ServiceWorker.workerErrorReported')workerErrors.push(p.params.errorMessage.errorMessage);};
 const send=(method,params={})=>new Promise(resolve=>{m.set(++id,resolve);ws.send(JSON.stringify({id,method,params}));});
 const ev=async expression=>(await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true})).result;
 await send('Runtime.enable');await send('ServiceWorker.enable');await send('Page.bringToFront');await send('Page.navigate',{url});
 for(let i=0;i<70;i++){await pause(100);if((await ev("document.body?.classList.contains('authenticated')")).result?.value)break;}
 const assert=require('node:assert/strict');
 const run=async fn=>{
   const result=await ev('('+fn+')()');
   if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description);
   return result.result.value;
 };
 async function size(width,height){
   await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
   await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
   await pause(120);
 }
 async function screenshot(name){
   const folder=process.env.SPICIFY_MOBILE_SCREENSHOTS;
   if(!folder)return;
   fs.mkdirSync(folder,{recursive:true});
   const result=await send('Page.captureScreenshot',{format:'png'});
   fs.writeFileSync(path.join(folder,name+'.png'),Buffer.from(result.result.data,'base64'));
 }
 await size(390,844);
 await run(async()=>{
   for(let i=0;i<60&&!tracks().length;i++)await new Promise(resolve=>setTimeout(resolve,75));
   if(!tracks().length)throw Error('Missing fixture catalogue');
 });
 if(process.env.SPICIFY_TEST_FOUNDATION){
   const before=process.env.SPICIFY_TEST_FOUNDATION==='before';
   await send('Emulation.setTouchEmulationEnabled',{enabled:false});
   await send('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
   await pause(180);
   const originalWidth=await run(()=>{
     const fixture=tracks()[0];
     const grid=element('div','discovery-grid','');
     const card=element('button','discovery-card','');
     const image=new Image();image.src='./spicify-black-512.png';image.alt='';
     card.append(image,element('strong','track-title',fixture.title));grid.append(card);
     $('home-discovery').replaceChildren(grid);
     grid.scrollIntoView();
     return image.getBoundingClientRect().width;
   });
   assert.ok(before?originalWidth>400:originalWidth<=180,`Single cover width: ${originalWidth}`);
   await screenshot(before?'avant-accueil':'apres-accueil');
   await size(390,844);
   const mobile=await run(()=>{
     const bar=document.querySelector('.phone-mini');
     const navigation=document.querySelector('.mobile-navigation');
     const initial=bar.getBoundingClientRect().height;
     const neutralBottom=navigation.getBoundingClientRect().bottom;
     const track=tracks()[0];
     lastPosition={id:track.id,seconds:4};
     render();
     return {initial,neutralBottom,viewport:innerHeight,height:bar.getBoundingClientRect().height,
       title:bar.querySelector('strong').textContent,expected:track.title,paused:audio.paused,progress:bar.querySelector('progress').value};
   });
   assert.equal(mobile.initial,0);
   assert.ok(Math.abs(mobile.neutralBottom-mobile.viewport)<2,JSON.stringify(mobile));
   assert.equal(mobile.paused,true);
   if(!before){
     assert.ok(mobile.height>0&&mobile.progress>0,JSON.stringify(mobile));
     assert.equal(mobile.title,mobile.expected);
   }
   await screenshot(before?'avant-mini':'apres-mini');
   console.log(JSON.stringify({originalWidth,mobile}));
   assert.deepEqual(errors,[]);
   return;
 }
 if(process.env.SPICIFY_TEST_WEB_DESIGN==='1'){
   await send('Emulation.setTouchEmulationEnabled',{enabled:false});
   for(const [width,height] of [[1280,720],[1920,1080]]){
     await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
     await pause(180);
     const layout=await run(()=>{
       const box=node=>node.getBoundingClientRect();
       const footer=document.querySelector('footer');
       const play=box($('play'));
       const head=box(document.querySelector('.collection-head'));
       const tools=document.querySelector('.desktop-player-menu');
       $('install').focus({preventScroll:true});
       const install=$('install').getClientRects().length>0;
       const center=Math.abs(play.x+play.width/2-innerWidth/2)<2;
       const compact=head.height<130;
       const shortcuts=!footer.querySelector('#open-connect,#open-lyrics')&&!$('playing-favorite').getClientRects().length;
       const quick=document.querySelector('.desktop-quick');
       const filters=box($('smart-search-open')).width>0;
       const commands=tools.querySelectorAll('button').length;
       return {install,center,compact,shortcuts,quick:!quick.hidden,filters,commands};
     });
     assert.deepEqual(layout,{install:true,center:true,compact:true,shortcuts:true,quick:true,filters:true,commands:3});
     await screenshot('desktop-design-'+width);
   }
   await size(390,844);
   assert.equal(await run(()=>document.body.classList.contains('phone-ui')&&!document.body.classList.contains('web-desktop')),true);
 }
 if(process.env.SPICIFY_TEST_RECAP==='1'){
   for(const [width,height] of [[390,844],[1280,840]]){
     await size(width,height);
     const result=await run(()=>{
       const now=new Date();
       const day=[now.getFullYear(),now.getMonth()+1,now.getDate()].map(value=>String(value).padStart(2,'0')).join('-');
       save('recap-days',{[day]:{a:{title:'Signal A',artist:'Test',plays:2,duration:180},b:{title:'Signal B',artist:'Test',plays:1,duration:60}}});
       $('open-recap').click();
       const panel=$('recap'),chart=panel.querySelector('.recap-chart');
       const summary=[...panel.querySelectorAll('.recap-metric strong')].map(node=>node.textContent);
       const total=$('recap-time').textContent;
       const data=[...chart.querySelectorAll('.recap-bar')].some(bar=>bar.style.getPropertyValue('--recap-height')==='100%');
       const fit=panel.scrollWidth<=panel.clientWidth+1;
       const period=$('recap-period');period.value='year';period.dispatchEvent(new Event('change'));
       const year=chart.children.length===now.getMonth()+1;
       panel.close();
       return {summary,total,data,fit,year};
     });
     assert.deepEqual(result,{summary:['3','2'],total:'4 min',data:true,fit:true,year:true});
   }
   assert.deepEqual(errors,[]);
   console.log('Récap, totaux réels, graphique et changement de période vérifiés sur mobile et PC.');
   return;
 }
 if(process.env.SPICIFY_TEST_MENU_DELAY==='1'){
   await send('Emulation.setTouchEmulationEnabled',{enabled:false});
   await send('Emulation.setDeviceMetricsOverride',{width:1280,height:840,deviceScaleFactor:1,mobile:false});
   await pause(150);
   const result=await run(async()=>{
     document.querySelector('[data-view=all]').click();
     const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
     for(let turn=0;turn<20&&!document.querySelector('.track-more');turn++)await wait(50);
     const button=document.querySelector('.track-more'),menu=$('track-action-menu');
     const open=()=>menu.matches(':popover-open');
     const enter=()=>button.dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}));
     const leave=()=>button.dispatchEvent(new PointerEvent('pointerleave',{pointerType:'mouse'}));
     enter();await wait(400);const noImmediateHover=!open();leave();
     enter();await wait(2600);const waited=!open();await wait(600);const opened=open();
     const animated=getComputedStyle(menu).animationName==='spicify-track-menu-in';
     menu.hidePopover();leave();button.click();const immediateClick=open();menu.hidePopover();
     return {noImmediateHover,waited,opened,animated,immediateClick,hidden:document.querySelector('[data-view=local]').getClientRects().length===0};
   });
   assert.deepEqual(result,{noImmediateHover:true,waited:true,opened:true,animated:true,immediateClick:true,hidden:true});
   assert.deepEqual(errors,[]);
   console.log('Menu animé après trois secondes au survol et immédiatement au clic.');
   return;
 }
 if(process.env.SPICIFY_TEST_FILE_DOWNLOAD==='1'){
   const folder=path.join(scratch,'downloads');fs.mkdirSync(folder);
   const permission=await send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:folder});
   assert.equal(permission.error,undefined);
   await run(async()=>{
     if(!await playTrack(tracks().find(item=>item.title==='Test')))throw Error('Playback failed');
     $('fullscreen').click();
     const button=[...document.querySelectorAll('.phone-stage-actions button')].find(item=>item.textContent==='Télécharger le son');
     if(!button)throw Error('Missing download button');
     button.click();
   });
   let downloaded;
   for(let i=0;i<100&&!downloaded;i++){
     downloaded=fs.readdirSync(folder).find(name=>name.endsWith('Test.wav'));
     if(!downloaded)await pause(100);
   }
   assert.ok(downloaded,'A named WAV file must be written to Downloads');
   assert.deepEqual(fs.readFileSync(path.join(folder,downloaded)),wav);
   assert.deepEqual(errors,[]);
   console.log('Fichier WAV téléchargé sur disque et comparé octet par octet.');
   return;
 }
 if(process.env.SPICIFY_TEST_CONNECT_ONLY==='1'){
   for(const [width,height] of [[320,568],[390,844],[1280,840]]){
     await size(width,height);
     const layout=await run(()=>{
       $('settings').click();
       const tabs=[...$('settings-nav').querySelectorAll('button')];
       tabs.find(item=>item.textContent==='Audio et lecture').click();
       const volumeVisible=$('settings-volume').getClientRects().length>0;
       if([...document.querySelectorAll('.source-quality-select')].some(select=>select.options.length!==7||[...select.options].some(option=>option.disabled)))throw Error('Missing audio preferences');
       const categories=tabs.map(item=>item.textContent);
       const search=$('settings-search');search.value='sécurité';search.dispatchEvent(new Event('input'));
       const result=[...document.querySelectorAll('.settings-category:not([hidden]) h3')].some(item=>item.textContent==='Sécurité');
       $('settings-dialog').close();
       $('open-connect').click();
       const panel=$('connect-dialog'),opts=panel.querySelector('.connect-device-settings');
       $('connect-tab-register').click();
       const register=!$('connect-register-fields').hidden&&!$('connect-register-fields').disabled&&$('connect-forgot').hidden;
       const bounds=panel.getBoundingClientRect();
       const fits=bounds.right<=innerWidth+.5&&panel.scrollWidth<=panel.clientWidth+1&&$('connect-tab-register').getBoundingClientRect().height<=52;
       $('connect-tab-login').click();
       const login=$('connect-register-fields').disabled&&!$('connect-forgot').hidden;
       const advanced=!opts.open&&$('connect-device-name').getClientRects().length===0;
       const hidden=[...document.querySelectorAll('.side [data-view=albums],.side [data-view=artists]')].every(item=>item.getClientRects().length===0);
       panel.close();
       return {volumeVisible,categories,result,register,fits,login,advanced,hidden};
     });
     assert.deepEqual(layout,{volumeVisible:true,categories:['Compte','Interface','Audio et lecture','Stockage','Autres réglages','À propos'],result:true,register:true,fits:true,login:true,advanced:true,hidden:true});
   }
   assert.deepEqual(errors,[]);
   console.log('Connect, six catégories, recherche de réglages et navigation vérifiés sur trois tailles.');
   return;
 }
 const baseline=Boolean(process.env.SPICIFY_MOBILE_TEST_ROOT);
 const suffix=baseline?'avant':'apres';
 await screenshot('accueil-'+suffix);
 await run(async()=>{
   if(!await playTrack(tracks().find(item=>item.title==='Test')))throw Error('Playback failed');
   if(typeof configureFavoriteButton==='function'&&document.querySelector('.phone-favorite')){
     const favorite=document.querySelector('.phone-favorite');
     favorite.click();if(!favorites.has(current)||favorite.textContent!=='♥')throw Error('Mobile favorite was not saved');
     favorite.click();if(favorites.has(current)||favorite.textContent!=='♡')throw Error('Mobile favorite was not removed');
   }
   $('fullscreen').click();
 });
 await pause(350);
 await screenshot('lecteur-'+suffix);
 if(!baseline){
   for(const [width,height] of [[320,568],[360,800],[390,844],[430,932],[480,900],[768,1024],[844,390]]){
     await size(width,height);
     const bounds=await run(()=>{
       const stage=$('player-stage').getBoundingClientRect();
       const buttons=[...document.querySelectorAll('.phone-stage-actions button,#stage-play,#stage-prev,#stage-next')].map(button=>button.getBoundingClientRect());
       return {horizontal:stage.right<=innerWidth+.5&&document.documentElement.scrollWidth<=innerWidth,
         actions:buttons.every(button=>!button.width||button.right<=innerWidth+1&&button.height>=44)};
     });
     assert.ok(bounds.horizontal&&bounds.actions,JSON.stringify({width,height,bounds}));
   }
   await size(390,844);
   const layout=await run(async()=>{
     const nap=()=>new Promise(resolve=>setTimeout(resolve,170));
     $('player-stage').close();await nap();
     const tab=id=>document.querySelector('[data-mobile-view='+id+']').click();
     tab('library');
     const collection=document.querySelector('.collection');
     const select=document.querySelector('.phone-library-layout');
     select.value='grid';select.dispatchEvent(new Event('change'));
     collection.scrollTop=180;await nap();
     const scroll=collection.scrollTop;
     tab('search');$('search').value='Test';$('search').dispatchEvent(new Event('input'));
     const match=[...$('tracks').querySelectorAll('.track-title')].some(item=>item.textContent==='Test');
     tab('library');await nap();
     const restored=collection.scrollTop===scroll&&scroll>0;
     tab('profile');
     const profile=document.querySelector('.phone-profile');
     const settingsButton=[...profile.querySelectorAll('button')].find(item=>item.textContent==='Paramètres');
     settingsButton.click();
     const settingsOpened=$('settings-dialog').open;
     const about=[...$('settings-nav').querySelectorAll('button')].find(item=>item.textContent==='À propos');
     about.click();
     const updates=document.querySelector('.settings-update');
     const [check,apply]=updates.querySelectorAll('button');
     const until=async condition=>{
       for(let turn=0;turn<40&&!condition();turn++)await new Promise(resolve=>setTimeout(resolve,40));
       if(!condition())throw Error('Mise à jour : '+updates.textContent);
     };
     await until(()=>!check.disabled);
     const currentVersion=apply.hidden&&updates.textContent.includes('Spicify est à jour');
     const fetchPage=window.fetch;
     window.fetch=(url,options)=>String(url).includes('spicify-update=1')
       ? Promise.resolve(new Response('<meta name="spicify-version" content="99.0.0">'))
       : fetchPage(url,options);
     check.click();
     await until(()=>!check.disabled);
     const newVersion=!apply.hidden&&updates.textContent.includes('99.0.0');
     window.fetch=(url,options)=>String(url).includes('spicify-update=1')?Promise.reject(Error('offline')):fetchPage(url,options);
     check.click();await until(()=>!check.disabled);
     const offline=apply.hidden&&updates.textContent.includes('Vérification indisponible');
     window.fetch=fetchPage;
     $('settings-dialog').close();await nap();
     tab('library');
     queue=tracks().slice(0,2).map(item=>item.id);
     const next=queue[1];$('queue-open').click();
     $('queue-items').querySelector('[aria-label="Descendre"]').click();
     const queueReordered=queue[0]===next;
     $('queue-dialog').close();await nap();
     const fixture=tracks().find(item=>item.title==='Test');
     const id='playlist-mobile-fixture';
     playlists.push({id,name:'Mix du soir',ids:[fixture.id],addedDates:{}},{id:'playlist-mobile-other',name:'Autre sélection',ids:[],addedDates:{}});
     renderPlaylists();
     const playlistsButton=[...document.querySelectorAll('.phone-filters button')].find(item=>item.textContent==='Playlists');
     playlistsButton.click();await nap();
     const playlistPicker=document.querySelector('.phone-playlist-search');
     playlistPicker.value='soir';playlistPicker.dispatchEvent(new Event('input'));
     const options=document.querySelectorAll('.phone-playlist-results button');
     const playlistSearch=options.length===1&&options[0].textContent==='Mix du soir'&&Boolean(options[0].querySelector('img'));
     options[0].click();await until(()=>view===id);
     const download=$('playlist-tools').querySelector('.phone-playlist-download');
     settings.sourceQuality.download='mp3320';
     let triedVariant=false;
     window.fetch=(url,options)=>{
       if(String(url).includes('quality=mp3320')){triedVariant=true;return Promise.resolve(new Response(null,{status:404}));}
       return fetchPage(url,options);
     };
     download.click();
     await until(()=>personal.some(item=>item.id==='offline-'+fixture.id));
     window.fetch=fetchPage;
     const playlistDownload=download.hidden&&triedVariant;
     window.fetch=(url,options)=>String(url).startsWith('/api/admin/library/session')
       ? Promise.resolve(Response.json({authorized:false,cloud:true})) : fetchPage(url,options);
     tab('profile');
     await nap();
     const visitorAccess=$('manage-library').hidden&&!document.querySelector('[data-view=online]')&&
       ![...document.querySelectorAll('.phone-profile-links button')].some(item=>item.textContent==='Mettre des musiques en ligne');
     window.fetch=(url,options)=>String(url).startsWith('/api/admin/library/session')
       ? Promise.resolve(Response.json({authorized:true,cloud:true})) : fetchPage(url,options);
     tab('profile');
     await until(()=>[...document.querySelectorAll('.phone-profile-links button')].some(item=>item.textContent==='Mettre des musiques en ligne'));
     window.fetch=fetchPage;
     $('fullscreen').click();
     await nap();
     document.querySelector('.phone-stage-actions button:last-child').click();
     const playerMenu=[...document.querySelectorAll('dialog[open].phone-sheet button')].some(item=>item.textContent==='Ajouter à une playlist');
     document.querySelector('dialog[open].phone-sheet').close();await nap();
     $('player-stage').close();await nap();
     return {match,restored,settingsOpened,currentVersion,newVersion,offline,queueReordered,playlistSearch,playlistDownload,visitorAccess,playerMenu,grid:collection.dataset.phoneLayout==='grid'&&read('phone-library-layout',null)==='grid',
       tabs:[...document.querySelectorAll('.mobile-navigation button')].map(item=>item.dataset.mobileView)};
   });
   assert.deepEqual(layout,{match:true,restored:true,settingsOpened:true,currentVersion:true,newVersion:true,offline:true,queueReordered:true,playlistSearch:true,playlistDownload:true,visitorAccess:true,playerMenu:true,grid:true,tabs:['home','search','library','profile']});
   await screenshot('profil-apres');
   const installGuide=await run(async()=>{
     const installer=[...document.querySelectorAll('.phone-profile-links button')].find(item=>item.textContent==='Installer l’appli');
     installer.click();
     const guide=$('guide');
     await Promise.race([navigator.serviceWorker.ready,new Promise(resolve=>setTimeout(resolve,20000))]);
     for(let turn=0;turn<30&&!navigator.serviceWorker.controller;turn++)await new Promise(resolve=>setTimeout(resolve,80));
     if(!navigator.serviceWorker.controller){
       const registrations=await navigator.serviceWorker.getRegistrations();
       throw Error($('offline-install-status').textContent+' '+JSON.stringify(registrations.map(registration=>({
         installing:registration.installing?.state,waiting:registration.waiting?.state,active:registration.active?.state
       }))));
     }
     const result={open:!guide.hidden,visible:guide.getBoundingClientRect().width>0,downloads:guide.textContent.includes('Téléchargements'),cached:Boolean(navigator.serviceWorker.controller)};
     $('close-guide').click();return result;
   });
   assert.deepEqual(installGuide,{open:true,visible:true,downloads:true,cached:true},workerErrors.join('\n')||undefined);
   await send('Network.enable');
   const offline=await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
   assert.equal(offline.error,undefined);
   for(const [width,height] of [[390,844],[1280,840]]){
     await size(width,height);
     await send('Page.navigate',{url});
     let ready=false;
     for(let turn=0;turn<90&&!ready;turn++){
       await pause(80);
       ready=(await ev("typeof personal!=='undefined'&&!navigator.onLine&&document.body?.classList.contains('authenticated')&&view==='local'&&personal.some(item=>item.title==='Test')")).result?.value;
     }
     assert.ok(ready,'Le lecteur hors ligne doit s’ouvrir à '+width+' px');
     assert.ok(await run(async()=>{
       const file=personal.find(item=>item.title==='Test');
       if(!await playTrack(file))return false;
       await new Promise(resolve=>setTimeout(resolve,350));
       const played=audio.src.startsWith('blob:')&&!audio.paused&&audio.currentTime>.1;
       pausePlayback();return played;
     }),'Le téléchargement doit pouvoir être lu sans connexion à '+width+' px');
   }
 }
 assert.deepEqual(errors,[]);
 console.log(baseline?'Captures du point de restauration terminées.':'Parcours mobiles vérifiés. Démarrage et lecture d’un téléchargement sans réseau vérifiés en formats téléphone et PC.');
})().catch(error=>{console.error(error,log);process.exitCode=1;}).finally(()=>{ws?.close();edge?.kill();server.stdin.end();setTimeout(()=>server.kill(),1000).unref();});
