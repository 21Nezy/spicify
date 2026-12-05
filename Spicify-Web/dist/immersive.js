(()=>{
  const copy=(fr,en)=>uiLanguage==='en'?en:fr;
  const stage=$('player-stage');
  const cover=$('stage-cover');
  const player=stage.querySelector('.stage-player');
  const toolbar=stage.querySelector('.stage-toolbar');
  const prefersQuiet=matchMedia('(prefers-reduced-motion: reduce)');
  const prefs={words:true,clock:false,oled:false,...read('immersive-display',{})};
  let idleTimer,clockTimer,qualityRequest=0,lastTrackId=null;
  let queueOpen=false;
  function button(label,action){
    const node=element('button','immersive-toggle',label);
    node.type='button';node.onclick=action;return node;
  }
  const clock=element('time','immersive-clock','');
  clock.hidden=true;
  const options=element('div','immersive-options','');
  const backdropDecoration=element('div','immersive-ambient','');
  backdropDecoration.setAttribute('aria-hidden','true');
  stage.prepend(backdropDecoration);
  const record=element('div','immersive-record','');
  cover.before(record);
  record.append(cover);
  const ring=element('span','immersive-record-ring','');
  ring.setAttribute('aria-hidden','true');
  record.append(ring);
  const quality=element('p','immersive-quality','');
  const technical=element('dl','immersive-technical','');
  technical.hidden=true;
  $('stage-artist').after(quality,technical,clock);
  const upcoming=element('section','immersive-queue','');
  const upcomingHeading=element('h3','',copy('File d’attente','Queue'));
  upcomingHeading.id='immersive-queue-title';
  upcoming.id='immersive-queue';
  upcoming.setAttribute('aria-labelledby',upcomingHeading.id);
  const items=element('ol','','');
  upcoming.append(upcomingHeading,items);
  stage.append(upcoming);
  const queueControl=button(copy('File d’attente','Queue'),()=>{
    queueOpen=!queueOpen;renderQueue();wake();
  });
  queueControl.setAttribute('aria-controls',upcoming.id);
  const wordsControl=button(copy('Paroles','Lyrics'),()=>{
    prefs.words=!prefs.words;save('immersive-display',prefs);updateModes();
  });
  const oledControl=button('OLED',()=>{
    prefs.oled=!prefs.oled;save('immersive-display',prefs);updateModes();
  });
  const clockControl=button(copy('Horloge','Clock'),()=>{
    prefs.clock=!prefs.clock;save('immersive-display',prefs);updateModes();
  });
  options.append(wordsControl,queueControl,clockControl,oledControl);
  toolbar.after(options);
  function wake(){
    delete stage.dataset.idle;
    clearTimeout(idleTimer);
    if(!stage.open||!['cinema','ambient'].includes(stage.dataset.mode)||queueOpen)return;
    idleTimer=setTimeout(()=>{
      if(stage.open&&['cinema','ambient'].includes(stage.dataset.mode)&&!queueOpen)stage.dataset.idle='true';
    },3200);
  }
  for(const name of ['pointermove','pointerdown','keydown','focusin'])stage.addEventListener(name,wake,{passive:true});
  let touchStart=null;
  record.addEventListener('touchstart',event=>{
    if(document.body.classList.contains('phone-ui'))return;
    const point=event.touches[0];
    touchStart=event.touches.length===1?{x:point.clientX,y:point.clientY}:null;
  },{passive:true});
  record.addEventListener('touchcancel',()=>{touchStart=null;},{passive:true});
  record.addEventListener('touchend',event=>{
    if(!touchStart||!stage.open)return;
    const start=touchStart,point=event.changedTouches[0];touchStart=null;
    if(!point)return;
    const dx=point.clientX-start.x,dy=point.clientY-start.y;
    if(dy>85&&dy>Math.abs(dx)*1.6&&stage.scrollTop<=8)stage.close();
    else if(Math.abs(dx)>95&&Math.abs(dx)>Math.abs(dy)*1.8)$(dx<0?'stage-next':'stage-prev').click();
  },{passive:true});
  function updateClock(){
    const now=new Date();
    clock.dateTime=now.toISOString();
    clock.textContent=now.toLocaleTimeString(uiLanguage,{hour:'numeric',minute:'2-digit'});
  }
  function updateModes(){
    const ambient=stage.dataset.mode==='ambient';
    stage.dataset.words=String(prefs.words);
    stage.dataset.oled=String(ambient&&prefs.oled);
    stage.dataset.offscreen=String(document.hidden);
    clockControl.hidden=oledControl.hidden=!ambient;
    clock.hidden=!stage.open||!ambient||!prefs.clock||prefs.oled;
    technical.hidden=stage.dataset.mode!=='audiophile';
    wordsControl.hidden=ambient;
    wordsControl.setAttribute('aria-pressed',String(prefs.words));
    clockControl.setAttribute('aria-pressed',String(prefs.clock));
    oledControl.setAttribute('aria-pressed',String(prefs.oled));
    clearInterval(clockTimer);
    if(!clock.hidden){
      updateClock();
      if(!document.hidden)clockTimer=setInterval(updateClock,15000);
    }
    wake();
  }
  function updatePlaying(){
    stage.dataset.playing=String(stage.open&&playbackIsActive());
  }
  function renderQueue(){
    queueControl.setAttribute('aria-expanded',String(queueOpen));
    upcoming.hidden=!queueOpen;
    if(!queueOpen)return;
    const entries=new Map(tracks().map(track=>[track.id,track]));
    items.replaceChildren(...queue.slice(0,20).map(id=>{
      const track=entries.get(id);
      return element('li','',track?[track.title,track.artist].filter(Boolean).join(' · '):copy('Titre indisponible','Track unavailable'));
    }));
    if(!items.childElementCount)items.append(element('li','',copy('La file est vide.','The queue is empty.')));
  }
  async function renderQuality(){
    const request=++qualityRequest;
    const track=deckTrack.get(audio)||tracks().find(item=>item.id===current);
    quality.textContent='';
    technical.replaceChildren();
    if(!stage.open||!track)return;
    if(lastTrackId!==track.id){
      lastTrackId=track.id;
      if(settings.motion&&!prefersQuiet.matches)record.animate([{opacity:.55,transform:'scale(.985)'},{opacity:1,transform:'scale(1)'}],
        {duration:360,easing:'ease-out'});
    }
    const info=await soundEngine.details(track);
    if(request!==qualityRequest||!stage.open)return;
    const rate=info.sampleRate?number(info.sampleRate/1000)+' kHz':null;
    const bitrate=info.bitrate?Math.round(info.bitrate/1000)+' kb/s':null;
    const format=info.format||null;
    quality.textContent=[format,rate,bitrate].filter(Boolean).join(' · ')||copy('Informations audio indisponibles','Audio details unavailable');
    const status=enabled=>enabled?copy('Activé','On'):copy('Désactivé','Off');
    const values=[
      [copy('Format du flux','Stream format'),format],
      ['Codec',info.codec],[copy('Débit','Bitrate'),bitrate],
      [copy('Échantillonnage','Sample rate'),rate],
      [copy('Profondeur','Bit depth'),info.bits?info.bits+' bits':null],
      [copy('Canaux','Channels'),info.channels],
      [copy('Sonie intégrée du fichier','File integrated loudness'),Number.isFinite(info.integratedLoudness)?number(info.integratedLoudness)+' LUFS':null],
      [copy('Traitement du lecteur','Player processing'),audioDirectMode()?copy('Lecture directe','Direct playback'):copy('Moteur audio','Audio engine')],
      [copy('Normalisation réglée','Normalization setting'),status(settings.volumeLeveling)],
      [copy('Égaliseur réglé','Equalizer setting'),status(settings.eqEnabled||settings.parametricEnabled)],
      [copy('Fréquence du moteur','Engine sample rate'),soundEngine.context?.sampleRate?number(soundEngine.context.sampleRate/1000)+' kHz':null]
    ];
    for(const [label,value] of values)if(value)technical.append(element('dt','',label),element('dd','',value));
  }
  const number=value=>new Intl.NumberFormat(uiLanguage,{maximumFractionDigits:2}).format(value);
  $('fullscreen').addEventListener('click',()=>{updateModes();updatePlaying();renderQueue();void renderQuality();});
  window.addEventListener('spicify:stage-mode',()=>{
    updateModes();updatePlaying();
    if(stage.dataset.mode==='audiophile')void renderQuality();
  });
  window.addEventListener('spicify:lyrics-track',()=>{if(stage.open)void renderQuality();});
  window.addEventListener('spicify:queue-update',()=>{if(stage.open)renderQueue();});
  window.addEventListener('spicify:mini-update',updatePlaying);
  document.addEventListener('visibilitychange',()=>{updateModes();updatePlaying();});
  stage.addEventListener('close',()=>{qualityRequest++;lastTrackId=null;queueOpen=false;renderQueue();updateModes();updatePlaying();});
  updateModes();renderQueue();
  window.dispatchEvent(new Event('spicify:immersive-ready'));
})();
