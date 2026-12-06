(() => {
  const lab=$('audio-lab');
  const panel=element('section','audio-diagnostics','');
  const info=element('pre','','');
  const categories={audio:'Audio via Spicify',covers:'Pochettes via Spicify',api:'API',r2:'Cloudflare R2'};
  const timing=Object.fromEntries(Object.keys(categories).map(kind=>[kind,{requests:0,bodyBytes:0,cache:0,unknown:0}]));
  if(window.PerformanceObserver?.supportedEntryTypes?.includes('resource')){
    new PerformanceObserver(list=>{
      for(const entry of list.getEntries()){
        const url=new URL(entry.name);
        let kind;
        if(url.origin===location.origin){
          if(/^\/api\/tracks\/[^/]+\/stream$/.test(url.pathname))kind='audio';
          else if(/^\/api\/tracks\/[^/]+\/artwork(?:-link)?$/.test(url.pathname))kind='covers';
          else if(url.pathname.startsWith('/api/'))kind='api';
        }else if(/^[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/i.test(url.hostname))kind='r2';
        if(!kind)continue;
        const counter=timing[kind];
        counter.requests++;
        if(entry.deliveryType==='cache'||(entry.transferSize===0&&entry.encodedBodySize>0))counter.cache++;
        else if(entry.transferSize>0)counter.bodyBytes+=entry.encodedBodySize;
        else counter.unknown++;
      }
    }).observe({type:'resource',buffered:true});
  }
  function networkSnapshot(){
    return {
      transport:deckDirect.has(audio)?'r2':audio.currentSrc.startsWith('blob:')?'local':deckTrack.has(audio)?'spicify':'idle',
      knownDownloads:{...mediaNetwork.downloads},
      audioLinks:mediaNetwork.audioLinks,
      directSelections:mediaNetwork.directSelections,
      fallbacks:mediaNetwork.fallbacks,
      resources:structuredClone(timing)
    };
  }
  info.style.whiteSpace='pre-wrap';
  const toggle=element('button','','');
  const download=element('button','','Exporter le journal audio');
  const reset=element('button','','Réinitialiser la lecture');
  const test=element('button','','Tester le lecteur');
  const result=element('p','', '');
  result.setAttribute('role','status');
  reset.type=test.type='button';
  reset.onclick=async()=>{
    const track=deckTrack.get(audio);
    if(!track){result.textContent='Choisis un morceau avant de réinitialiser la lecture.';return;}
    const position=audio.currentTime;
    const paused=audio.paused;
    reset.disabled=true;
    try{
      const ok=await playTrack(track,position,{paused,recovery:true});
      result.textContent=ok?'Source rechargée à la position actuelle.':'Le lecteur n’a pas pu recharger la source.';
    }finally{reset.disabled=false;}
  };
  test.onclick=()=>{
    const report=audioRecovery.snapshot();
    const formats=[['MP3','audio/mpeg'],['FLAC','audio/flac'],['WAV','audio/wav'],['AAC','audio/aac'],
      ['M4A','audio/mp4; codecs="mp4a.40.2"'],['OGG','audio/ogg; codecs="vorbis"'],['OPUS','audio/ogg; codecs="opus"']];
    const recognized=formats.filter(([,mime])=>Boolean(audio.canPlayType(mime))).map(([name])=>name);
    result.textContent='Formats annoncés par cet appareil : '+(recognized.join(', ')||'aucun')+
      '. Lecture actuelle : '+report.state+' · '+report.active+' source(s) active(s).';
  };
  const label=()=>toggle.textContent=audioDirectMode()?'Audio direct actif · Changer de mode':'Activer Audio Direct';
  label();
  toggle.onclick=()=>{
    const direct=!audioDirectMode();
    if(!confirm('Recharger Spicify pour changer le chemin audio ? La position sera conservée.'))return;
    rememberPosition();
    pausePlayback();
    save('audio-direct-mode',direct);
    if(typeof spicifyIOS!=='undefined'&&spicifyIOS)save('ios-direct-audio',direct);
    location.reload();
  };
  download.onclick=()=>{
    const blob=new Blob([JSON.stringify({version:2,events:audioRecovery.export(),state:audioRecovery.snapshot(),network:networkSnapshot()},null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    const link=element('a','','');link.href=url;link.download='spicify-diagnostic-audio.json';
    link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  };
  panel.append(element('h3','','Diagnostics audio'),toggle,test,reset,download,result,info);
  lab.append(panel);
  let timer, revision=0, selected, metadata={},cacheBytes=null;
  function update(){
    const track=deckTrack.get(audio);
    if(track!==selected){
      selected=track;metadata={};
      const request=++revision;
      soundEngine?.details(track).then(value=>{if(request===revision){metadata=value;if(lab.open)draw();}});
    }
    draw();
  }
  function draw(){
    const s=audioRecovery.snapshot();
    const network=networkSnapshot();
    const kib=value=>new Intl.NumberFormat(undefined,{maximumFractionDigits:1}).format(value/1024)+' Kio';
    const transport={r2:'Cloudflare R2',local:'Stockage sur cet appareil',spicify:'Serveur Spicify',idle:'Aucune source'};
    const last=audioRecovery.export().filter(item=>item.event==='media-error'||item.event==='recovery'||item.event==='unexpected-rate').slice(-5);
    info.textContent=[
      'État : '+s.state+' · '+(selected?.title||'Aucun morceau'),
      'Source : '+(metadata.encoding||selected?.playbackEncoding||'—')+' · Format : '+(metadata.format||'—')+' · Codec : '+(metadata.codec||'—'),
      'Débit : '+(metadata.bitrate?Math.round(metadata.bitrate/1000)+' kb/s':'—'),
      'Fréquence du fichier : '+(metadata.sampleRate?metadata.sampleRate+' Hz':'—'),
      'AudioContext : '+s.context+(s.contextHz?' · '+s.contextHz+' Hz':''),
      'Vitesse : '+s.rate+'× · Hauteur préservée : '+(s.preservesPitch??'—'),
      'Chargement : '+(s.loadMs===null?'—':s.loadMs+' ms'),
      'Position : '+s.position.toFixed(2)+' s · Tampon : '+s.bufferedSeconds.toFixed(1)+' s ('+s.bufferAhead.toFixed(1)+' s devant)',
      'Sources actives : '+s.active+' · Préchargé : '+s.preloadedSeconds.toFixed(1)+' s',
      'Traitements : '+(s.effects.join(', ')||'aucun'),
      'Connexion : '+(s.online?(s.connection||'en ligne'):'hors ligne'),
      'Interruptions : '+s.totals.interruptions+' · Erreurs : '+s.totals.errors+' · Récupérations : '+s.totals.recoveries,
      'Cache HTTP : '+(Number.isFinite(cacheBytes)?(cacheBytes/1048576).toFixed(1)+' Mio':window.spicifyDesktop?'mesure indisponible':'géré par le navigateur'),
      ...(Number.isFinite(performance.memory?.usedJSHeapSize)?['Mémoire JavaScript estimée : '+(performance.memory.usedJSHeapSize/1048576).toFixed(1)+' Mio']:[]),
      '',
      'Réseau · mesures de cette page',
      'Trajet actuel : '+transport[network.transport]+' · Retours au serveur : '+network.fallbacks,
      ...Object.entries(network.resources).map(([key,row])=>categories[key]+' · '+row.requests+' réponses · '+kib(row.bodyBytes)+
        ' mesurés · '+row.cache+' en cache · '+row.unknown+' sans mesure'),
      'Téléchargements terminés : '+kib(network.knownDownloads.r2)+' via R2 · '+kib(network.knownDownloads.server)+' via Spicify',
      ...last.map(item=>item.at+' · '+item.event+' · '+(item.reason||item.kind||item.rate||''))
    ].join('\n');
  }
  function monitor(){
    clearInterval(timer);
    if(!lab.open||document.hidden)return;
    update();timer=setInterval(update,1000);
  }
  document.addEventListener('visibilitychange',monitor);
  new MutationObserver(()=>{
    if(lab.open&&window.spicifyDesktop)window.spicifyDesktop.action('cacheSize').then(bytes=>{cacheBytes=bytes;if(lab.open)draw();}).catch(()=>{});
    monitor();
  }).observe(lab,{attributes:true,attributeFilter:['open']});
})();
