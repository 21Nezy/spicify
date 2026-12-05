(() => {
  const local=(fr,en)=>uiLanguage==='en'?en:fr;
  const dialog=$('command-center');
  const search=$('command-search');
  const results=$('command-results');
  let active=0, buttons=[], priorFocus;
  const runButton=id=>() => $(id).click();
  const go=view=>() => document.querySelector('.side [data-view="'+view+'"]').click();
  const theme=value=>()=>{
    $('theme').value=value;
    $('theme').dispatchEvent(new Event('change'));
  };
  const viewCommands=[
    ['home','Accueil'],['all','Tous les titres'],['albums','Albums'],['artists','Artistes'],
    ['favorites','Favoris'],['history','Historique'],['local','Sur cet appareil'],['online','En ligne'],
  ];
  function commands(){
    const playing=tracks().find(track=>track.id===current);
    return [
      {title:audio.paused?t('Lecture'):t('Pause'),keys:'play pause écouter',group:local('Lecture','Playback'),run:runButton('play'),disabled:$('play').disabled},
      {title:t('Morceau suivant'),keys:'skip next',group:local('Lecture','Playback'),run:runButton('next'),disabled:!playing},
      {title:t('Morceau précédent'),keys:'previous',group:local('Lecture','Playback'),run:runButton('prev'),disabled:!playing},
      {title:t('Paroles en plein écran'),keys:'lyrics karaoke',group:local('Lecture','Playback'),run:runButton('open-lyrics'),disabled:!playing},
      {title:t('File d’attente'),keys:'queue',group:local('Lecture','Playback'),run:runButton('queue-open')},
      {title:local('Rechercher une musique','Search for music'),keys:'song artiste',group:local('Bibliothèque','Library'),run:()=>$('search').focus()},
      {title:t('Créer une playlist'),keys:'create new',group:local('Bibliothèque','Library'),run:runButton('new-playlist')},
      {title:'Spicify Connect',keys:'sync appareils devices transfert',group:'Spicify',run:runButton('open-connect')},
      {title:'Audio Lab',keys:'audio égaliseur lufs spectrum waveform',group:'Spicify',run:runButton('open-audio-lab')},
      {title:'Studio Spicify',keys:'studio personnalisation design',group:'Spicify',run:runButton('open-studio')},
      ...[['control',local('Centre de contrôle','Control Center'),'volume eq theme'],['help',local('Aide Spicify','Spicify Help'),'aide diagnostic help'],
        ['guide',local('Premiers pas','Getting started'),'tutoriel onboarding']].map(([id,title,keys])=>
        ({title,keys,group:'Spicify',run:()=>window.spicifyUltimate?.open(id)})),
      {title:t('Paramètres'),keys:'settings réglages',group:'Spicify',run:runButton('settings')},
      {title:t('Récap d’écoute'),keys:'listening recap',group:'Spicify',run:runButton('open-recap')},
      ...viewCommands.map(([view,name])=>({title:t(name),keys:view,group:local('Aller à','Go to'),run:go(view)})),
      ...[...$('theme').options].map(option=>({title:t('Thème')+' · '+option.text,keys:'theme appearance aspect',group:'Spicify Themes',run:theme(option.value)})),
    ];
  }
  function mediaMatches(terms) {
    if(!terms.length)return [];
    const matches=text=>terms.every(word=>normalize(text).includes(word));
    const library=tracks();
    const related=[];
    for(const track of library){
      if(!matches([track.title,track.artist,track.album].join(' ')))continue;
      related.push({title:track.title,group:local('Morceaux','Tracks')+' · '+track.artist,run:()=>playTrack(track)});
      if(related.length===6)break;
    }
    for(const [kind,title] of [['albums',local('Albums','Albums')],['artists',local('Artistes','Artists')]]){
      const groups=window.spicifyNavigation.groups(kind,library).filter(group=>matches(group.name)).slice(0,4);
      for(const group of groups)related.push({title:group.name,group:title,run:()=>window.spicifyNavigation.open(kind,group)});
    }
    for(const list of playlists.filter(item=>matches(item.name)).slice(0,4)){
      related.push({title:list.name,group:'Playlists',run:()=>{
        $('search').value='';groupSelection=null;view=list.id;render();
      }});
    }
    return related;
  }
  function mark(index){
    active=Math.max(0,Math.min(index,buttons.length-1));
    buttons.forEach((button,id)=>button.classList.toggle('is-current',id===active));
    if(buttons.length)buttons[active].scrollIntoView({block:'nearest'});
  }
  function renderCommands(){
    const terms=normalize(search.value).trim().split(/\s+/).filter(Boolean);
    const matches=[...commands().filter(item=>!item.disabled&&terms.every(word=>normalize(item.title+' '+item.keys+' '+item.group).includes(word))),
      ...mediaMatches(terms)];
    buttons=matches.map(item=>{
      const button=element('button','command-item','');
      button.type='button';
      button.append(element('strong','',item.title),element('small','',item.group));
      button.onclick=()=>{
        dialog.close();
        priorFocus=null;
        if(item.group!==local('Lecture','Playback') || item.title===t('File d’attente') || item.title===t('Paroles en plein écran')){
          if(stage.open)stage.close();
          const lyrics=$('lyrics-dialog');
          if(lyrics.open && item.title!==t('Paroles en plein écran'))lyrics.close();
        }
        item.run();
      };
      return button;
    });
    results.replaceChildren(...buttons);
    if(!buttons.length)results.append(element('p','empty',local('Aucune commande trouvée.','No commands found.')));
    mark(0);
  }
  function open(){
    if(dialog.open){dialog.close();return;}
    priorFocus=document.activeElement;
    search.value='';
    dialog.showModal();
    renderCommands();
    search.focus();
  }
  $('command-open').onclick=open;
  document.addEventListener('keydown',event=>{
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){
      event.preventDefault();
      if(document.body.classList.contains('authenticated'))open();
    }
  });
  search.addEventListener('input',renderCommands);
  dialog.addEventListener('keydown',event=>{
    if(!buttons.length)return;
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();
      const direction=event.key==='ArrowDown'?1:-1;
      const focusIndex=buttons.indexOf(document.activeElement);
      const next=((focusIndex>=0?focusIndex:active)+direction+buttons.length)%buttons.length;
      mark(next);
      if(focusIndex>=0)buttons[next].focus();
    }else if(event.key==='Enter'&&document.activeElement===search){event.preventDefault();buttons[active].click();}
  });
  dialog.addEventListener('close',()=>priorFocus?.focus());
})();
