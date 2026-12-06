(() => {
  const phone=matchMedia('(max-width:760px), (pointer:coarse) and (max-width:900px), (pointer:coarse) and (max-height:520px)');
  if(window.spicifyDesktop)return;
  const nav=document.querySelector('.mobile-navigation'), scroller=document.querySelector('.collection');
  const search=$('search'), stage=$('player-stage');
  const node=(tag,cls,label='')=>element(tag,cls,label);
  const button=(label,fn)=>{const b=node('button','',label);b.type='button';b.onclick=fn;return b;};
  const paths={home:'M3 11 12 3l9 8v9h-6v-6H9v6H3z',search:'M21 21l-5-5m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0',library:'M4 4v16m5-16v16m5-16 5 16',profile:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 0 1 16 0'};
  function icon(name){
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    for(const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(key,value);
    path.setAttribute('d',paths[name]);svg.append(path);return svg;
  }
  const favoriteTab=nav.querySelector('[data-mobile-view=favorites]');
  favoriteTab.dataset.mobileView='profile';favoriteTab.textContent=t('Profil');nav.append(favoriteTab);
  for(const item of nav.querySelectorAll('button'))item.replaceChildren(icon(item.dataset.mobileView),document.createTextNode(item.textContent.trim()));
  nav.setAttribute('aria-label',t('Navigation principale'));
  const profile=node('section','phone-profile');
  const accountName=node('h1','','Profil');
  const profileLinks=node('div','phone-profile-links');
  profile.append(node('div','phone-profile-mark'),accountName,profileLinks);
  scroller.prepend(profile);
  const contextTitle=node('span','phone-context-title');
  const avatar=button('',()=>navigate('profile'));avatar.className='phone-avatar';avatar.setAttribute('aria-label',t('Profil'));avatar.append(icon('profile'));
  document.querySelector('.top-actions').prepend(avatar);
  const bar=node('div','phone-mini');
  bar.hidden=true;
  const image=node('img','');image.alt='';
  const title=node('strong',''),artist=node('small',''),copy=node('span','phone-copy');
  copy.append(title,artist);
  const open=button('',()=>$('fullscreen').click());open.className='phone-open';open.setAttribute('aria-label','Ouvrir le lecteur');open.append(image,copy);
  const favorite=node('button','');favorite.type='button';
  favorite.className='favorite-button phone-favorite';
  const play=button('▶',()=>{
    const saved=!current&&tracks().find(item=>item.id===lastPosition?.id);
    if(saved)playTrack(saved,lastPosition.seconds);
    else $('play').click();
  }),next=button('⏭',()=>$('next').click());
  next.setAttribute('aria-label','Suivant');
  const progress=node('progress','');progress.max=1;progress.setAttribute('aria-label','Progression');
  bar.append(open,favorite,play,next,progress);nav.before(bar);
  const back=button('←',()=>window.history.back());back.id='phone-back';back.setAttribute('aria-label','Retour');
  document.querySelector('.top-start').prepend(back,contextTitle);
  let page='home', applying=false, last, pendingScroll, searchTimer, modalDepth=0;
  let collectionDownloadRunning=false;
  const tabPositions=new Map(), tabRoutes=new Map();
  const tabLabels={home:'Accueil',search:'Recherche',library:'Bibliothèque',profile:'Profil'};
  function tactile(){
    if(read('phone-haptics',false)&&typeof navigator.vibrate==='function')navigator.vibrate(12);
  }
  const historyKey='spicifyPhone';
  const route=()=>({page,view,query:search.value,group:groupSelection?.name||'',groupId:groupSelection?.id||'',scroll:scroller.scrollTop});
  const key=value=>[value.page,value.view,value.groupId||value.group].join('|');
  function write(replace=false){
    if(!phone.matches||applying)return;
    const snapshot=route(), previous=window.history.state?.[historyKey];
    if(previous?.modal)return;
    if(!replace&&previous&&key(snapshot)!==key(previous)){
      window.history.replaceState({[historyKey]:last||previous},'');
      window.history.pushState({[historyKey]:snapshot},'');
    }else window.history.replaceState({[historyKey]:snapshot},'');
    last=snapshot;
    document.body.dataset.phonePage=page;
    contextTitle.textContent=t(tabLabels[page]);
    back.hidden=page==='home'&&view==='home';
    for(const b of nav.querySelectorAll('button')){
      if(b.dataset.mobileView===page)b.setAttribute('aria-current','page');
      else b.removeAttribute('aria-current');
    }
  }
  function getGroup(snapshot){
    if(!snapshot.group)return null;
    return window.spicifyNavigation.groups(snapshot.view,tracks()).find(group=>snapshot.groupId?group.id===snapshot.groupId:group.name===snapshot.group)||null;
  }
  function updateProfile(){
    const name=$('account-menu-name').textContent.trim();
    accountName.textContent=name&&name!=='Spicify'?name:t('Profil');
    profile.firstElementChild.textContent=accountName.textContent.slice(0,1).toLocaleUpperCase();
    const links=[['account-menu-account','Mon compte'],['account-menu-settings','Paramètres'],['install','Installer l’appli'],['account-menu-logout','Déconnexion']];
    profileLinks.replaceChildren(...links.flatMap(([id,label])=>{
      const source=$(id);
      return source&&!source.hidden?[button(t(label),()=>source.click())]:[];
    }));
    profileLinks.append(button(t('Téléchargements'),()=>{navigate('library');$('search').value='';document.querySelector('[data-view=local]').click();}));
    const about=node('a','',t('À propos'));about.href='./about.html';profileLinks.append(about);
    for(const [url,label] of [['./privacy.html',uiLanguage==='en'?'Privacy policy':'Confidentialité'],['./download.html',uiLanguage==='en'?'Download Spicify':'Télécharger Spicify']]){
      const link=node('a','',label);
      link.href=url;
      profileLinks.append(link);
    }
    window.spicifyLibraryAuthorized?.().then(authorized=>{
      if(authorized&&page==='profile'&&about.isConnected)about.before(button(uiLanguage==='en'?'Publish music':'Mettre des musiques en ligne',()=>$('manage-library').click()));
    });
  }
  function navigate(target){
    if(!tabLabels[target])return;
    const leaving=route();
    tabRoutes.set(page,leaving);tabPositions.set(key(leaving),leaving.scroll);
    if(target!=='search')search.blur();
    const destination=tabRoutes.get(target);
    page=target;groupSelection=destination?getGroup(destination):null;search.value=destination?.query||'';
    view=destination?.view||(target==='library'?'all':'home');
    document.body.dataset.phonePage=page;
    if(page==='profile')updateProfile();
    render();write();
    scroller.scrollTop=destination?.scroll||0;
    if(target==='search')search.focus();
  }
  window.addEventListener('spicify:admin-session',()=>{if(page==='profile')updateProfile();});
  for(const b of nav.querySelectorAll('button')){
    b.addEventListener('click',event=>{if(phone.matches){event.stopImmediatePropagation();navigate(b.dataset.mobileView);}},{capture:true});
  }
  window.addEventListener('popstate',event=>{
    if(!phone.matches)return;
    const snapshot=event.state?.[historyKey];
    if(!snapshot)return;
    const dialogs=[...document.querySelectorAll('dialog[open]')];
    if(dialogs.length>(snapshot.modal||0)){
      modalDepth=snapshot.modal||0;
      dialogs.slice(modalDepth).reverse().forEach(dialog=>dialog.close());
      return;
    }
    applying=true;page=snapshot.page;view=snapshot.view;search.value=snapshot.query;
    groupSelection=getGroup(snapshot);
    document.body.dataset.phonePage=page;
    if(page==='profile')updateProfile();
    render();applying=false;write(true);
    requestAnimationFrame(()=>{scroller.scrollTop=snapshot.scroll;});
  });
  scroller.addEventListener('scroll',()=>{
    clearTimeout(pendingScroll);
    if(!applying&&phone.matches)pendingScroll=setTimeout(()=>{if(key(route())===key(last||{}))write(true);},100);
  },{passive:true});
  window.addEventListener('spicify:offline-library',()=>{if(phone.matches)page='library';});
  const searchTools=node('section','phone-search-tools');
  const library=node('div','phone-library');
  function closeThenNavigate(dialog,action){
    if(window.history.state?.[historyKey]?.modal)window.addEventListener('popstate',()=>queueMicrotask(action),{once:true});
    else queueMicrotask(action);
    dialog.close();
  }
  const filterRow=node('div','phone-filters');library.append(filterRow);
  for(const [name,id] of [['Titres','all'],['Favoris','favorites'],['Téléchargements','local'],['Récents','history']]){
    const filter=button(t(name),()=>document.querySelector('[data-view="'+id+'"]').click());
    filter.dataset.phoneFilter=id;filterRow.append(filter);
  }
  const playlistSheet=node('dialog','phone-sheet');playlistSheet.setAttribute('aria-label',t('Playlists'));document.body.append(playlistSheet);
  const playlistHeading=node('h2','',t('Playlists'));
  const playlistSearch=node('input','phone-playlist-search');
  playlistSearch.type='search';playlistSearch.placeholder=t('Rechercher une playlist');playlistSearch.setAttribute('aria-label',playlistSearch.placeholder);
  const playlistResults=node('div','phone-playlist-results');
  function showPlaylists(){
    const query=normalize(playlistSearch.value.trim());
    const matching=playlists.filter(list=>normalize(list.name).includes(query));
    playlistResults.replaceChildren(...matching.map(list=>{
      const option=button('',()=>closeThenNavigate(playlistSheet,()=>{view=list.id;groupSelection=null;render();}));
      const cover=node('img','');cover.alt='';cover.loading='lazy';cover.src=playlistCover(list)||'./spicify-black-192.png';
      option.append(cover,node('strong','',list.name));return option;
    }));
    if(!matching.length)playlistResults.append(node('p','',t(query?'Aucune playlist trouvée.':'Aucune playlist pour le moment.')));
  }
  playlistSearch.oninput=showPlaylists;
  playlistSheet.append(playlistHeading,button(t('Nouvelle playlist'),()=>{playlistSheet.close();$('new-playlist').click();}),playlistSearch,playlistResults,button(t('Fermer'),()=>playlistSheet.close()));
  filterRow.append(button(t('Playlists'),()=>{
    playlistSearch.value='';showPlaylists();playlistSheet.showModal();
  }));
  const layout=node('select','phone-library-layout');layout.setAttribute('aria-label',t('Affichage de la bibliothèque'));
  for(const [id,label] of [['list','Liste'],['grid','Grille'],['compact','Compact'],['covers','Grandes pochettes']]){
    const option=node('option','',t(label));option.value=id;layout.append(option);
  }
  layout.value=read('phone-library-layout','list');
  function applyLayout(){scroller.dataset.phoneLayout=layout.value||'list';}
  layout.onchange=()=>{applyLayout();save('phone-library-layout',layout.value);};applyLayout();library.append(layout);
  $('collection-title').parentElement.after(library,searchTools);
  function searches(){
    searchTools.replaceChildren();
    const query=normalize(search.value.trim());
    if(!query){
      const recent=read('phone-searches',[]);
      if(recent.length)searchTools.append(node('h2','',t('Recherches récentes')));
      for(const value of recent)searchTools.append(button(value,()=>{search.value=value;render();}));
      searchTools.append(node('h2','',t('Parcourir')));
      searchTools.append(button(t('Titres'),()=>{navigate('library');document.querySelector('[data-view=all]').click();}));
      const genres=new Set(tracks().flatMap(track=>Array.isArray(track.genres)?track.genres:track.genre?[track.genre]:[]));
      for(const genre of [...genres].sort().slice(0,8))searchTools.append(button(genre,()=>{search.value=genre;render();}));
      return;
    }
    for(const [kind,label] of [['artists','Artiste'],['albums','Album']]){
      const groups=window.spicifyNavigation.groups(kind,tracks()).filter(group=>normalize(group.name).includes(query)).slice(0,4);
      for(const group of groups)searchTools.append(button(t(label)+' · '+group.name,()=>{
        remember();search.blur();page='library';window.spicifyNavigation.open(kind,group);
      }));
    }
    for(const list of playlists.filter(list=>normalize(list.name).includes(query)).slice(0,4))searchTools.append(button('Playlist · '+list.name,()=>{
      remember();page='library';search.value='';view=list.id;render();
    }));
  }
  function remember(){
    const value=search.value.trim();
    if(value)save('phone-searches',[value,...read('phone-searches',[]).filter(item=>item!==value)].slice(0,8));
  }
  const playlistDownload=button(t('Enregistrer la playlist hors ligne'),()=>downloadCollection(playlistDownload,activePlaylist()?.ids.map(id=>tracks().find(track=>track.id===id)).filter(Boolean)||[]));
  playlistDownload.className='phone-playlist-download';$('playlist-tools').append(playlistDownload);
  function missingDownloads(items){
    const downloaded=new Set(personal.map(item=>item.id));
    return items.filter(track=>!track.local&&!downloaded.has('offline-'+track.id));
  }
  async function downloadCollection(action,items){
    if(collectionDownloadRunning)return;
    const downloadable=missingDownloads(items);
    if(!downloadable.length)return;
    collectionDownloadRunning=true;action.disabled=true;
    let completed=0;
    try{
      for(const track of downloadable){
        try{await downloadTrack(track);completed++;}catch{break;}
      }
    }finally{collectionDownloadRunning=false;render();}
    tactile();notice(completed+' / '+downloadable.length+' · '+t('Titres disponibles hors ligne'));
  }
  search.addEventListener('input',()=>{
    if(!phone.matches)return;
    clearTimeout(searchTimer);
    searchTimer=setTimeout(remember,1100);
  });
  window.addEventListener('spicify:premium-render',()=>{
    if(!phone.matches)return;
    if(page==='home'&&view!=='home')page='library';
    const currentRoute=route();
    if(!applying&&last&&key(last)!==key(currentRoute)){
      tabPositions.set(key(last),last.scroll);
      scroller.scrollTop=tabPositions.get(key(currentRoute))||0;
    }
    write();
    if(page==='search')searches();
    for(const filter of filterRow.querySelectorAll('[data-phone-filter]'))filter.setAttribute('aria-pressed',String(filter.dataset.phoneFilter===view));
    const list=activePlaylist();
    const listIds=new Set(list?.ids||[]);
    playlistDownload.hidden=!list||!missingDownloads(tracks().filter(track=>listIds.has(track.id))).length;
    playlistDownload.disabled=collectionDownloadRunning;
    const albumActions=$('group-details').querySelector('.group-details-copy > .group-actions');
    if(view==='albums'&&groupSelection&&albumActions){
      const albumTracks=groupSelection.tracks;
      if(missingDownloads(albumTracks).length){
        const download=button(t('Enregistrer l’album hors ligne'),event=>downloadCollection(event.currentTarget,albumTracks));
        download.disabled=collectionDownloadRunning;albumActions.append(download);
      }
    }
  });
  function toggle(){
    document.body.classList.toggle('phone-ui',phone.matches);
    const report=document.querySelector('.playback-report');
    if(report)(phone.matches?bar:document.querySelector('body > footer')).append(report);
    if(phone.matches){write(true);update();}
  }
  const viewport=window.visualViewport;
  function keyboard(){
    const focused=document.activeElement?.matches('input:not([type=range]):not([type=checkbox]),textarea,[contenteditable=true]');
    document.body.classList.toggle('phone-keyboard',phone.matches&&Boolean(focused)&&Boolean(viewport&&innerHeight-viewport.height>110));
  }
  viewport?.addEventListener('resize',keyboard);
  document.addEventListener('focusin',keyboard);document.addEventListener('focusout',()=>requestAnimationFrame(keyboard));
  let miniState;
  function update(){
    if(!phone.matches)return;
    const id=current||lastPosition?.id;
    const track=id&&tracks().find(item=>item.id===id);
    const url=track?.artwork||'./spicify-black-192.png';
    const playing=Boolean(current&&playbackIsActive());
    const state=JSON.stringify([track?.id,playing,track?.title,track?.artist,url,favorites.has(id),Boolean(current)]);
    if(state!==miniState){
      miniState=state;
      title.textContent=track?.title||'';artist.textContent=track?.artist||'';bar.hidden=!track;
      open.disabled=next.disabled=!current;
      if(url&&image.src!==url)image.src=url;
      play.textContent=playing?'Ⅱ':'▶';play.setAttribute('aria-label',t(playing?'Pause':'Lecture'));
      configureFavoriteButton(favorite,track);
    }
    const duration=current?audio.duration:track?.duration;
    const seconds=current?audio.currentTime:lastPosition?.seconds;
    progress.value=duration>0&&Number.isFinite(duration)?Math.min(1,(seconds||0)/duration):0;
    const time=audio.duration>0&&Number.isFinite(audio.duration)?'−'+formatTime(Math.max(0,audio.duration-audio.currentTime)):'';
    if(remaining.textContent!==time)remaining.textContent=time;
  }
  const remaining=node('output','phone-remaining');
  $('stage-time').after(remaining);
  phone.addEventListener('change',toggle);toggle();
  window.addEventListener('spicify:mini-update',update);update();
  const extras=node('div','phone-stage-actions');
  const saveOffline=button('↓',async()=>{
    const track=tracks().find(item=>item.id===current);
    if(!track||track.local)return;
    saveOffline.disabled=true;
    try{await downloadTrack(track);}catch{notice(t('Téléchargement impossible.'));}
    finally{refreshDownload();}
  });
  function refreshDownload(){
    const saved=personal.some(item=>item.id===current||item.id==='offline-'+current);
    saveOffline.disabled=!current||saved||pendingDownloads.has('offline-'+current);
    saveOffline.textContent=saved?'✓':'↓';
    saveOffline.setAttribute('aria-label',t(saved?'Disponible hors ligne.':'Enregistrer hors ligne'));
  }
  window.addEventListener('spicify:mini-update',refreshDownload);
  window.addEventListener('spicify:downloads-change',refreshDownload);
  const saveFile=button(t('Télécharger le son'),()=>downloadAudioFile(tracks().find(item=>item.id===current),saveFile));
  extras.append(saveFile,saveOffline);refreshDownload();
  for(const [label,id] of [['File','queue-open'],['Connect','open-connect'],['Paroles','open-lyrics']])extras.append(button(t(label),()=>$(id).click()));
  const stageMenu=button('⋯',()=>showActions(trackList.querySelector('[data-track-id="'+CSS.escape(current||'')+'"]'),current));
  stageMenu.setAttribute('aria-label',t('Actions du morceau'));extras.append(stageMenu);
  stage.querySelector('.stage-bottom').append(extras);
  const sheet=node('dialog','phone-sheet');
  sheet.setAttribute('aria-label','Actions du morceau');
  document.body.append(sheet);
  const trackList=$('tracks');
  function closeOutside(dialog){
    dialog.addEventListener('click',event=>{
      if(event.target!==dialog)return;
      const bounds=dialog.getBoundingClientRect();
      if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)dialog.close();
    });
  }
  closeOutside(sheet);closeOutside(playlistSheet);
  const queueItems=$('queue-items');
  const queueCurrent=node('p','phone-queue-current');
  queueItems.before(queueCurrent);
  const clear=button(t('Vider la file'),()=>{
    if(queue.length&&confirm(t('Vider la file d’attente ?'))){queue.length=0;renderQueue();}
  });
  clear.className='phone-queue-clear';$('queue-close').before(clear);
  function reorderQueue(from,to){
    if(from===to||from<0||to<0||from>=queue.length||to>=queue.length)return;
    queue.splice(to,0,queue.splice(from,1)[0]);renderQueue();
  }
  window.addEventListener('spicify:queue-update',()=>{
    if(!phone.matches)return;
    const playing=tracks().find(item=>item.id===current);
    const source=playlists.find(list=>list.id===playbackPlaylistId);
    queueCurrent.textContent=playing?[t('En cours'),playing.title,source?.name].filter(Boolean).join(' · '):'';
    clear.disabled=!queue.length;
    for(const [index,row] of [...queueItems.children].entries()){
      const track=tracks().find(item=>item.id===queue[index]);
      if(!track)continue;
      const remove=row.querySelector('button');
      const playNow=button(track.title,()=>{queue.splice(index,1);renderQueue();playTrack(track);});
      playNow.setAttribute('aria-label',t('Lire')+' '+track.title);
      const up=button('↑',()=>reorderQueue(index,index-1)),down=button('↓',()=>reorderQueue(index,index+1));
      up.setAttribute('aria-label',t('Monter'));down.setAttribute('aria-label',t('Descendre'));
      up.disabled=index===0;down.disabled=index===queue.length-1;
      const handle=node('span','phone-queue-handle','⠿');handle.setAttribute('aria-hidden','true');
      row.dataset.phoneQueueIndex=String(index);
      handle.addEventListener('pointerdown',event=>handle.setPointerCapture(event.pointerId));
      handle.addEventListener('pointerup',event=>{
        const target=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-phone-queue-index]');
        if(target)reorderQueue(index,Number(target.dataset.phoneQueueIndex));
      });
      row.replaceChildren(playNow,up,down,remove,handle);
    }
  });
  function showActions(row,id=row?.dataset.trackId){
    const seed=tracks().find(item=>item.id===id);
    if(!seed||sheet.open)return;
    const actions=row?[...row.querySelectorAll('.track-actions > button:not(.phone-track-menu):not(.track-more)')]:[];
    const heading=node('header','phone-sheet-track');
    const cover=node('img','');cover.alt='';cover.src=seed?.artwork||'./spicify-black-192.png';
    const info=node('div','');info.append(node('h3','',seed?.title||t('Actions')),node('p','',seed?.artist||''));
    heading.append(cover,info);sheet.replaceChildren(heading);
    for (const action of actions) {
      const label=action.title||action.getAttribute('aria-label');
      if(label){
        const choice=button(label,()=>{sheet.close();action.click();if(action.classList.contains('favorite-button'))tactile();});
        choice.disabled=action.disabled;sheet.append(choice);
      }
    }
    if(!row){
      const addAction=(label,action)=>sheet.append(button(t(label),()=>{sheet.close();action();}));
      const save=button(t('Télécharger le son'),()=>downloadAudioFile(seed,save));sheet.append(save);
      addAction(favorites.has(id)?'Retirer des favoris':'Ajouter aux favoris',()=>toggleFavorite(seed));
      addAction('Ajouter à une playlist',()=>choosePlaylist(seed));
      if(!queue.includes(id))addAction('Ajouter à la file d’attente',()=>{queue.push(id);renderQueue();notice(t('Ajouté à la file d’attente'));});
      if(!seed.local){
        const saved=personal.some(item=>item.id==='offline-'+id&&item.size>0);
        if(saved)sheet.append(button(t('Voir mes téléchargements'),()=>{
          if(stage.open)stage.close();
          closeThenNavigate(sheet,()=>{page='library';search.value='';groupSelection=null;view='local';render();});
        }));
        else addAction('Enregistrer hors ligne',()=>downloadTrack(seed).catch(()=>notice(t('Téléchargement impossible.'))));
      }
    }
    if(!seed.local&&window.spicifyShare)sheet.append(button(t('Partager le morceau'),()=>window.spicifyShare('track',seed.id,seed.title,sheet)));
    for(const [kind,label] of [['artists','Voir l’artiste'],['albums','Voir l’album']]){
      const ids=new Set(window.spicifyNavigation.groups(kind,[seed]).map(group=>group.id));
      if(!ids.size)continue;
      sheet.append(button(t(label),()=>{
        const group=window.spicifyNavigation.groups(kind,tracks()).find(item=>ids.has(item.id));
        if(!group)return;
        const showGroup=()=>{page='library';search.value='';view=kind;groupSelection=group;render();};
        if(stage.open)stage.close();
        closeThenNavigate(sheet,showGroup);
      }));
    }
    if(window.spicifyIntelligence)sheet.append(button(t('Lancer la radio'),()=>{sheet.close();window.spicifyIntelligence.radio(seed.title,[seed]);}));
    sheet.append(button('Fermer',()=>sheet.close()));
    sheet.showModal();
  }
  function decorate(){
    if(!phone.matches)return;
    for(const actions of trackList.querySelectorAll('.track-actions:not(:has(.phone-track-menu))')){
      const menu=button('⋯',()=>showActions(actions.closest('.track-row')));
      menu.className='phone-track-menu';menu.setAttribute('aria-label','Actions du morceau');actions.append(menu);
    }
  }
  new MutationObserver(decorate).observe(trackList,{childList:true});
  decorate();
  trackList.addEventListener('contextmenu',event=>{
    if(!phone.matches)return;
    const row=event.target.closest('.track-row');
    if(row){event.preventDefault();event.stopImmediatePropagation();showActions(row);}
  },true);
  new MutationObserver(()=>{
    if(!phone.matches)return;
    const depth=document.querySelectorAll('dialog[open]').length;
    if(depth>modalDepth){
      window.history.pushState({[historyKey]:{...route(),modal:depth}},'');
      modalDepth=depth;
    }else if(depth<modalDepth){
      const delta=modalDepth-depth;
      modalDepth=depth;
      if((window.history.state?.[historyKey]?.modal||0)>depth)window.history.go(-delta);
    }
  }).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
  const cover=$('stage-cover');
  function swipe(target,direction,action){
    let start=null;
    target.addEventListener('touchstart',event=>{start=event.touches.length===1?event.touches[0]:null;},{passive:true});
    target.addEventListener('touchcancel',()=>{start=null;},{passive:true});
    target.addEventListener('touchend',event=>{
      if(!phone.matches||!start)return;
      const point=event.changedTouches[0];
      const x=point.clientX-start.clientX,y=(point.clientY-start.clientY)*direction;start=null;
      if(y>54&&y>Math.abs(x)*1.5){if(event.cancelable)event.preventDefault();action();}
    },{passive:false});
  }
  swipe(open,-1,()=>{if(!stage.open)$('fullscreen').click();});
  swipe(stage.querySelector('.stage-toolbar'),1,()=>stage.close());
  swipe(sheet,1,()=>sheet.close());
  swipe(playlistHeading,1,()=>playlistSheet.close());
  let start;
  cover.addEventListener('touchstart',event=>{const p=event.touches[0];start={x:p.clientX,y:p.clientY};},{passive:true});
  cover.addEventListener('touchcancel',()=>{start=null;},{passive:true});
  cover.addEventListener('touchend',event=>{
    if(!phone.matches||!start)return;
    const p=event.changedTouches[0],x=p.clientX-start.x,y=p.clientY-start.y;start=null;
    if(read('phone-cover-swipe',false)&&Math.abs(x)>62&&Math.abs(x)>1.5*Math.abs(y))$(x<0?'next':'prev').click();
    else if(y>75&&y>Math.abs(x)*1.5)stage.close();
  },{passive:true});
  if(spicifyIOS){
    const compat=node('section','ios-compat');
    compat.append(node('h3','','Compatibilité iOS'),node('p','','Le mode direct privilégie la lecture avec l’écran verrouillé. L’égaliseur, le fondu et les effets audio sont désactivés dans ce mode.'));
    const label=node('label','','Lecture directe '),control=node('input','');control.type='checkbox';control.checked=iosDirectAudio();
    function reloadMode(direct){
      if(!confirm('Recharger le lecteur pour changer de mode audio ?')){control.checked=iosDirectAudio();return;}
      rememberPosition();pausePlayback();save('ios-direct-audio',direct);location.reload();
    }
    control.onchange=()=>{
      reloadMode(control.checked);
    };
    label.append(control);compat.append(label,button('Récupérer le son',()=>{
      const track=tracks().find(item=>item.id===current),position=audio.currentTime;
      if(!iosDirectAudio()){reloadMode(true);return;}
      pausePlayback();
      if(track)playTrack(track,position);
    }));
    $('settings-dialog').append(compat);
  }
  const quality=$('settings-dialog');
  const phoneOptions=node('div','phone-settings-options');
  const coverGesture=button(t('Balayer la pochette pour changer de titre'),()=>{
    const enabled=!read('phone-cover-swipe',false);save('phone-cover-swipe',enabled);coverGesture.setAttribute('aria-pressed',String(enabled));
  });
  coverGesture.setAttribute('aria-pressed',String(read('phone-cover-swipe',false)));
  const black=button('OLED Black',()=>{
    const on=document.documentElement.dataset.phoneOled!=='true';
    document.documentElement.dataset.phoneOled=String(on);
    black.setAttribute('aria-pressed',String(on));save('phone-oled',on);
  });
  document.documentElement.dataset.phoneOled=String(read('phone-oled',false));
  black.setAttribute('aria-pressed',document.documentElement.dataset.phoneOled);
  phoneOptions.append(black,coverGesture,button('Spicify Connect',()=>{quality.close();$('open-connect').click();}),
    button('Réglages des paroles',()=>{if(current){quality.close();$('open-lyrics').click();$('lyrics-settings-toggle').click();}else notice('Lance un titre pour ouvrir les paroles.');}));
  if(typeof navigator.vibrate==='function'){
    const haptics=button(t('Vibrations discrètes'),()=>{
      const enabled=!read('phone-haptics',false);save('phone-haptics',enabled);haptics.setAttribute('aria-pressed',String(enabled));tactile();
    });
    haptics.setAttribute('aria-pressed',String(read('phone-haptics',false)));phoneOptions.append(haptics);
  }
  quality.append(phoneOptions);
  for(const select of quality.querySelectorAll('.source-quality-select')){
    let activeSheet;
    const picker=button(select.selectedOptions[0]?.textContent||'Qualité',()=>{
      if(activeSheet?.open)return;
      activeSheet=node('dialog','phone-sheet');
      closeOutside(activeSheet);
      activeSheet.setAttribute('aria-label','Qualité audio');
      activeSheet.append(node('h3','','Qualité audio'));
      for(const option of select.options){
        if(option.disabled)continue;
        const choice=button(option.textContent,()=>{
          select.value=option.value;select.dispatchEvent(new Event('change'));
          picker.textContent=option.textContent;activeSheet.close();
        });
        choice.setAttribute('aria-pressed',String(option.selected));activeSheet.append(choice);
      }
      if([...select.options].some(option=>option.disabled))activeSheet.append(node('p','','Les autres variantes ne sont pas disponibles pour ce titre ou sur cet appareil.'));
      activeSheet.append(button('Fermer',()=>activeSheet.close()));
      document.body.append(activeSheet);activeSheet.addEventListener('close',()=>activeSheet.remove(),{once:true});
      activeSheet.showModal();
    });
    picker.className='phone-quality-picker';
    select.after(picker);
    select.addEventListener('change',()=>{picker.textContent=select.selectedOptions[0]?.textContent||'Qualité';});
  }
})();
