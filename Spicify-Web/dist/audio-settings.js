(() => {
  const language=uiLanguage;
  const label=(fr,en)=>language==='en'?en:fr;
  const page=$('settings-sections'), nav=$('settings-nav'), search=$('settings-search');
  const sections=[];
  const groups=new Map();
  const groupFor={
    'Compte et profil':'account',Sécurité:'account',Confidentialité:'account',Appareils:'account',Social:'account',
    'Qualité audio':'audio',Égaliseur:'audio',Volume:'audio',Normalisation:'audio','Fondu enchaîné':'audio',Lecture:'audio','Audio Lab':'audio',
    Apparence:'interface',Interface:'interface',Paroles:'interface',Studio:'interface',Accessibilité:'interface','Raccourcis clavier':'interface',
    Stockage:'storage',Téléchargements:'storage',Notifications:'advanced',Intelligence:'advanced',Diagnostics:'advanced','À propos':'about',
  };
  const groupLabels={account:['Compte','Account'],audio:['Audio et lecture','Audio and playback'],interface:['Interface','Interface'],
    storage:['Stockage','Storage'],advanced:['Autres réglages','Other settings'],about:['À propos','About']};
  function control(id){const node=$(id);return node.closest('p') || node.closest('label') || node;}
  function change(id,value,event='change'){
    const node=$(id);
    if(node.type==='checkbox')node.checked=Boolean(value);
    else node.value=value;
    node.dispatchEvent(new Event(event,{bubbles:true}));
  }
  function section(fr,en,icon,nodes,reset){
    const title=label(fr,en);
    const panel=element('section','settings-category','');
    const heading=element('h3','',title);
    panel.append(heading,...nodes.filter(Boolean));
    const button=element('button','settings-category-tab','');
    button.type='button';
    const glyph=document.createElementNS('http://www.w3.org/2000/svg','svg');
    glyph.setAttribute('viewBox','0 0 24 24');glyph.setAttribute('aria-hidden','true');
    const path=document.createElementNS(glyph.namespaceURI,'path');path.setAttribute('d',icon);glyph.append(path);
    const group=groupFor[fr]||'advanced';
    button.append(glyph,element('span','',label(...groupLabels[group])));
    button.onclick=()=>{active=group;search.value='';filter();};
    if(reset){
      const resetButton=element('button','settings-reset',label('Réinitialiser la catégorie','Reset this category'));
      resetButton.type='button';resetButton.onclick=()=>{reset();notice(label('Réglages réinitialisés','Settings reset'));};
      panel.append(resetButton);
    }
    const items=[...panel.children].filter(item=>item!==heading);
    sections.push({panel,heading,button,items,group});
    if(!groups.has(group)){groups.set(group,button);nav.append(button);}
    return panel;
  }
  function preference(fr,en,input){
    const item=element('label','settings-field','');
    item.append(element('span','',label(fr,en)),input);
    return item;
  }
  function checkbox(key){
    const input=document.createElement('input');input.type='checkbox';input.setAttribute('role','switch');
    input.checked=settings[key]===true;
    input.onchange=()=>{settings[key]=input.checked;save('settings',settings);soundEngine.configure();soundEngine.prepare();};
    return input;
  }
  function select(options,value){
    const node=document.createElement('select');
    for(const [code,caption,disabled] of options){
      const item=new Option(caption,code);item.disabled=Boolean(disabled);node.add(item);
    }
    node.value=value;
    return node;
  }
  const sources=[
    ['auto',label('Automatique','Automatic')],
    ['original',label('Originale','Original')],
    ['aac96',label('Économique · AAC 96 kb/s','Economy · AAC 96 kbps')],
    ['aac128',label('Normale · AAC 128 kb/s','Normal · AAC 128 kbps')],
    ['aac256',label('Élevée · AAC 256 kb/s','High · AAC 256 kbps')],
    ['mp3320',label('Très élevée · MP3 320 kb/s','Very high · MP3 320 kbps')],
    ['flac',label('Sans perte · si disponible','Lossless · when available')]
  ];
  const qualityModes=[['wifi','Wi-Fi','Wi-Fi'],['mobile','Données mobiles','Mobile data'],['download','Téléchargements','Downloads']];
  if (!settings.sourceQuality || typeof settings.sourceQuality !== 'object') settings.sourceQuality={};
  const qualityControls=qualityModes.map(([key,fr,en])=>{
    const button=select(sources,sources.some(([value])=>value===settings.sourceQuality[key])?settings.sourceQuality[key]:'auto');
    button.className='source-quality-select';
    button.onchange=()=>{settings.sourceQuality[key]=button.value;save('settings',settings);};
    return {key,button,field:preference(fr,en,button)};
  });
  const networkProfile=select([
    ['auto',label('Détection automatique','Automatic detection')],
    ['wifi','Wi-Fi'],['mobile',label('Données mobiles','Mobile data')],
  ],['wifi','mobile'].includes(settings.networkProfile)?settings.networkProfile:'auto');
  networkProfile.onchange=()=>{settings.networkProfile=networkProfile.value;save('settings',settings);};
  const qualityStatus=element('p','settings-note','');
  function showSource(info={}){
    for(const {button} of qualityControls)for(const option of button.options){
      const base=sources.find(([id])=>id===option.value)?.[1];
      const missing=Array.isArray(info.qualities)&&!['auto','original'].includes(option.value)&&!info.qualities.includes(option.value);
      option.textContent=base+(missing?' · '+label('original utilisé','uses original'):'');
    }
    const kbps=info.bitrate || (info.size&&info.duration ? info.size*8/info.duration : 0);
    const estimate=kbps ? new Intl.NumberFormat(language,{maximumFractionDigits:1}).format(kbps/8000000*3600) : '';
    const mode=info.encoding&&info.encoding!=='original'?label('Variante encodée','Encoded variant')+' · '+(sources.find(([id])=>id===info.encoding)?.[1]||info.encoding):label('Source originale','Original source');
    qualityStatus.textContent=estimate
      ? label(mode+' · environ '+estimate+' Mo par heure pour ce titre.',mode+' · approximately '+estimate+' MB per hour for this song.')
      : label('Lance un titre pour afficher une estimation de la consommation.','Play a song to see a data-use estimate.');
  }
  showSource();

  const balance=document.createElement('input');
  balance.type='range';balance.min=-1;balance.max=1;balance.step=.05;balance.value=settings.balance;
  const balanceValue=element('output','','');
  const applyBalance=()=>{
    settings.balance=Number(balance.value);
    const value=settings.balance;
    balanceValue.textContent=value===0?label('Centre','Center'):(value<0?label('Gauche','Left'):label('Droite','Right'))+' '+Math.round(Math.abs(value)*100)+'%';
    save('settings',settings);soundEngine.configure();soundEngine.prepare();
  };
  balance.oninput=applyBalance;
  applyBalance();
  const stereo=preference('Balance stéréo','Stereo balance',balance);
  stereo.append(balanceValue);
  const mono=checkbox('mono'), peaks=checkbox('protectPeaks');
  $('gapless').checked=Boolean(settings.gapless);
  $('gapless').onchange=()=>{
    settings.gapless=$('gapless').checked;
    if(!settings.gapless)discardPreload();
    save('settings',settings);
  };
  const uninterruptedAlbums=checkbox('albumNoCrossfade');
  uninterruptedAlbums.addEventListener('change',()=>{stopFade();discardPreload();fadeAttempted=-1;});
  const albumTransition=preference('Désactiver le fondu au sein d’un album','Disable crossfade within an album',uninterruptedAlbums);
  const normalization=select([['gentle',label('Douce','Gentle')],['standard',label('Standard','Standard')],['strong',label('Renforcée','Strong')]],settings.normalizationLevel||'standard');
  normalization.onchange=()=>{
    settings.normalizationLevel=normalization.value;
    save('settings',settings);soundEngine.configure();
  };
  const normalizationLevel=preference('Niveau de normalisation','Normalization strength',normalization);
  const notices=document.createElement('input');
  notices.type='checkbox';notices.setAttribute('role','switch');notices.checked=read('notifications',true)!==false;
  notices.onchange=()=>save('notifications',notices.checked);
  const styleOptions=[
    ['off',t('Désactivé')],['bars',label('Barres de fréquences','Frequency bars')],
    ['wave',label('Forme d’onde','Waveform')],['circle',label('Spectre circulaire','Circular spectrum')],
    ['minimal',label('Minimaliste','Minimal')],['immersive',label('Immersif','Immersive')],
  ];
  const look = {rounding:0,transparency:0,blur:16,...read('look-customization',{})};
  const lookControls = [
    ['rounding','Arrondis','Corner radius',0,28,1,'--corner-override','px'],
    ['transparency','Transparence','Transparency',0,40,1,'--panel-transparency','%'],
    ['blur','Flou des panneaux','Panel blur',0,32,1,'--panel-blur','px'],
  ].map(([key,fr,en,min,max,step,variable,unit])=>{
    const input=element('input','',''); input.type='range';input.min=min;input.max=max;input.step=step;input.value=look[key];
    const row=preference(fr,en,input), value=element('output','','');
    row.append(value);
    function apply(storage=true){
      look[key]=Number(input.value);
      if(key==='rounding'&&look[key]===0)document.documentElement.style.removeProperty(variable);
      else document.documentElement.style.setProperty(variable,look[key]+unit);
      value.textContent=key==='rounding'&&!look[key]?label('Thème','Theme'):look[key]+unit;
      if(key==='blur')document.documentElement.dataset.panelBlur=String(look[key]>0);
      if(storage)save('look-customization',look);
    }
    input.oninput=()=>apply();apply(false);
    return {row,input,apply,defaultValue:key==='blur'?16:0};
  });
  const openDownloads=element('button','','');
  openDownloads.type='button';
  openDownloads.textContent=label('Ouvrir les titres sur cet appareil','Open songs on this device');
  openDownloads.onclick=()=>{$('settings-dialog').close();document.querySelector('[data-view=local]').click();};
  const visualStyle=select(styleOptions,styleOptions.some(([key])=>key===settings.visualizer)?settings.visualizer:'off');
  settings.visualizer=visualStyle.value;
  visualStyle.onchange=()=>{settings.visualizer=visualStyle.value;save('settings',settings);soundEngine.prepare();syncVisualizer();};
  const audioTools=[$('eq-heading').closest('section')];
  const storageText=$('storage-info').nextElementSibling;
  const privacyText=storageText.nextElementSibling;
  const about=$('app-version');
  const installedVersion=document.querySelector('meta[name=spicify-version]')?.content;
  const updateStatus=element('p','settings-note','');
  updateStatus.setAttribute('role','status');
  const checkUpdate=element('button','',label('Rechercher des mises à jour','Check for updates'));
  const applyUpdate=element('button','',label('Mettre à jour','Update'));
  checkUpdate.type=applyUpdate.type='button';
  applyUpdate.hidden=true;
  const updatePanel=element('div','settings-update','');
  updatePanel.append(updateStatus,checkUpdate,applyUpdate);
  const desktop=window.spicifyDesktop;
  let updateBusy=false, updatePhase='idle';
  function showUpdate(phase='idle',latest='',progress){
    updatePhase=phase;
    const messages={
      checking:label('Recherche en cours…','Checking for updates…'),
      current:label('Spicify est à jour.','Spicify is up to date.'),
      available:label('Version '+latest+' disponible.','Version '+latest+' is available.'),
      download:label('Téléchargement de la mise à jour…','Downloading the update…')+(Number.isFinite(progress)?' '+progress+' %':''),
      ready:label('La mise à jour est prête à être installée.','The update is ready to install.'),
      install:label('Installation de la mise à jour…','Installing the update…'),
      error:label('Vérification indisponible. Réessaie dans un instant.','Unable to check for updates. Try again shortly.'),
    };
    updateStatus.textContent=messages[phase]||'';
    checkUpdate.disabled=['checking','download','install','ready'].includes(phase);
    applyUpdate.hidden=!['available','ready'].includes(phase);
    applyUpdate.textContent=phase==='ready'?label('Redémarrer et installer','Restart and install'):label('Mettre à jour','Update');
  }
  function versionParts(version){
    return typeof version==='string'&&/^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(version)?version.split('.').map(Number):null;
  }
  async function checkForUpdate(){
    if(updateBusy||checkUpdate.disabled)return;
    updateBusy=true;showUpdate('checking');
    try{
      if(desktop){
        await desktop.action('check');
        syncDesktopUpdate(await desktop.state());
      }else{
        const url=new URL('./index.html',location.href);
        url.searchParams.set('spicify-update','1');
        const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(8000)});
        if(!response.ok)throw Error('Update check failed');
        const page=new DOMParser().parseFromString(await response.text(),'text/html');
        const version=page.querySelector('meta[name=spicify-version]')?.content;
        const loaded=versionParts(installedVersion), next=versionParts(version);
        if(!loaded||!next)throw Error('Missing version');
        const difference=next.findIndex((component,index)=>component!==loaded[index]);
        showUpdate(difference>=0&&next[difference]>loaded[difference]?'available':'current',version);
      }
    }catch{showUpdate('error');}
    finally{updateBusy=false;}
  }
  function syncDesktopUpdate(state){
    if(state?.version)about.textContent='Spicify '+state.version+' · Windows';
    const update=state?.update;
    if(update)showUpdate(update.phase,update.latest,update.progress);
    else showUpdate('error');
  }
  checkUpdate.onclick=checkForUpdate;
  applyUpdate.onclick=async()=>{
    if(updateBusy||!['available','ready'].includes(updatePhase))return;
    const restart=!desktop||updatePhase==='ready';
    if(restart&&!audio.paused&&!confirm(label('Mettre à jour maintenant et interrompre la lecture ?','Update now and interrupt playback?')))return;
    if(restart)rememberPosition();
    if(!desktop){showUpdate('install');location.reload();return;}
    updateBusy=true;
    const action=restart?'install':'download';
    showUpdate(action);
    try{await desktop.action(action);syncDesktopUpdate(await desktop.state());}
    catch{showUpdate('error');}
    finally{updateBusy=false;}
  };
  if(desktop)desktop.onEvent((name,value)=>{
    if(name==='update')showUpdate(value.phase,value.latest,value.progress);
  });
  const contact=$('profile-select').closest('section');
  const keyboard=element('dl','settings-keys','');
  for(const [key,caption] of [['Espace',t('Lecture')+' / '+t('Pause')],['←',t('Morceau précédent')],['→',t('Morceau suivant')],['Échap',t('Fermer')],['Ctrl K',t('Palette de commandes')]]){
    const keyTerm=element('dt','','');keyTerm.append(element('kbd','',label(key,key==='Espace'?'Space':key==='Échap'?'Esc':key)));
    keyboard.append(keyTerm,element('dd','',caption));
  }
  const installedNote=element('p','settings-note',label('Tes sélections sont enregistrées automatiquement.','Your selections are saved automatically.'));
  const sectionsToShow=[
    section('Compte et profil','Account and profile','M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0',[contact,element('p','public-storage-note',label('Le catalogue public s’utilise sans compte.','The public catalog works without an account.'))]),
    section('Apparence','Appearance','M12 3a9 9 0 1 0 0 18h2a2 2 0 0 0 0-4h-1a2 2 0 0 1 0-4h3a5 5 0 0 0 1-10z',[control('theme'),control('accent-enabled'),control('accent'),control('custom-accent'),control('dynamic-colors'),control('motion'),...lookControls.map(item=>item.row)],
      ()=>{change('theme','dark');change('accent-enabled',true);change('accent','#a78bfa');change('dynamic-colors',true);change('motion',true);for(const item of lookControls){item.input.value=item.defaultValue;item.apply();}}),
    section('Qualité audio','Audio quality','M4 13h3l3-6 4 11 3-5h3',[preference('Profil de connexion actif','Active connection profile',networkProfile),...qualityControls.map(item=>item.field),qualityStatus,element('p','settings-note',label('Les débits disponibles dépendent du titre. Sélectionne un titre pour les voir. Le choix s’applique à la prochaine lecture. Une source sans perte conserve son format d’origine.','Available bitrates depend on the song. Select a song to see them. Choices apply from the next playback. Lossless files retain their original format.'))],
      ()=>{networkProfile.value='auto';networkProfile.onchange();for(const {button} of qualityControls){button.value='auto';button.onchange();}}),
    section('Égaliseur','Equalizer','M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-5 0v6',audioTools,()=>$('eq-reset').click()),
    section('Volume','Volume','M3 9h4l5-4v14l-5-4H3z M16 9a5 5 0 0 1 0 6',[control('settings-volume')]),
    section('Normalisation','Normalization','M4 13h3l3-6 4 11 3-5h3',[control('volume-leveling'),normalizationLevel,element('p','settings-note',label('Utilise les métadonnées ReplayGain disponibles.','Uses available ReplayGain metadata.'))]),
    section('Fondu enchaîné','Crossfade','M4 6l16 12M4 18 20 6',[control('crossfade'),albumTransition,element('p','settings-note',label('Adoucit la transition entre deux titres.','Smooths transitions between tracks.'))]),
    section('Lecture','Playback','M8 4l13 8-13 8z',[control('autoplay'),control('gapless'),stereo,preference('Audio mono','Mono audio',mono),preference('Protection des crêtes','Peak protection',peaks),preference('Visualiseur plein écran','Full-screen visualizer',visualStyle)],
      ()=>{change('settings-volume',1,'input');change('autoplay',true);change('crossfade',0,'input');change('gapless',true);change('volume-leveling',false);uninterruptedAlbums.checked=false;uninterruptedAlbums.onchange();normalization.value='standard';normalization.onchange();balance.value=0;applyBalance();for(const node of [mono,peaks]){node.checked=false;node.onchange();}visualStyle.value='off';visualStyle.onchange();}),
    section('Paroles','Lyrics','M4 6h16M4 12h16M4 18h10',[element('p','settings-note',label('Taille, alignement, vitesse et décalage sont dans Réglages du lecteur de paroles.','Size, alignment, speed and offset are in Lyrics settings.'))]),
    section('Interface','Interface','M3 5h18v14H3z M9 5v14',[control('interface-language'),$('zoom-heading').closest('section'),control('display-density'),control('reset-layout')],
      ()=>{$('zoom-reset').click();$('reset-layout').click();}),
    section('Stockage','Storage','M3 8h18v11H3z M3 8l4-4h10l4 4',[ $('refresh-library').closest('section'),$('storage-info'),privacyText,$('backup').parentElement,element('div','profile-backup-slot','')]),
    section('Téléchargements','Downloads','M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',[element('p','settings-note',label('Utilise le bouton de téléchargement d’un morceau pour le retrouver sur cet appareil.','Use a song’s download button to save it on this device.')),openDownloads]),
    section('Notifications','Notifications','M6 17h12l-2-3V8a4 4 0 0 0-8 0v6z M10 20h4',[preference('Confirmations dans l’interface','In-app confirmations',notices)],()=>{notices.checked=true;notices.onchange();}),
    section('Confidentialité','Privacy','M12 3l8 3v5c0 5-4 8-8 10-4-2-8-5-8-10V6z',[storageText,$('clear-history')]),
    section('Sécurité','Security','M12 3l8 3v5c0 5-4 8-8 10-4-2-8-5-8-10V6z',[element('p','settings-note',label('Les profils Windows partagent la bibliothèque locale. Sur le site public, les listes et favoris de ce navigateur restent sur cet appareil.','Windows profiles share the local music library. On the public site, this browser’s playlists and favorites stay on this device.'))]),
    section('Raccourcis clavier','Keyboard shortcuts','M3 6h18v12H3z M6 10h12M7 14h10',[keyboard]),
    section('À propos','About','M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z M12 11v6m0-10h.01',[about,updatePanel,$('settings-install'),installedNote])
  ];
  page.replaceChildren(...sectionsToShow);
  sections.find(({items})=>items.includes(updatePanel)).button.addEventListener('click',()=>{
    if(desktop){
      if(updateBusy)return;
      desktop.state().then(state=>{
        if(updateBusy)return;
        syncDesktopUpdate(state);
        if(updatePhase==='idle')checkForUpdate();
      }).catch(()=>showUpdate('error'));
    }else checkForUpdate();
  });
  let active='interface';
  function filter(){
    const terms=normalize(search.value.trim()).split(/\s+/).filter(Boolean);
    let count=0;
    for(const {panel,heading,items,group} of sections){
      const title=normalize(heading.textContent);
      const visible=items.filter(item=>{
        if(item.classList.contains('local-server-controls')&&document.body.classList.contains('public-catalogue'))return false;
        const haystack=title+' '+normalize(item.textContent);
        return terms.every(term=>haystack.includes(term));
      });
      for(const item of items)item.classList.toggle('settings-filtered',terms.length>0&&!visible.includes(item));
      panel.hidden=terms.length ? !visible.length : group!==active;
      if(!panel.hidden)count++;
    }
    for(const [group,button] of groups)button.setAttribute('aria-pressed',String(group===active&&!terms.length));
    $('settings-empty').hidden=Boolean(count);
  }
  search.oninput=filter;
  filter();
  window.spicifySettings={add(id,fr,en,description,actions){
    const buttons=actions.map(([title,run])=>{
      const button=element('button','',title);button.type='button';button.onclick=run;return button;
    });
    const category=section(fr,en,'M4 5h16v14H4z M8 9h8 M8 13h8',[element('p','settings-note',description),...buttons]);
    category.dataset.settingsId=id;page.append(category);filter();
  }, focus(selector){
    const target=page.querySelector(selector);
    const entry=sections.find(({panel})=>panel.contains(target));
    if(!entry)return;
    groups.get(entry.group).click();
    target.scrollIntoView({block:'nearest'});
  }};

  const labButton=$('open-audio-lab');
  labButton.onclick=function loadAudioLab(){
    if(labButton.getAttribute('aria-busy')==='true')return;
    labButton.setAttribute('aria-busy','true');
    soundEngine.requestLab(true);
    const script=document.createElement('script');
    script.src='./audio-lab.js?v=730.1';
    const failed=()=>{
      labButton.removeAttribute('aria-busy');
      soundEngine.requestLab(false);
      script.remove();
      notice(label('Audio Lab est indisponible. Réessaie dans un instant.','Audio Lab is unavailable. Try again shortly.'));
    };
    script.onerror=failed;
    script.onload=()=>{
      if(labButton.onclick===loadAudioLab){failed();return;}
      labButton.removeAttribute('aria-busy');
      labButton.click();
    };
    document.head.append(script);
  };

  const canvas=$('audio-visualizer'), draw=canvas.getContext('2d');
  let frame=0, previous=0, frequencies, wave;
  const onScreen=()=>stage.open && !stage.classList.contains('focus-mode') && stage.dataset.mode!=='ambient' &&
    settings.visualizer!=='off' && !document.hidden;
  function syncVisualizer(){
    canvas.hidden=!onScreen();
    $('visualizer-note').hidden=canvas.hidden||Boolean(soundEngine.analyser);
    if(canvas.hidden){cancelAnimationFrame(frame);frame=0;return;}
    if(!frame)frame=requestAnimationFrame(visualize);
  }
  function visualize(now){
    if(!onScreen()){frame=0;return;}
    frame=requestAnimationFrame(visualize);
    const analyser=soundEngine.analyser;
    $('visualizer-note').hidden=Boolean(analyser);
    if(!analyser||!draw||now-previous<33)return;
    previous=now;
    const {width:w,height:h}=canvas;
    if(!frequencies||frequencies.length!==analyser.frequencyBinCount){
      frequencies=new Uint8Array(analyser.frequencyBinCount);wave=new Uint8Array(analyser.fftSize);
    }
    draw.clearRect(0,0,w,h);
    draw.strokeStyle=draw.fillStyle=getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#a78bfa';
    const type=settings.visualizer;
    if(type==='wave'||type==='minimal'){
      analyser.getByteTimeDomainData(wave);
      draw.beginPath();draw.lineWidth=type==='minimal'?2:3;
      for(let i=0;i<wave.length;i+=4)draw[i===0?'moveTo':'lineTo'](w*i/(wave.length-1),h/2+(wave[i]-128)*(type==='minimal'?h*.18:h*.46)/128);
      draw.stroke();
      return;
    }
    analyser.getByteFrequencyData(frequencies);
    const bars=type==='immersive'?80:48;
    for(let i=0;i<bars;i++){
      const bin=Math.max(1,Math.floor((frequencies.length*.8)**(i/bars)));
      const level=frequencies[bin]/255;
      if(type==='circle'){
        const angle=i*Math.PI*2/bars,center=w/2,radius=h*.21;
        draw.beginPath();draw.lineWidth=2;
        draw.moveTo(center+Math.cos(angle)*radius,h/2+Math.sin(angle)*radius);
        draw.lineTo(center+Math.cos(angle)*(radius+level*h*.24),h/2+Math.sin(angle)*(radius+level*h*.24));
        draw.stroke();
      }else{
        draw.globalAlpha=type==='immersive'?.22+.78*level:1;
        draw.fillRect(i*w/bars,h-level*h*.92,w/bars-2,level*h*.92);
      }
    }
    draw.globalAlpha=1;
  }
  $('fullscreen').addEventListener('click',()=>{soundEngine.prepare();syncVisualizer();});
  $('stage-focus').addEventListener('click',syncVisualizer);
  window.addEventListener('spicify:stage-mode',syncVisualizer);
  stage.addEventListener('close',syncVisualizer);
  document.addEventListener('visibilitychange',syncVisualizer);
  let infoRequest=0;
  window.addEventListener('spicify:lyrics-track',({detail:track})=>{
    const request=++infoRequest;
    showSource();
    if(!track)return;
    soundEngine.details(deckTrack.get(audio)||track).then(info=>{
      if(request!==infoRequest||current!==track.id)return;
      showSource(info);
      const panels=$('now-info');
      const format=info.format||info.mime||track.filename?.split('.').pop()?.toUpperCase();
      const specs=[
        [label('Format','Format'),format],[label('Codec','Codec'),info.codec],
        [label('Débit','Bitrate'),info.bitrate?Math.round(info.bitrate/1000)+' kb/s':null],
        [label('Échantillonnage','Sample rate'),info.sampleRate?info.sampleRate+' Hz':null],
        [label('Canaux','Channels'),info.channels],[label('Profondeur','Bit depth'),info.bits?info.bits+' bits':null],
        [label('Taille','Size'),info.size?(info.size/1048576).toFixed(2)+' '+label('Mo','MB'):null],
        [label('Qualité de la source','Source quality'),typeof info.lossless==='boolean'?(info.lossless?'Lossless':label('Avec pertes','Lossy')):null],
        ['ReplayGain',Number.isFinite(info.replayGain)?info.replayGain+' dB':null],
      ];
      for(const [name,value] of specs)if(value)panels.append(element('dt','',name),element('dd','',value));
    });
  });
})();
