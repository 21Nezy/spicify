(() => {
  const bridge=window.spicifyDesktop;
  if(!bridge){
    if(!/Windows/i.test(navigator.userAgent))return;
    const url='https://github.com/21Nezy/spotify-test/releases/latest/download/Spicify-Setup.exe';
    const target=$('install');
    let active=false;
    async function setup(){
      try{
        const response=await fetch('/api/desktop-release',{signal:AbortSignal.timeout(6000)});
        if(!response.ok||!(await response.json()).available)return;
      }catch{return;}
      active=true;
      target.textContent='↓ Installer Spicify pour Windows';
      target.onclick=()=>location.assign(url);
      const open=element('a','install','Ouvrir dans l’application');
      open.href='spicify://settings';
      document.querySelector('.top-start').append(open);
    }
    if(target&&!target.hidden)document.body.classList.contains('authenticated')?setup():window.addEventListener('spicify:desktop-catalogue',setup,{once:true});
    window.addEventListener('appinstalled',()=>{if(active)target.hidden=false;});
    return;
  }
  document.body.classList.add('electron-desktop','public-catalogue');
  for(const id of ['install','settings-install'])$(id).hidden=true;
  const bar=element('div','desktop-caption','');
  const badge=new Image();badge.src='./spicify-black-192.png';badge.alt='';badge.draggable=false;
  const version=element('small','desktop-version','');
  bar.append(badge,element('strong','','Spicify'),version);
  bridge.state().then(state=>{version.textContent=state.version?'v'+state.version:'';}).catch(()=>{});
  document.body.prepend(bar);
  const panel=element('dialog','desktop-settings','');
  panel.id='desktop-settings';
  panel.setAttribute('aria-label','Application Windows');
  document.body.append(panel);
  const openButton=element('button','','Application Windows');
  openButton.type='button';
  document.querySelector('.top-actions').append(buttonSettings());
  document.querySelector('.profile-backup-slot')?.append(openButton);
  function buttonSettings(){
    const node=element('button','settings-button','Windows');
    node.type='button';node.title='Application Windows';node.onclick=settingsPanel;return node;
  }
  const labels={track:'Nouveau morceau',update:'Mises à jour',device:'Nouvel appareil',transfer:'Transfert de lecture',import:'Importations',sync:'Erreurs de synchronisation',connection:'Connexion rétablie'};
  const keyLabels={play:'Lecture / pause',next:'Suivant',prev:'Précédent',louder:'Monter le volume',quieter:'Baisser le volume',mute:'Couper le son',search:'Recherche',mini:'Mini-lecteur',lyrics:'Paroles',toggle:'Afficher / masquer'};
  const phases={idle:'En attente',checking:'Recherche en cours…',current:'Application à jour',available:'Version disponible',download:'Téléchargement',ready:'Mise à jour prête',install:'Installation…',error:'Vérification indisponible'};
  let state, updateBox, minimumRestore=false, miniButton, savedVolume=.8;
  const button=(label,fn)=>{const node=element('button','',label);node.type='button';node.onclick=fn;return node;};
  function showUpdate(update){
    if(!updateBox)return;
    const checked=update.checked?new Date(update.checked).toLocaleString(uiLanguage):'—';
    updateBox.status.textContent=[phases[update.phase],update.latest,Number.isFinite(update.progress)?update.progress+' %':''].filter(Boolean).join(' · ');
    updateBox.checked.textContent='Dernière vérification · '+checked;
    updateBox.notes.textContent=update.error||update.notes||'';
    updateBox.check.disabled=['checking','download','install','ready'].includes(update.phase);
    updateBox.download.hidden=update.phase!=='available';
    updateBox.install.hidden=update.phase!=='ready';
  }
  async function settingsPanel(){
    state=await bridge.state();
    const {config,version,arch,chromium}=state;
    $('settings-dialog').close();
    const close=button('Fermer',()=>panel.close());
    const header=element('header','','');header.append(element('h2','','Application Windows'),close);
    const settingsForm=element('form','','');
    const status=element('p','','');status.setAttribute('role','status');
    function section(name){const node=element('section','','');node.append(element('h3','',name));settingsForm.append(node);return node;}
    function input(target,name,label,type,value,opts={}){
      const row=element('label','',''), field=document.createElement('input');
      field.name=name;field.type=type;Object.assign(field,opts);
      if(type==='checkbox')field.checked=value;else field.value=value;
      row.append(document.createTextNode(label),field);target.append(row);
    }
    const general=section('Général');
    input(general,'site','Adresse du catalogue Render','url',config.site,{required:true});
    for(const [key,label] of Object.entries({autoStart:'Lancer avec Windows',startHidden:'Démarrer en arrière-plan',closeToTray:'Réduire près de l’horloge en fermant',restore:'Restaurer le titre et sa position',resume:'Reprendre la lecture au démarrage',alwaysOnTop:'Mini-lecteur toujours au premier plan'}))
      input(general,key,label,'checkbox',config[key]);
    const notifications=section('Notifications');
    for(const [name,label] of Object.entries(labels))input(notifications,'notice-'+name,label,'checkbox',config.notifications[name]);
    const performance=section('Performances');
    input(performance,'acceleration','Accélération matérielle au prochain démarrage','checkbox',config.acceleration);
    input(performance,'motion','Animations','checkbox',settings.motion);
    input(performance,'cacheMb','Limite du cache après redémarrage (Mio)','number',config.cacheMb,{min:32,max:1024,step:1,required:true});
    const size=element('p','','');performance.append(size);
    const cache=async()=>{const bytes=await bridge.action('cacheSize');size.textContent='Cache HTTP · '+(bytes/1048576).toFixed(1)+' Mio';};
    performance.append(button('Vider le cache HTTP',async()=>{await bridge.action('clearCache');await cache();}),
      button('Gérer les titres téléchargés',()=>{panel.close();document.querySelector('[data-view=local]').click();}),
      button('Importer des titres sur cet appareil',()=>$('files').click()));
    const shortcuts=section('Raccourcis');
    input(shortcuts,'globalKeys','Activer les raccourcis globaux','checkbox',config.globalKeys);
    for(const [name,label] of Object.entries(keyLabels))input(shortcuts,'key-'+name,label,'text',config.shortcuts[name],{maxLength:64});
    const updates=section('Mises à jour');
    updates.append(element('p','','Version installée · '+version));
    input(updates,'autoDownload','Télécharger automatiquement les mises à jour','checkbox',config.autoDownload);
    updateBox={status:element('p','',''),checked:element('small','',''),notes:element('pre','',''),
      check:button('Rechercher des mises à jour',()=>bridge.action('check')),download:button('Télécharger',()=>bridge.action('download')),
      install:button('Redémarrer et installer',async()=>{if(audio.paused||confirm('Redémarrer Spicify et arrêter la lecture en cours ?'))await bridge.action('install');})};
    updates.append(...Object.values(updateBox));
    const about=section('À propos');
    const logo=element('img','','');logo.src='./spicify-black-192.png';logo.alt='';logo.width=32;
    about.append(logo,element('p','','Spicify '+version+' · Windows '+arch+' · Chromium '+chromium),button('Ouvrir le site',()=>bridge.action('site')));
    const saveButton=element('button','','Enregistrer');saveButton.type='submit';
    settingsForm.append(saveButton,status);
    settingsForm.onsubmit=async event=>{
      event.preventDefault();
      const fields=settingsForm.elements, on=name=>fields.namedItem(name).checked;
      const payload=Object.fromEntries(['autoStart','startHidden','closeToTray','restore','resume','alwaysOnTop','acceleration','globalKeys','autoDownload'].map(name=>[name,on(name)]));
      Object.assign(payload,{site:fields.site.value,cacheMb:Number(fields.cacheMb.value),
        notifications:Object.fromEntries(Object.keys(labels).map(name=>[name,on('notice-'+name)])),
        shortcuts:Object.fromEntries(Object.keys(keyLabels).map(name=>[name,fields.namedItem('key-'+name).value.trim()]))});
      try{
        const result=await bridge.action('preferences',payload);
        settings.motion=on('motion');applySettings();
        if(payload.site!==config.site){location.reload();return;}
        status.textContent=result.conflicts.length?'Raccourcis indisponibles · '+result.conflicts.map(key=>keyLabels[key]).join(', '):'Réglages enregistrés.';
      }catch(error){status.textContent=error.message;}
    };
    panel.replaceChildren(header,settingsForm);
    if(!panel.open)panel.showModal();
    showUpdate(state.update);
    cache().catch(()=>{});
  }
  openButton.onclick=settingsPanel;
  const mini=element('section','electron-mini','');
  const art=element('img','','');art.alt='';
  const track=element('strong','',''), artist=element('small','','');
  const seek=element('input','','');seek.type='range';seek.min=0;seek.max=1;seek.step=.01;seek.setAttribute('aria-label','Position');
  const volume=element('input','','');volume.type='range';volume.min=0;volume.max=1;volume.step=.01;volume.setAttribute('aria-label','Volume');
  miniButton=button('▶',()=>$('play').click());miniButton.setAttribute('aria-label','Lecture');
  const controls=element('nav','','');
  const back=button('⏮',()=>$('prev').click());back.setAttribute('aria-label','Précédent');
  const next=button('⏭',()=>$('next').click());next.setAttribute('aria-label','Suivant');
  controls.append(back,miniButton,next,button('Agrandir',()=>bridge.action('mini',false)));
  const info=element('div','','');info.append(track,artist,controls,seek,volume);mini.append(art,info);
  document.body.append(mini);
  seek.oninput=()=>seekFromSystem(Number(seek.value));
  volume.oninput=()=>setVolume(Number(volume.value));
  function setVolume(value){const control=$('volume');control.value=Math.min(1,Math.max(0,value));control.oninput();}
  function playback(){
    const item=tracks().find(item=>item.id===current);
    const image=item?.artwork||'./spicify-black-192.png';
    const url=new URL(image,location.href).href;
    if(art.src!==url)art.src=url;
    track.textContent=item?.title||'Choisis un morceau';
    if(artist.dataset.track!==(item?.id||'')){
      artist.dataset.track=item?.id||'';
      artist.textContent=item?.artist||'';
      window.spicifyNavigation?.links(artist,item,'artists');
      for(const link of artist.querySelectorAll('button')){
        const navigate=link.onclick;
        link.onclick=()=>{bridge.action('mini',false);navigate();};
      }
    }
    miniButton.textContent=audio.paused?'▶':'Ⅱ';miniButton.setAttribute('aria-label',audio.paused?'Lecture':'Pause');
    seek.max=Number.isFinite(audio.duration)?audio.duration:1;seek.value=audio.currentTime;
    seek.disabled=!current||!Number.isFinite(audio.duration);volume.value=settings.volume;
    bridge.playback({track:current,title:item?.title,artist:item?.artist,art:item?.artwork,playing:!audio.paused,fraction:audio.duration>0?audio.currentTime/audio.duration:-1});
  }
  let inMini=false;
  $('mini-player').onclick=()=>bridge.action('mini',!inMini);
  function command(name){
    if(['play','prev','next'].includes(name))$(name).click();
    if(name==='mini')$('mini-player').click();
    if(name==='search')$('search').focus();
    if(name==='lyrics')$('open-lyrics').click();
    if(name==='settings')settingsPanel();
    if(name==='current')$('fullscreen').click();
    if(name==='favorite')$('playing-favorite').click();
    if(name==='louder'||name==='quieter')setVolume(settings.volume+(name==='louder'?.05:-.05));
    if(name==='mute'){if(settings.volume){savedVolume=settings.volume;setVolume(0);}else setVolume(savedVolume);}
  }
  bridge.onEvent((name,value)=>{
    if(name==='command')command(value);
    if(name==='mini'){inMini=Boolean(value);document.body.classList.toggle('electron-mini-mode',inMini);$('mini-player').setAttribute('aria-pressed',String(inMini));}
    if(name==='update')showUpdate(value);
    if(name==='notice-open'){
      if(value==='track')command('current');
      else if(value==='import')document.querySelector('[data-view=local]').click();
      else if(value==='update')settingsPanel();
      else $('open-connect').click();
    }
    if(name==='link'){
      if(value.section==='settings'){settingsPanel();return;}
      if(value.section==='playlist'){
        const list=playlists.find(item=>item.id===value.value||item.connectId===value.value);
        if(list){view=list.id;$('search').value='';render();return;}
      }else if(value.section==='track'){
        const item=tracks().find(item=>item.id===value.value);
        if(item){playTrack(item);return;}
      }else{
        const mode=value.section==='album'?'albums':'artists';
        const selection=tracks().filter(item=>normalize(item[value.section]||'')===normalize(value.value));
        if(selection.length){view=mode;groupSelection={name:value.value,tracks:selection};$('search').value='';render();return;}
      }
      notice('Ce titre ou cette collection est indisponible dans le catalogue.');
    }
  });
  window.addEventListener('spicify:mini-update',playback);
  window.addEventListener('spicify:desktop-catalogue',async()=>{
    if(minimumRestore)return;
    minimumRestore=true;
    const {config}=await bridge.state();
    const item=config.restore&&lastPosition&&tracks().find(item=>item.id===lastPosition.id);
    if(item&&!current&&(item.local||window.spicifyCatalogueReady))await playTrack(item,lastPosition.seconds,{paused:!config.resume});
    bridge.action('ready');
  });
  window.addEventListener('spicify:desktop-notice',({detail})=>bridge.notify(detail.category,detail));
  if(window.spicifyCatalogueReady)window.dispatchEvent(new Event('spicify:desktop-catalogue'));
})();
