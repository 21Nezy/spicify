(() => {
  const limits={name:48,profiles:24,importBytes:12_000};
  const colorKeys=['bg','panel','raised','ink','muted','accent'];
  const fonts={system:'system-ui, sans-serif',humanist:'"Segoe UI", "Helvetica Neue", sans-serif',rounded:'ui-rounded, "Segoe UI", sans-serif'};
  const palette=(bg,panel,raised,ink,muted,accent)=>({bg,panel,raised,ink,muted,accent,font:'system',radius:16,scale:100});
  const presets={
    Signature:palette('#101019','#191924','#242438','#f7f5ff','#bdbbd0','#c3a6ff'),
    Midnight:palette('#11141d','#191e29','#252c39','#eff4ff','#bac7db','#a1b9ff'),
    AMOLED:palette('#000000','#101010','#1d1d1d','#ffffff','#bfbfbf','#bea5ff'),
    Aurora:palette('#0d171d','#15232d','#213140','#e9fbff','#a2c6d0','#87e7d9'),
    Frost:palette('#eaf1f8','#f9fcff','#e1eaf4','#142331','#41566c','#6642aa'),
    Crimson:palette('#1b1017','#281923','#382631','#fff1f6','#e1b5c5','#f88fae'),
    Ocean:palette('#091722','#112537','#1d3448','#e6f4ff','#9abccf','#86cdff'),
    Monochrome:palette('#131313','#202020','#2c2c2c','#f5f5f5','#c6c6c6','#f3f3f3'),
    Sunset:palette('#1b1314','#2a1c20','#402832','#fff2e5','#dec0b1','#ffb278'),
    Glass:{...palette('#11141d','#182233','#293648','#f2f7ff','#b9cdde','#9dc6ff'),finish:'glass',dynamic:18},
    Adaptive:{...palette('#14151b','#1b2029','#2a303b','#f4f4fa','#bec6d1','#b9d1ff'),finish:'adaptive',dynamic:32}
  };
  function validTheme(value){
    const theme=window.spicifyStudioPreferences.validate('studio-active',value);
    if(!theme)throw Error('Paramètres de thème invalides.');
    return theme;
  }
  function loadProfiles(){
    const stored=read('studio-themes',[]);
    if(!Array.isArray(stored))return [];
    return stored.slice(0,limits.profiles).flatMap(item=>{
      try{
        if(typeof item.name==='string'&&item.name.trim()&&item.name.length<=limits.name)
          return [{name:item.name,theme:validTheme(item.theme)}];
      }catch{}
      return [];
    });
  }
  let profiles=loadProfiles();
  const html=document.documentElement;
  let previousActive;
  try{const saved=read('studio-active',null);if(saved)previousActive=validTheme(saved);}catch{}
  let active=previousActive;
  let draft={...(active||presets.Signature)}, original={...draft}, past=[], future=[];
  const dialog=element('dialog','studio-design','');
  dialog.id='design-studio';
  dialog.setAttribute('aria-labelledby','studio-design-title');
  const menu=$('account-menu');
  function button(label,action){
    const node=element('button','',label);node.type='button';node.onclick=action;return node;
  }
  const title=element('h2','','Studio Spicify');title.id='studio-design-title';
  const header=element('div','studio-title','');
  header.append(title,button('Fermer',()=>dialog.close()));
  const grid=element('div','studio-grid','');
  const preview=element('section','studio-preview','');
  const sampleCover=element('img','','');sampleCover.alt='';
  const sampleTitle=element('strong','','');
  const sampleArtist=element('span','','');
  const sampleStatus=element('p','','');
  preview.append(sampleCover,sampleTitle,sampleArtist,sampleStatus);
  const fields=element('div','studio-fields','');
  const controls={};
  function field(label,control){
    const item=element('label','studio-field',label);
    item.append(control);return item;
  }
  function changes(next){
    past.push(draft);if(past.length>30)past.shift();
    future=[];draft=next;sync();
  }
  for(const [key,label] of [['bg','Arrière-plan'],['panel','Surface'],['raised','Commandes'],['ink','Texte'],['muted','Texte secondaire'],['accent','Accent']]){
    const input=element('input','','');input.type='color';controls[key]=input;
    input.oninput=()=>{draft={...draft,[key]:input.value};paint(draft);};
    input.onpointerdown=()=>{original={...draft};};
    input.onfocus=()=>{original={...draft};};
    input.onchange=()=>{const next={...draft};draft=original;changes(next);original={...draft};};
    fields.append(field(label,input));
  }
  const font=element('select','','');
  font.append(new Option('Système','system'),new Option('Humaniste','humanist'),new Option('Arrondie','rounded'));
  controls.font=font;font.onchange=()=>changes({...draft,font:font.value});
  fields.append(field('Police',font));
  const finish=element('select','','');
  finish.append(new Option('Mat','matte'),new Option('Verre','glass'),new Option('Adaptatif','adaptive'));
  controls.finish=finish;
  finish.onchange=()=>changes({...draft,finish:finish.value,dynamic:draft.dynamic??25});
  fields.append(field('Finition',finish));
  const dynamic=element('input','','');dynamic.type='range';dynamic.min=0;dynamic.max=45;
  controls.dynamic=dynamic;
  dynamic.onchange=()=>changes({...draft,finish:draft.finish||'matte',dynamic:Number(dynamic.value)});
  fields.append(field('Couleurs de pochette',dynamic));
  for(const [key,title,min,max] of [['radius','Arrondis',0,28],['scale','Taille du texte',90,115]]){
    const input=element('input','','');input.type='range';input.min=min;input.max=max;input.step=1;
    controls[key]=input;input.onchange=()=>changes({...draft,[key]:Number(input.value)});
    fields.append(field(title,input));
  }
  grid.append(preview,fields);
  const status=element('p','studio-status','');status.setAttribute('role','status');
  const catalogue=element('select','','');catalogue.setAttribute('aria-label','Thème officiel ou enregistré');
  function options(){
    const selected=catalogue.value;
    catalogue.replaceChildren(new Option('Choisir un thème',''),
      ...Object.keys(presets).map(name=>new Option(name,'preset:'+name)),
      ...profiles.map((item,index)=>new Option(item.name,'profile:'+index)));
    if([...catalogue.options].some(option=>option.value===selected))catalogue.value=selected;
  }
  catalogue.onchange=()=>{
    const [kind,value]=catalogue.value.split(':');
    const theme=kind==='preset'?presets[value]:kind==='profile'?profiles[Number(value)]?.theme:null;
    if(theme)changes({...theme});
  };
  const toolbar=element('div','studio-toolbar','');
  const undo=button('Annuler',()=>{if(past.length){future.push(draft);draft=past.pop();sync();}});
  const redo=button('Rétablir',()=>{if(future.length){past.push(draft);draft=future.pop();sync();}});
  toolbar.append(catalogue,undo,redo,button('Réinitialiser',()=>changes({...presets.Signature})));
  const name=element('input','','');name.maxLength=limits.name;name.placeholder='Nom du thème';name.setAttribute('aria-label','Nom du thème');
  function persist(){save('studio-themes',profiles);options();}
  function currentProfile(){return /^profile:\d+$/.test(catalogue.value)?Number(catalogue.value.split(':')[1]):-1;}
  function uniqueName(){const label=name.value.trim();if(!label)throw Error('Saisis un nom de thème.');return label;}
  const manage=element('div','studio-toolbar','');
  manage.append(name,button('Enregistrer',()=>{
    try{
      const label=uniqueName();
      const index=profiles.findIndex(item=>item.name.toLowerCase()===label.toLowerCase());
      if(index<0&&profiles.length>=limits.profiles)throw Error('Limite de 24 thèmes atteinte.');
      if(index>=0&&!confirm('Remplacer ce thème enregistré ?'))return;
      if(index<0)profiles.push({name:label,theme:{...draft}});else profiles[index]={name:label,theme:{...draft}};
      persist();catalogue.value='profile:'+(index<0?profiles.length-1:index);
      status.textContent='Thème enregistré.';
    }catch(error){status.textContent=error.message;}
  }),button('Renommer',()=>{
    try{
      const index=currentProfile();
      if(index<0||!profiles[index])throw Error('Sélectionne un thème enregistré.');
      const label=uniqueName();
      if(profiles.some((item,i)=>i!==index&&item.name.toLowerCase()===label.toLowerCase()))throw Error('Ce nom est déjà utilisé.');
      profiles[index].name=label;persist();status.textContent='Thème renommé.';
    }catch(error){status.textContent=error.message;}
  }),button('Supprimer',()=>{
    const index=currentProfile();
    if(index<0||!profiles[index]){status.textContent='Sélectionne un thème enregistré.';return;}
    if(!confirm('Supprimer ce thème enregistré ?'))return;
    profiles.splice(index,1);catalogue.value='';persist();status.textContent='Thème supprimé.';
  }));
  const transfers=element('div','studio-toolbar','');
  const picker=element('input','','');picker.type='file';picker.accept='.json,application/json';picker.hidden=true;
  picker.onchange=async()=>{
    const file=picker.files[0];picker.value='';
    if(!file)return;
    try{
      if(file.size>limits.importBytes)throw Error('Fichier de thème trop volumineux.');
      const data=JSON.parse(await file.text());
      if(data?.format!=='spicify-theme'||data.version!==1||Object.keys(data).some(key=>!['format','version','name','theme'].includes(key)))throw Error('Fichier de thème invalide.');
      changes(validTheme(data.theme));
      if(typeof data.name==='string')name.value=data.name.slice(0,limits.name);
      status.textContent='Thème importé dans l’aperçu.';
    }catch(error){status.textContent=error.message;}
  };
  transfers.append(picker,button('Importer',()=>picker.click()),button('Exporter',()=>{
    const data={format:'spicify-theme',version:1,name:name.value.trim()||'Spicify',theme:draft};
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const a=element('a','','');a.href=url;a.download='spicify-theme.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1200);
  }),button('Appliquer le thème',()=>{
    active={...draft};save('studio-active',active);paint(active);status.textContent='Thème appliqué.';
  }),button('Revenir au thème du lecteur',()=>{
    active=null;save('studio-active',null);paint(null);dialog.close();
  }));
  function luminance(hex){
    const parts=hex.slice(1).match(/../g).map(part=>parseInt(part,16)/255);
    return parts.map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4)
      .reduce((sum,value,index)=>sum+value*[.2126,.7152,.0722][index],0);
  }
  function paint(theme){
    if(!theme){delete html.dataset.studioTheme;delete html.dataset.studioFinish;return;}
    html.dataset.studioTheme='active';
    html.dataset.studioFinish=theme.finish||'matte';
    html.style.setProperty('--studio-dynamic',(theme.dynamic??0)+'%');
    for(const key of colorKeys)html.style.setProperty('--studio-'+key,theme[key]);
    html.style.setProperty('--studio-font',fonts[theme.font]);
    html.style.setProperty('--studio-scheme',luminance(theme.bg)>.4?'light':'dark');
    html.style.setProperty('--studio-radius',theme.radius+'px');
    html.style.setProperty('--studio-scale',theme.scale+'%');
    const values=[luminance(theme.ink),luminance(theme.panel)];
    const ratio=(Math.max(...values)+.05)/(Math.min(...values)+.05);
    sampleStatus.textContent='Contraste du texte : '+ratio.toFixed(1)+' / 1'+(ratio<4.5?' · Lisibilité à améliorer':'');
  }
  function sync(){
    for(const [key,control] of Object.entries(controls))control.value=draft[key]??(key==='finish'?'matte':0);
    undo.disabled=!past.length;redo.disabled=!future.length;
    paint(draft);
  }
  const utility=element('section','studio-utility','');
  utility.append(element('h3','','Minuteur de sommeil'));
  const sleepOptions=element('select','','');
  sleepOptions.setAttribute('aria-label','Durée du minuteur');
  for(const minutes of [5,10,15,30,45,60])sleepOptions.add(new Option(minutes+' min',String(minutes)));
  sleepOptions.add(new Option('Fin du morceau','track'));
  sleepOptions.add(new Option('Durée personnalisée','custom'));
  const customMinutes=element('input','','');
  customMinutes.type='number';customMinutes.min=1;customMinutes.max=240;customMinutes.step=1;
  customMinutes.value=20;customMinutes.hidden=true;
  customMinutes.setAttribute('aria-label','Durée personnalisée en minutes');
  sleepOptions.onchange=()=>{customMinutes.hidden=sleepOptions.value!=='custom';};
  const sleepText=element('p','studio-status','');sleepText.setAttribute('role','status');
  const fadeOption=element('input','','');fadeOption.type='checkbox';
  const fadeLabel=element('label','studio-field','Fondu de 4 secondes');
  fadeLabel.append(fadeOption);
  let alarm,fadeAlarm,fadeInterval,deadline=0,trackDeadline=null,displayTimer,gain=1,wantFade=false;
  const fadeMs=4000;
  window.spicifySleepAtTrackEnd=()=>trackDeadline!==null&&trackDeadline===current;
  window.spicifySleepFading=()=>gain<1;
  window.spicifySleepGain=()=>gain;
  function setSleepGain(value){
    if(value===gain)return;
    gain=value;
    if(!transition)setDeckVolume(audio,settings.volume);
  }
  function applySleepFade(milliseconds){
    const supported=!spicifyIOS||soundEngine?.context?.state==='running';
    const next=wantFade&&supported&&!audio.paused?Math.min(1,Math.max(0,milliseconds/fadeMs)):1;
    if(next<1&&transition)stopFade();
    setSleepGain(next);
  }
  function resetSleep(){
    if(window.spicifySleepAtTrackEnd())audio.loop=settings.repeat==='one'||settings.repeat===true;
    clearTimeout(alarm);clearTimeout(fadeAlarm);clearInterval(fadeInterval);
    deadline=0;trackDeadline=null;wantFade=false;setSleepGain(1);
    sleepText.textContent='Minuteur arrêté.';
  }
  function stopForSleep(){
    pausePlayback();
    resetSleep();
    sleepText.textContent='Lecture mise en pause par le minuteur.';
  }
  function updateSleep(){
    if(!deadline)return;
    const remaining=Math.ceil((deadline-Date.now())/1000);
    if(remaining<=0){stopForSleep();return;}
    sleepText.textContent='Arrêt dans '+Math.floor(remaining/60)+' min '+remaining%60+' s.';
  }
  function trackFade(event){
    if(event.target!==audio||!window.spicifySleepAtTrackEnd()||!Number.isFinite(audio.duration))return;
    applySleepFade((audio.duration-audio.currentTime)*1000);
  }
  utility.append(sleepOptions,customMinutes,fadeLabel,button('Démarrer',()=>{
    const minutes=sleepOptions.value==='custom'?customMinutes.valueAsNumber:Number(sleepOptions.value);
    if(sleepOptions.value==='custom'&&(!Number.isInteger(minutes)||minutes<1||minutes>240)){
      sleepText.textContent='Choisis une durée entière entre 1 et 240 minutes.';return;
    }
    resetSleep();
    wantFade=fadeOption.checked;
    if(sleepOptions.value==='track'){
      if(!current){sleepText.textContent='Lance un titre avant de choisir la fin du morceau.';return;}
      stopFade();trackDeadline=current;audio.loop=false;sleepText.textContent='Arrêt à la fin de ce morceau.';return;
    }
    const delay=minutes*60_000;
    deadline=Date.now()+delay;alarm=setTimeout(stopForSleep,delay);updateSleep();
    if(wantFade)fadeAlarm=setTimeout(()=>{
      if(!deadline)return;
      applySleepFade(deadline-Date.now());
      fadeInterval=setInterval(()=>applySleepFade(deadline-Date.now()),80);
    },Math.max(0,delay-fadeMs));
  }),button('Arrêter',resetSleep),sleepText);
  for(const name of ['timeupdate','seeked','playing'])document.addEventListener(name,trackFade,true);
  document.addEventListener('ended',event=>{if(trackDeadline&&event.target===audio&&current===trackDeadline)stopForSleep();},true);
  window.addEventListener('spicify:before-track-change',()=>{if(trackDeadline)resetSleep();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateSleep();});
  dialog.addEventListener('close',()=>clearInterval(displayTimer));
  const openVisualizer=button(uiLanguage==='en'?'Open visualizer':'Ouvrir le visualiseur',()=>{
    dialog.close();
    $('open-audio-lab').click();
  });
  dialog.append(header,toolbar,grid,manage,transfers,status,utility,openVisualizer);
  document.body.append(dialog);
  $('open-studio').onclick=()=>{
    menu.open=false;
    const track=tracks().find(item=>item.id===current);
    sampleCover.src=track?.artwork||'./spicify-black-192.png';
    sampleTitle.textContent=track?.title||'Aperçu du lecteur';
    sampleArtist.textContent=track?.artist||'Bibliothèque Spicify';
    draft={...(active||presets.Signature)};original={...draft};past=[];future=[];
    status.textContent='';
    options();sync();dialog.showModal();clearInterval(displayTimer);displayTimer=setInterval(updateSleep,5000);
  };
  dialog.addEventListener('close',()=>paint(active));
  window.addEventListener('spicify:studio-sync',event=>{
    if(event.detail.includes('studio-themes')){
      profiles=loadProfiles();
      catalogue.value='';
      options();
    }
    if(event.detail.includes('studio-active')){
      active=window.spicifyStudioPreferences.validate('studio-active',read('studio-active',null));
      if(!dialog.open)paint(active);
    }
  });
  if(active)paint(active);
})();
