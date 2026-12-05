(()=>{
  const copy=(fr,en)=>uiLanguage==='en'?en:fr;
  const node=(tag,text='',className='')=>element(tag,className,text);
  const dialog=node('dialog','','ultimate-panel');
  const title=node('h2');title.id='ultimate-title';
  dialog.setAttribute('aria-labelledby',title.id);
  const main=node('div','','ultimate-content');
  let trigger,request=0;
  function button(label,run,className=''){
    const item=node('button',label,className);item.type='button';item.onclick=run;return item;
  }
  const close=button(copy('Fermer','Close'),()=>dialog.close());
  const header=node('header');header.append(title,close);dialog.append(header,main);
  document.body.append(dialog);
  dialog.addEventListener('close',()=>{if(!dialog.open)trigger?.focus({preventScroll:true});});
  const names={
    control:copy('Centre de contrôle','Control Center'),guide:copy('Premiers pas','Getting started'),help:copy('Aide Spicify','Spicify Help')
  };
  function open(which,source=document.activeElement){
    if(!dialog.open)trigger=source;
    request++;
    title.textContent=names[which];main.replaceChildren();
    if(!dialog.open)dialog.showModal();
    if(which==='control')controls();
    if(which==='guide')guide();
    if(which==='help')help();
  }
  function go(id,after){
    const target=$(id);
    if(!target||target.disabled)return;
    dialog.close();
    target.click();
    after?.();
  }
  function label(text,control){
    const item=node('label',text,'ultimate-field');item.append(control);return item;
  }
  function mirror(source,change){
    const select=node('select');
    for(const option of source.options)select.add(new Option(option.textContent,option.value,false,option.selected));
    for(let i=0;i<source.options.length;i++)select.options[i].disabled=source.options[i].disabled;
    select.value=source.value;
    select.onchange=()=>{
      source.value=select.value;
      source.dispatchEvent(new Event('change'));
      change?.();
    };
    return select;
  }
  function studio(detail){
    go('open-studio',()=>{
      const target=document.querySelector('#design-studio '+detail);
      if(target instanceof HTMLDetailsElement)target.open=true;
      target?.scrollIntoView({block:'nearest'});
      if(target?.matches('input,select,button'))target.focus();
      else target?.querySelector('summary,input,select,button')?.focus();
    });
  }
  function localTracks(){
    dialog.close();
    document.querySelector('.side [data-view=local]').click();
  }
  function focusPlayer(){
    go('fullscreen',()=>{
      const stage=$('player-stage');
      const mode=stage.querySelector('.stage-display-mode');
      if([...mode.options].some(option=>option.value==='focus')){
        mode.value='focus';mode.dispatchEvent(new Event('change'));
      }else if([...mode.options].some(option=>option.value==='minimal')){
        mode.value='minimal';mode.dispatchEvent(new Event('change'));
      }
    });
  }
  function controls(){
    const grid=node('div','','ultimate-grid');
    const volume=node('input');volume.type='range';volume.min=0;volume.max=1;volume.step=.01;
    volume.value=$('volume').value;
    const volumeValue=node('output',Math.round(Number(volume.value)*100)+' %');
    volume.oninput=()=>{
      $('volume').value=volume.value;$('volume').dispatchEvent(new Event('input'));
      volumeValue.value=Math.round(Number(volume.value)*100)+' %';
    };
    const volumeLabel=label(copy('Volume','Volume'),volume);volumeLabel.append(volumeValue);
    const eq=node('input');eq.type='checkbox';eq.checked=$('eq-enabled').checked;
    eq.onchange=()=>{
      $('eq-enabled').checked=eq.checked;
      $('eq-enabled').dispatchEvent(new Event('change'));
    };
    grid.append(label(copy('Thème','Theme'),mirror($('theme'))),volumeLabel,label(copy('Égaliseur','Equalizer'),eq));
    const quality=document.querySelector('.source-quality-select');
    if(quality)grid.append(label(copy('Qualité en Wi-Fi · prochaine lecture','Wi-Fi quality · next playback'),mirror(quality)));
    const actions=node('div','','ultimate-actions');
    actions.append(
      button(copy('Disposition','Layout'),()=>studio('.studio-layout')),
      button(copy('Appareils et lecture active','Devices and active playback'),()=>go('open-connect')),
      button(copy('Titres hors ligne','Offline tracks'),localTracks),
      button(copy('Minuteur','Sleep timer'),()=>studio('[aria-label="Durée du minuteur"]')),
      button(copy('Concentration','Focus'),focusPlayer),
      button(copy('Visualiseur','Visualizer'),()=>go('open-audio-lab'))
    );
    main.append(grid,actions);
    if(!window.spicifyConnectActive){
      main.append(node('p',copy('Connecte-toi pour activer la session privée du profil social.','Sign in to enable a private session for your social profile.')));
      return;
    }
    const privacy=node('input');privacy.type='checkbox';privacy.disabled=true;
    const note=node('p','');note.setAttribute('role','status');
    main.append(label(copy('Session privée · activité sociale','Private session · social activity'),privacy),note);
    const generation=request;
    window.spicifySocialRequest('me',{}).then(({profile})=>{
      if(!dialog.open||generation!==request)return;
      privacy.checked=profile.privateSession;
      privacy.disabled=false;
    }).catch(()=>{note.textContent=copy('État de la session privée indisponible.','Private session status is unavailable.');});
    privacy.onchange=async()=>{
      const value=privacy.checked;privacy.disabled=true;note.textContent='';
      try{
        const {profile}=await window.spicifySocialRequest('profile',{privateSession:value});
        privacy.checked=profile.privateSession;
        note.textContent=copy('Préférence enregistrée.','Preference saved.');
      }catch{privacy.checked=!value;note.textContent=copy('Réessaie quand Connect est disponible.','Try again when Connect is available.');}
      finally{privacy.disabled=false;}
    };
  }
  const steps=[
    [copy('Compte et appareils','Account and devices'),copy('Connect synchronise ta bibliothèque et relie tes appareils. Le lecteur est accessible sans compte sur le site public.','Connect syncs your library and links your devices. The public player works without an account.'),()=>go('open-connect')],
    [copy('Thème et disposition','Theme and layout'),copy('Choisis les couleurs, la disposition et les raccourcis dans Studio.','Choose colors, layout, and shortcuts in Studio.'),()=>go('open-studio')],
    [copy('Lecture et qualité audio','Playback and audio quality'),copy('Ajuste le volume, la qualité et l’égaliseur dans le Centre de contrôle.','Adjust volume, quality, and equalizer in Control Center.'),()=>open('control')],
    [copy('Bibliothèque et aide','Library and help'),copy('Retrouve tes titres hors ligne, l’importation et les sauvegardes dans le centre d’aide.','Find offline tracks, importing, and backups in Help.'),()=>open('help')]
  ];
  function guide(){
    const step=Math.max(0,Math.min(steps.length-1,Math.trunc(Number(read('ultimate-tour-step',0)))||0));
    const [label,body,action]=steps[step];
    main.append(node('h3',label),node('p',body));
    const actions=node('div','','ultimate-actions');
    const visit=button(copy('Ouvrir','Open'),action,'ultimate-primary');
    const before=button(copy('Précédent','Previous'),()=>move(-1));before.disabled=step===0;
    const after=button(step<steps.length-1?copy('Suivant','Next'):copy('Terminer','Done'),()=>{
      if(step===steps.length-1)finish();else move(1);
    });
    actions.append(visit,before,after,button(copy('Passer','Skip'),finish));
    main.append(actions);
    function move(delta){save('ultimate-tour-step',step+delta);open('guide');main.querySelector('h3').setAttribute('tabindex','-1');main.querySelector('h3').focus();}
    function finish(){save('ultimate-tour-seen',true);dialog.close();}
  }
  const topics=[
    [copy('Importer et publier','Import and publish'),copy('Bibliothèque Pro affiche les imports en lot et leur statut de publication. Les actions d’administration requièrent un accès autorisé.','Library Pro shows batch imports and publication status. Administrative actions require authorized access.'),()=>go('manage-library')],
    [copy('Compte, sécurité et synchronisation','Account, security and sync'),copy('Ouvre Connect pour vérifier tes appareils, gérer ton compte et consulter le diagnostic de connexion.','Open Connect to check your devices, manage your account and view connection diagnostics.'),()=>go('open-connect')],
    [copy('Écouter hors ligne','Listen offline'),copy('Les titres que tu as téléchargés apparaissent dans Sur cet appareil.','Downloaded tracks appear in On this device.'),localTracks],
    [copy('Son et diagnostics','Audio and diagnostics'),copy('Le diagnostic audio indique l’état du lecteur quand la lecture échoue. Audio Lab affiche le signal du lecteur.','Audio diagnostics show the player state when playback fails. Audio Lab displays the playback signal.'),()=>go('open-audio-lab')],
    [copy('Personnalisation','Personalization'),copy('Studio réunit le thème, la disposition, les profils et le minuteur.','Studio brings together theme, layout, profiles and the sleep timer.'),()=>go('open-studio')],
    [copy('Sauvegardes et mises à jour','Backups and updates'),copy('Retrouve ta sauvegarde de profil dans Stockage. Sur Windows, Application Windows affiche les mises à jour disponibles.','Find profile backup in Storage. On Windows, the Windows Application section shows available updates.'),()=>go('settings',()=>focusSetting('.profile-backup-slot'))]
  ];
  function help(){
    const filter=node('input');filter.type='search';filter.autocomplete='off';
    const articles=node('div','','ultimate-topics');
    main.append(label(copy('Chercher dans l’aide','Search Help'),filter),articles,
      button(copy('Reprendre les premiers pas','Resume getting started'),()=>open('guide')));
    const results=node('p','');results.setAttribute('role','status');main.append(results);
    const render=()=>{
      const term=normalize(filter.value.trim());
      const visible=topics.filter(([label,body])=>normalize(label+' '+body).includes(term));
      articles.replaceChildren(...visible.map(([label,body,action])=>{
        const topic=node('article');
        topic.append(node('h3',label),node('p',body),button(copy('Ouvrir la rubrique','Open section'),action));return topic;
      }));
      results.textContent=visible.length?'':copy('Aucun article trouvé.','No articles found.');
    };
    filter.oninput=render;render();
  }
  window.spicifyUltimate={open};
  const panel=$('settings-dialog');
  const launch=button('☷',()=>open('control',launch),'settings-button');
  launch.id='open-ultimate-control';launch.setAttribute('aria-haspopup','dialog');
  launch.setAttribute('aria-label',names.control);launch.title=names.control;
  $('command-open').after(launch);
  const helpButton=button(names.help,()=>{panel.close();open('help',$('settings'));},'ultimate-help-button');
  $('close-settings').before(helpButton);
  const menu=$('account-menu');
  const quickHelp=button(names.help,()=>{menu.open=false;open('help',$('account-menu-trigger'));});
  menu.querySelector('.account-menu-items')?.append(quickHelp);
  if(!window.spicifyDesktop){
    const about=node('a',copy('Découvrir Spicify','About Spicify'));
    about.href='./about.html';menu.querySelector('.account-menu-items')?.append(about);
  }
  function focusSetting(selector){
    const section=panel.querySelector(selector)?.closest('.settings-category');
    const index=[...panel.querySelectorAll('.settings-category')].indexOf(section);
    if(index>=0)$('settings-nav').children[index]?.click();
  }
  const destination=(id,after)=>()=>{panel.close();go(id,after);};
  const panels=[
    ['studio','Studio','Studio',copy('Thèmes, disposition, profils et minuteur.','Themes, layout, profiles and sleep timer.'),
      [[copy('Ouvrir Studio','Open Studio'),destination('open-studio')]]],
    ['devices','Appareils','Devices',copy('Connect permet de choisir l’appareil qui lit la musique.','Connect lets you choose the device playing music.'),
      [[copy('Ouvrir Connect','Open Connect'),destination('open-connect')]]],
    ['intelligence','Intelligence','Intelligence',copy('Gère les recommandations, les radios et l’analyse locale.','Manage recommendations, radio and local analysis.'),
      [[copy('Ouvrir Intelligence','Open Intelligence'),destination('open-intelligence')]]],
    ['social','Social','Social',copy('Gère ton profil et la visibilité de ton activité.','Manage your profile and activity visibility.'),
      [[copy('Ouvrir la communauté','Open Community'),()=>{panel.close();window.spicifySocialProfile?.();}]]],
    ['accessibility','Accessibilité','Accessibility',copy('Adapte la taille du texte et la densité de l’interface.','Adjust text size and interface density.'),
      [[copy('Zoom et densité','Zoom and density'),()=>focusSetting('#zoom-heading')],
       [copy('Animations','Motion settings'),()=>focusSetting('#motion')]]],
    ['diagnostics','Diagnostics','Diagnostics',copy('Consulte le signal audio ou vérifie la connexion entre appareils.','Inspect audio output or check the connection between devices.'),
      [['Audio Lab',destination('open-audio-lab')],
       [copy('Diagnostic Connect','Connect diagnostics'),destination('open-connect',()=>{$('connect-diagnostics').open=true;})]]]
  ];
  for(const [id,fr,en,description,links] of panels)window.spicifySettings?.add(id,fr,en,description,links);
  const entry=button(names.guide,()=>open('guide',entry));
  entry.id='ultimate-tour-entry';
  const seen=()=>read('ultimate-tour-seen',false)===true;
  const addEntry=()=>{
    if(!seen()&&!entry.isConnected)document.querySelector('.collection-head > div')?.append(entry);
  };
  addEntry();
  dialog.addEventListener('close',()=>{if(seen())entry.remove();});
  const query=new URLSearchParams(location.search);
  const deepLink=query.get('connect')==='1'?()=>$('open-connect').click():query.get('help')==='1'?()=>open('help'):null;
  if(deepLink){
    if(document.body.classList.contains('authenticated'))deepLink();
    else window.addEventListener('spicify:desktop-catalogue',deepLink,{once:true});
  }
})();
