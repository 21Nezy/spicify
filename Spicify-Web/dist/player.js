(() => {
  const fr=(f,e)=>uiLanguage==='en'?e:f;
  const paths={
    play:'M6 4l14 8-14 8z',pause:'M8 5v14m8-14v14',prev:'M19 5l-11 7 11 7zM5 5v14',next:'M5 5l11 7-11 7zM19 5v14',
    shuffle:'m18 14 4 4-4 4M2 18h2.5a5 5 0 0 0 4-2l7-9a5 5 0 0 1 4-2H22m-4-4 4 4-4 4M2 6h2.5a5 5 0 0 1 4 2l1 1m5 6 1 1.5a5 5 0 0 0 4 2H22',
    repeat:'m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3',
    list:'M4 6h16M4 12h16M4 18h10',mini:'M4 5h16v14H4zM13 13h5v4h-5z',full:'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4',
    panel:'M4 5h16v14H4zM15 5v14'
  };
  function icon(name){
    const node=document.createElementNS('http://www.w3.org/2000/svg','svg');
    for(const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))node.setAttribute(key,value);
    const shape=document.createElementNS(node.namespaceURI,'path');shape.setAttribute('d',paths[name]);node.append(shape);
    return node;
  }
  for(const name of ['shuffle','prev','play','next','repeat'])$(name).replaceChildren(icon(name));
  const lead=$('play');
  lead.append(icon('pause'));
  lead.classList.add('player-primary');
  const footer=document.querySelector('body > footer');
  const extras=element('div','player-extra','');
  function action(label,fn,graphic){
    const control=element('button','',graphic?'':label);
    control.type='button';control.title=label;control.setAttribute('aria-label',label);
    if(graphic)control.append(icon(graphic));
    control.onclick=fn;return control;
  }
  for(const [name,id,label] of [['list','queue-open','File d’attente'],['mini','mini-player','Mini-lecteur'],['full','fullscreen','Plein écran'],['panel','toggle-now','Panneau de lecture']]){
    extras.append(action(label,()=>$(id).click(),name));
  }
  footer.querySelector('.player-shortcuts').replaceChildren(extras);
  const report=element('section','playback-report','');
  report.hidden=true;
  const message=element('p','','');message.setAttribute('role','status');
  const details=element('details','','');details.append(element('summary','',fr('Diagnostic audio','Audio diagnostics')));
  const technical=element('pre','','');details.append(technical);
  const retry=action(fr('Réessayer','Retry'),()=>{
    if(!failedLoad)return;
    const {track,options,position}=failedLoad;
    playTrack(track,position,options);
  });
  report.append(message,retry,details);
  footer.append(report);
  const queueHeading=$('queue-items').previousElementSibling;
  const clear=action(fr('Vider la file','Clear queue'),()=>{queue.length=0;renderQueue();});
  const next=element('p','queue-up-next','');queueHeading.after(next,clear);
  let queueRender;
  let dragged=null;
  window.addEventListener('spicify:queue-update',()=>{
    clear.disabled=!queue.length;
    const target=nextTarget(1,true);
    next.textContent=target?fr('À suivre','Up next')+' · '+target.track.title:'';
    const rows=[...$('queue-items').querySelectorAll('li')];
    if(queueRender===rows[0])return;
    queueRender=rows[0];
    if(!queue.length)return;
    rows.forEach((row,index)=>{
      const track=tracks().find(item=>item.id===queue[index]);
      row.draggable=true;
      function move(source,to){
        if(source<0||source>=queue.length||to<0||to>=queue.length||source===to)return;
        queue.splice(to,0,queue.splice(source,1)[0]);renderQueue();
      }
      row.ondragstart=event=>{dragged=index;event.dataTransfer.setData('application/x-spicify-queue',String(index));};
      row.ondragend=()=>{dragged=null;};
      row.ondragover=event=>{if(dragged!==null)event.preventDefault();};
      row.ondrop=event=>{event.preventDefault();if(dragged!==null)move(dragged,index);dragged=null;};
      if(track)row.append(action(fr('Lire maintenant','Play now'),()=>{queue.splice(index,1);renderQueue();playTrack(track);}));
      if(index>0)row.append(action(fr('Monter','Move up'),()=>move(index,index-1)));
      if(index<rows.length-1)row.append(action(fr('Descendre','Move down'),()=>move(index,index+1)));
    });
  });
  const seekControls=['seek','stage-seek','lyrics-seek'];
  const seeking=new Set();
  for(const id of seekControls){
    const input=$(id);
    input.addEventListener('input',()=>{
      seeking.add(id);
      if(id==='seek'){
        $('elapsed').textContent=formatTime(Number(input.value));
        input.style.setProperty('--seek-progress',(Number(input.value)/Number(input.max)*100)+'%');
      }
      else $(id==='stage-seek'?'stage-time':'lyrics-time').textContent=formatTime(Number(input.value))+' / '+formatTime(audio.duration);
    });
    input.addEventListener('change',()=>{seeking.delete(id);seekFromSystem(Number(input.value));updateControls();});
    for(const event of ['pointercancel','blur'])input.addEventListener(event,()=>{if(seeking.delete(id))updateControls();});
  }
  const stage=$('player-stage');
  const stagePlayer=stage.querySelector('.stage-player');
  const stageTransport=element('div','stage-bottom','');
  const timeline=element('div','stage-timeline','');
  timeline.append($('stage-seek'),$('stage-time'));
  const transport=stagePlayer.querySelector('.transport');
  const shuffle=action('Lecture aléatoire',()=>$('shuffle').click(),'shuffle');
  const repeat=action('Répétition',()=>$('repeat').click(),'repeat');
  transport.prepend(shuffle);transport.append(repeat);
  const volume=element('input','','');volume.type='range';volume.min=0;volume.max=1;volume.step=.01;
  volume.setAttribute('aria-label','Volume');volume.oninput=()=>{$('volume').value=volume.value;$('volume').oninput();};
  stageTransport.append(transport,timeline,volume);
  stage.querySelector('.stage-content').append(stageTransport);
  const meta=element('p','stage-album','');
  const actions=element('div','stage-actions','');
  const favorite=action('Favori',()=>$('playing-favorite').click());
  const playlist=action('Ajouter à une playlist',()=>$('now-add-playlist').click());
  actions.append(favorite,playlist);$('stage-artist').after(meta,actions);
  const mode=element('select','stage-display-mode','');mode.setAttribute('aria-label','Mode plein écran');
  for(const [name,label] of [['split',fr('Pochette et paroles','Cover and lyrics')],['focus','Focus'],
    ['cinema',fr('Cinéma','Cinema')],['ambient',fr('Ambiance','Ambient')],['vinyl',fr('Vinyle','Vinyl')],
    ['audiophile','Audiophile'],['minimal',fr('Minimal','Minimal')],['karaoke','Karaoké']]){
    mode.append(new Option(label,name));
  }
  const saved=read('stage-mode','split');
  function applyMode(name){
    mode.value=name;
    stage.dataset.mode=name;
    stage.classList.toggle('focus-mode',name==='focus');
    $('stage-focus').setAttribute('aria-pressed',String(name==='focus'));
    save('stage-mode',name);
    window.dispatchEvent(new Event('spicify:stage-mode'));
  }
  mode.onchange=()=>applyMode(mode.value);
  stage.querySelector('.stage-toolbar').prepend(mode);
  $('stage-focus').onclick=()=>applyMode(mode.value==='focus'?'split':'focus');
  applyMode([...mode.options].some(option=>option.value===saved)?saved:'split');
  window.addEventListener('spicify:mini-update',()=>window.spicifyPlayer?.controls());
  let previousControls;
  window.spicifyPlayer={
    seeking:id=>seeking.has(id),
    controls(){
      const playing=String(playbackIsActive());
      if(lead.dataset.playing!==playing)lead.dataset.playing=playing;
      const state=JSON.stringify([current,settings.volume,settings.shuffle,settings.repeat,audio.loop,favorites.has(current)]);
      if(state===previousControls)return;
      previousControls=state;
      $('repeat').dataset.once=String(audio.loop);
      volume.value=settings.volume;
      shuffle.setAttribute('aria-pressed',String(settings.shuffle));
      repeat.setAttribute('aria-pressed',String(Boolean(settings.repeat)));
      const selected=tracks().find(item=>item.id===current);
      meta.textContent=[selected?.album,selected?.year].filter(Boolean).join(' · ');
      favorite.disabled=playlist.disabled=!selected;
      favorite.setAttribute('aria-pressed',String(favorites.has(current)));
    },
    feedback(state,track){
      if(state==='loading')seeking.clear();
      footer.dataset.playback=state||'';
      lead.setAttribute('aria-busy',String(state==='loading'));
      report.hidden=state!=='loading';
      retry.hidden=details.hidden=true;
      message.textContent=state==='loading'?fr('Chargement','Loading')+' · '+track.title:'';
    },
    async failure(failure,signal,info){
      footer.dataset.playback='error';lead.setAttribute('aria-busy','false');
      report.hidden=retry.hidden=details.hidden=false;details.open=false;
      const explanation=info.name==='NotAllowedError'?fr('Appuie sur Lecture pour autoriser le son.','Press Play to allow playback.')
        :info.name==='TimeoutError'?fr('Le flux met trop de temps à démarrer.','The stream took too long to start.')
        :info.code===3?fr('Le navigateur ne parvient pas à décoder ce titre.','This track could not be decoded.')
        :info.code===4?fr('Le flux ou son format est indisponible sur cet appareil.','The stream or format is unavailable on this device.')
        :failure.track.local?fr('Le fichier local est indisponible ou illisible.','The local file is unavailable or unreadable.')
        :fr('Le flux audio a été interrompu.','The audio stream was interrupted.');
      message.textContent=explanation;
      technical.textContent=JSON.stringify({...info,source:info.source?.startsWith('blob:')?'fichier local':info.source},null,2);
      if(failure.track.local||!failure.track.url)return;
      try{
        const response=await fetch(failure.track.url,{method:'HEAD',signal:AbortSignal.any([signal,AbortSignal.timeout(6000)])});
        if(signal.aborted||failure!==failedLoad)return;
        technical.textContent+='\nHTTP '+response.status+' · '+(response.headers.get('Content-Type')||'—')+' · Range '+(response.headers.get('Accept-Ranges')||'—');
        if(!response.ok)message.textContent=fr('Le serveur n’a pas fourni ce morceau','The server could not provide this track')+' (HTTP '+response.status+').';
      }catch{if(!signal.aborted&&failure===failedLoad)technical.textContent+='\n'+fr('Serveur inaccessible pendant le diagnostic.','Server unavailable during diagnostics.');}
    }
  };
})();
