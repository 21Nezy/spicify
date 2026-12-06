(() => {
  const text = (fr,en) => uiLanguage === 'en' ? en : fr;
  const language = uiLanguage;
  const root = document.documentElement;
  const fallbackArt = './spicify-black-512.png';
  const playerCover = $('player-artwork').querySelector('img');
  const suggestions = $('search-suggestions');
  const search = $('search');
  const panels = {words:$('lyrics-sidebar'),queue:$('now-queue'),info:$('now-info')};
  const glyphs = {
    search:'M21 21l-4.3-4.3 M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
    prev:'M5 5v14 M19 5l-11 7 11 7z', next:'M19 5v14 M5 5l11 7-11 7z',
    queue:'M4 6h16M4 12h16M4 18h10', mini:'M3 5h18v14H3z M12 12h6v4h-6z',
    full:'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5', panel:'M3 5h18v14H3z M15 5v14',
    home:'M3 11l9-8 9 8v10H3z', library:'M4 4v16m5-16v16m6-14 5 13',
    favorite:'M20 5c-3-3-7 0-8 2-1-2-5-5-8-2-5 5 2 11 8 16 6-5 13-11 8-16Z',
    songs:'M9 18V5l12-2v13M9 18a3 2 0 1 1-6 0 3 2 0 1 1 6 0Zm12-2a3 2 0 1 1-6 0 3 2 0 1 1 6 0Z',
    albums:'M4 4h16v16H4z M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    artists:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a8 7 0 0 1 16 0v2',
    history:'M3 12a9 9 0 1 0 3-7L3 8m0-5v5h5m4-1v6l4 2',
    local:'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
    online:'M3 9a15 15 0 0 1 18 0M6 13a10 10 0 0 1 12 0m-9 4a5 5 0 0 1 6 0m-3 4h.01',
    recap:'M4 20v-6m5 6V7m6 13V4m5 16v-9',
    surprise:'M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z'
  };
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(ns,'path');
    path.setAttribute('d',glyphs[name]);
    svg.append(path);
    return svg;
  }
  document.querySelector('.top-search > span').replaceChildren(icon('search'));
  for (const [id,name] of [['prev','prev'],['next','next']]) $(id).replaceChildren(icon(name));
  for (const [key,label] of Object.entries({home:'home',all:'songs',albums:'albums',artists:'artists',favorites:'favorite',local:'local',history:'history'})) {
    const button = document.querySelector('.side [data-view="' + key + '"]');
    const caption = button.textContent.slice(1).trim();
    button.querySelector('span').replaceWith(icon(label));
    button.lastChild.replaceWith(element('span','navigation-label',caption));
    button.title = caption;
    button.setAttribute('aria-label',caption);
  }
  for (const [id,name] of [['surprise','surprise'],['open-recap','recap']]) {
    const button = $(id);
    const caption = button.textContent.slice(1).trim();
    button.replaceChildren(icon(name),element('span','navigation-label',caption));
    button.title = caption;
  }
  for (const [target,name] of [['queue-open','queue'],['mini-player','mini'],['fullscreen','full'],['toggle-now','panel']]) {
    const button = element('button','player-icon','');
    const label = target === 'toggle-now' ? t('En cours de lecture') : $(target).textContent.trim();
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label',label);
    button.append(icon(name));
    button.onclick = () => $(target).click();
    document.querySelector('.player-shortcuts').append(button);
  }

  function displayPreferences() {
    root.dataset.dynamicColors = String(settings.dynamicColors !== false);
    root.dataset.density = settings.density || 'comfortable';
    root.dataset.libraryMode = settings.libraryIcons ? 'icons' : 'full';
  }
  const compact = element('button','library-mode','');
  compact.type = 'button';
  compact.textContent = '⇤';
  const updateLibraryMode = () => {
    compact.title = settings.libraryIcons ? text('Élargir la bibliothèque','Expand library') : text('Réduire aux icônes','Show icons only');
    compact.setAttribute('aria-label',compact.title);
    compact.setAttribute('aria-pressed',String(Boolean(settings.libraryIcons)));
    compact.textContent = settings.libraryIcons ? '⇥' : '⇤';
    displayPreferences();
  };
  compact.onclick = () => { settings.libraryIcons = !settings.libraryIcons; save('settings',settings); updateLibraryMode(); };
  document.querySelector('.side-heading').append(compact);
  updateLibraryMode();
  $('dynamic-colors').checked = settings.dynamicColors !== false;
  $('dynamic-colors').onchange = () => { settings.dynamicColors = $('dynamic-colors').checked; save('settings',settings); displayPreferences(); };
  $('display-density').value = settings.density || 'comfortable';
  $('display-density').onchange = () => { settings.density = $('display-density').value; save('settings',settings); displayPreferences(); };
  const accent = $('accent');
  const custom = $('custom-accent');
  custom.value = /^#[da-f]{6}$/i.test(settings.accent) ? settings.accent : '#a78bfa';
  function refreshAccentSelection() {
    accent.value = [...accent.options].some(option=>option.value===settings.accent) ? settings.accent : 'custom';
    custom.disabled = !settings.accentEnabled;
  }
  refreshAccentSelection();
  accent.onchange = () => { settings.accent = accent.value === 'custom' ? custom.value : accent.value; custom.value = settings.accent; applySettings(); };
  custom.oninput = () => { settings.accent = custom.value; applySettings(); refreshAccentSelection(); };
  $('accent-enabled').addEventListener('change',refreshAccentSelection);
  $('reset-layout').onclick = () => {
    for (const id of ['library','now']) {
      save('panel-'+id+'-width',0);
      save('panel-'+id+'-collapsed',id === 'now' && compactView.matches);
      workspace.style.removeProperty('--'+id+'-size');
    }
    settings.libraryIcons = false;
    settings.density = 'comfortable';
    $('display-density').value = settings.density;
    save('settings',settings);
    updateLibraryMode();
    updateSidePanels();
    notice(text('Disposition réinitialisée','Layout reset'));
  };

  let lastVolume = settings.volume || 1;
  function refreshVolume() {
    $('volume-percent').value = Math.round(settings.volume * 100) + '%';
    $('mute').setAttribute('aria-pressed',String(settings.volume === 0));
    $('mute').textContent = settings.volume === 0 ? text('Son','Unmute') : t('Muet');
  }
  for (const id of ['volume','settings-volume']) $(id).addEventListener('input',refreshVolume);
  $('mute').onclick = () => {
    if (settings.volume) { lastVolume=settings.volume; settings.volume=0; }
    else settings.volume=lastVolume;
    applySettings(); refreshVolume();
  };
  refreshVolume();

  function chooseTab(selected) {
    for (const button of document.querySelectorAll('[data-now-tab]')) {
      const shown = button.dataset.nowTab === selected;
      button.setAttribute('aria-pressed',String(shown));
      panels[button.dataset.nowTab].hidden = !shown;
    }
  }
  for(const button of document.querySelectorAll('[data-now-tab]')) button.onclick=()=>chooseTab(button.dataset.nowTab);
  chooseTab('words');
  window.addEventListener('spicify:queue-update',() => {
    const items = [...$('queue-items').children].map(node => {
      const row = node.cloneNode(true);
      const old = node.querySelector('button');
      if (old) row.querySelector('button').onclick = () => old.click();
      return row;
    });
    panels.queue.replaceChildren(...items);
  });
  renderQueue();
  window.addEventListener('spicify:lyrics-track',({detail:track}) => {
    playerCover.src = track?.artwork || fallbackArt;
    $('player-artwork').disabled = !track;
    panels.info.replaceChildren();
    for (const [label,value] of [[t('Titre'),track?.title],[t('Artiste'),track?.artist],[t('Album'),track?.album],[t('Durée'),track?.duration ? formatTime(track.duration) : '']]) {
      if (value) panels.info.append(element('dt','',label),element('dd','',value));
    }
  });
  $('player-artwork').onclick = () => $('fullscreen').click();
  $('player-artwork').disabled = !current;
  let touchStart;
  document.querySelector('footer').addEventListener('touchstart',event=>{ touchStart=event.touches[0]?.clientY; },{passive:true});
  document.querySelector('footer').addEventListener('touchend',event=>{
    if (touchStart - event.changedTouches[0]?.clientY > 50 && current && !stage.open) $('fullscreen').click();
    touchStart=undefined;
  },{passive:true});
  $('stage-focus').onclick = () => {
    const focus = stage.classList.toggle('focus-mode');
    $('stage-focus').setAttribute('aria-pressed',String(focus));
  };
  for (const button of document.querySelectorAll('[data-mobile-view]')) {
    const action = button.dataset.mobileView;
    button.prepend(icon(action === 'favorites' ? 'favorite' : action));
    button.onclick = () => {
      if (action === 'search') search.focus();
      else if (action === 'library') {
        if (sidePanels.library.panel.hidden) sidePanels.library.button.click();
        document.body.classList.toggle('mobile-library-open');
      }
      else { document.querySelector('[data-view="' + action + '"]').click(); document.body.classList.remove('mobile-library-open'); }
    };
  }
  document.querySelector('.side').addEventListener('click',event=>{
    if (event.target.closest('nav button,.playlist-link')) document.body.classList.remove('mobile-library-open');
  });

  function coverCard(track,title,detail,action) {
    const button = element('button','discovery-card','');
    const artwork = new Image();
    artwork.alt='';artwork.loading='lazy';
    const original=track?.artwork||fallbackArt;
    if(track?.directArtwork&&!track.local&&!window.spicifyDesktop&&!window.Capacitor?.isNativePlatform()&&original.startsWith('/api/tracks/')){
      artwork.referrerPolicy='no-referrer';
      artwork.addEventListener('error',()=>{artwork.src=original;},{once:true});
      artwork.src=original.replace(/\/artwork(?:\?.*)?$/,'/artwork-link');
    }else artwork.src=original;
    const caption = element('span','discovery-caption','');
    caption.append(element('strong','track-title',title),element('small','track-meta',detail));
    button.append(artwork,caption);
    button.onclick=action;
    return button;
  }
  const groups=(kind,library)=>window.spicifyNavigation.groups(kind,library);
  const selectGroup=(kind,group)=>window.spicifyNavigation.open(kind,group);
  function groupCard(kind,group) {
    const track=group.tracks.find(track=>track.artwork) || group.tracks[0];
    const hint=kind==='albums' ? track.artist : group.tracks.length + text(' titre(s)',' song(s)');
    return coverCard(track,group.name,hint,()=>selectGroup(kind,group));
  }
  function tint(node,src) {
    if (node.dataset.tintSource === (src || '')) return;
    const source = src || '';
    node.dataset.tintSource = source;
    artworkColor(src).then(color => {
      if(node.dataset.tintSource!==source) return;
      if(color) node.style.setProperty('--card-color',color);
      else node.style.removeProperty('--card-color');
    });
  }
  const header = document.querySelector('.collection-head');
  const collection = document.querySelector('.collection');
  let previousPage;
  let homeSignature;
  window.addEventListener('spicify:catalogue-updated',()=>{
    homeSignature=undefined;
    if(groupSelection&&['albums','artists'].includes(view)){
      const previous=groupSelection;
      const artist=normalize(previous.tracks[0]?.artist||'');
      groupSelection=groups(view,tracks()).find(group=>previous.id!=null?group.id===previous.id:
        group.name===previous.name&&(view==='artists'||normalize(group.tracks[0]?.artist||'')===artist))||null;
    }
    if(document.activeElement===search)showSuggestions();
  });
  function renderDiscovery() {
    const discovery = $('home-discovery');
    const library = tracks();
    const fingerprint = JSON.stringify([library.length,history.slice(0,12),[...favorites],Object.entries(deviceCounts)]);
    if (homeSignature === fingerprint) return;
    homeSignature=fingerprint;
    const byId=new Map(library.map(track=>[track.id,track]));
    const recent=[...new Set(history.map(id=>id.replace(/^offline-/,'')))].map(id=>byId.get(id)||byId.get('offline-'+id)).filter(Boolean).slice(0,6);
    const weight=track=>Number(favorites.has(track.id))*2+(listeningCounts.get(track.id)||0)+(deviceCounts[track.id]||0);
    discovery.replaceChildren();
    const append = (title,cards,layout='') => {
      if (!cards.length) return;
      const section=element('section','discovery-section','');
      const grid=element('div','discovery-grid '+layout,'');
      grid.append(...cards); section.append(element('h2','',title),grid); discovery.append(section);
    };
    append(text('Écoutés récemment','Recently played'),recent.map(track=>coverCard(track,track.title,track.artist,()=>playTrack(track))),'recent-list');
    for (const [kind,label] of [['artists',text('Artistes préférés','Favorite artists')],['albums',text('Albums préférés','Favorite albums')]]) {
      const ranked=groups(kind,library).map(group=>({group,count:group.tracks.reduce((sum,track)=>sum+weight(track),0)}));
      ranked.sort((a,b)=>b.count-a.count);
      const preferred=ranked.filter(item=>item.count>0);
      const heading=preferred.length ? label : kind==='albums' ? 'Albums' : text('Artistes','Artists');
      append(heading,(preferred.length ? preferred : ranked.filter(item=>item.group.tracks.some(track=>track.artwork))).slice(0,6).map(item=>groupCard(kind,item.group)));
    }
  }

  function showSuggestions() {
    const matches=search.value.trim() ? available().slice(0,5) : [];
    suggestions.replaceChildren(...matches.map(track=>coverCard(track,track.title,track.artist,()=>{
      suggestions.hidden=true; playTrack(track); search.blur();
    })));
    suggestions.hidden=!matches.length;
  }
  search.addEventListener('input',showSuggestions);
  search.addEventListener('focus',showSuggestions);
  search.addEventListener('keydown',event=>{
    if(event.key==='ArrowDown'&&!suggestions.hidden){event.preventDefault();suggestions.querySelector('button')?.focus();}
    if(event.key==='Escape') suggestions.hidden=true;
    if(event.key==='Enter'&&!suggestions.hidden) suggestions.querySelector('button')?.click();
  });
  suggestions.addEventListener('keydown',event=>{
    const buttons=[...suggestions.querySelectorAll('button')];
    const index=buttons.indexOf(document.activeElement);
    if(event.key==='Escape'){suggestions.hidden=true;search.focus();suggestions.hidden=true;}
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();
      (buttons[index+(event.key==='ArrowDown'?1:-1)]||search).focus();
    }
  });
  document.querySelector('.top-search').addEventListener('focusout',event=>{
    if(!event.currentTarget.contains(event.relatedTarget)) suggestions.hidden=true;
  });

  function enhanceHome() {
    const home=view==='home'&&!search.value.trim();
    if (!home) return;
    const hour=new Date().getHours();
    $('collection-title').textContent=hour<12?text('Bonjour','Good morning'):hour<18?text('Bon après-midi','Good afternoon'):text('Bonsoir','Good evening');
    const resume=$('resume-card');
    const track=tracks().find(item=>item.id===lastPosition?.id);
    tint(resume,track?.artwork);
    const label=resume.querySelector('.resume-label');
    if(label&&!label.querySelector('progress')){
      const progress=element('progress','','');
      progress.max=track?.duration||1;progress.value=lastPosition?.seconds||0;
      progress.setAttribute('aria-label',text('Progression','Progress'));
      label.append(progress);
    }
    renderDiscovery();
  }
  window.addEventListener('spicify:premium-render',({detail})=>{
    const {groupList,groupView,searching}=detail;
    const grid=$('group-grid');
    grid.hidden=!groupList;
    collection.classList.toggle('group-overview',groupList);
    const home=view==='home'&&!searching;
    collection.classList.toggle('premium-home',home);
    if(groupList){
      const entries=groups(view,tracks()).sort((a,b)=>a.name.localeCompare(b.name,language));
      grid.replaceChildren(...entries.map(group=>groupCard(view,group)));
      if(!entries.length) grid.append(element('p','empty',t('Aucun titre dans cette collection.')));
      $('count').textContent=String(entries.length);
    }
    const group=groupView?groupSelection:null;
    window.spicifyNavigation.groupDetails(view,group);
    const list=searching?null:activePlaylist();
    tint(header,group?.tracks.find(track=>track.artwork)?.artwork || (list ? playlistCover(list) : null));
    const page=(searching?'search':view)+String(group?.name||'');
    if(previousPage!==page){
      previousPage=page;
      if(settings.motion&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
        header.animate?.([{opacity:.55,transform:'translateY(3px)'},{opacity:1,transform:'translateY(0)'}],{duration:200,easing:'ease-out'});
    }
    enhanceHome();
  });
  window.addEventListener('spicify:mini-update',()=>{
    const progress=$('resume-card').querySelector('progress');
    if(progress&&lastPosition?.id===current) progress.value=audio.currentTime;
  });

  const context = element('div','track-context','');
  context.setAttribute('popover','manual');
  context.id='track-action-menu';
  context.setAttribute('aria-label',t('Actions du morceau'));
  document.body.append(context);
  let anchor,hoverTimer;
  const actionHoverDelay=3000;
  function showActions(row,x,y,focus){
    if(!row||!context.showPopover)return;
    const actions=[row.querySelector('.track-main'),...row.querySelectorAll('.track-actions button:not(.track-more):not(.phone-track-menu)')].filter(Boolean);
    context.replaceChildren(...actions.map((action,index)=>{
      const label=index===0?t('Lecture'):(action.title||action.getAttribute('aria-label')||action.textContent);
      const item=element('button','',label);
      item.type='button';item.disabled=action.disabled;
      item.onclick=()=>{context.hidePopover();action.click();};
      return item;
    }));
    const track=tracks().find(item=>!item.local&&item.id===row.dataset.trackId);
    if(track){
      const share=element('button','','Partager le morceau');
      share.type='button';share.onclick=()=>{context.hidePopover();window.spicifyShare?.('track',track.id,track.title);};
      context.append(share);
    }
    const seed=tracks().find(item=>item.id===row.dataset.trackId);
    if(seed){
      const radio=element('button','','Lancer la radio du morceau');
      radio.type='button';radio.onclick=()=>{context.hidePopover();window.spicifyIntelligence?.radio(seed.title,[seed]);};
      context.append(radio);
    }
    if(!context.matches(':popover-open'))context.showPopover();
    context.style.left=Math.max(8,Math.min(x,innerWidth-context.offsetWidth-8))+'px';
    context.style.top=Math.max(8,Math.min(y,innerHeight-context.offsetHeight-8))+'px';
    if(focus)context.querySelector('button')?.focus();
  }
  const list=$('tracks');
  function decorateActions(){
    for(const actions of list.querySelectorAll('.track-actions:not(:has(.track-more))')){
      const more=element('button','track-more','⋯');more.type='button';
      more.setAttribute('aria-label',t('Actions du morceau'));more.setAttribute('aria-controls',context.id);
      const open=focus=>{
        if(!more.isConnected||document.body.classList.contains('phone-ui'))return;
        const bounds=more.getBoundingClientRect();anchor=more;showActions(actions.closest('.track-row'),bounds.right+4,bounds.top,focus);
      };
      more.onclick=()=>{clearTimeout(hoverTimer);open(true);};
      more.onpointerenter=event=>{
        clearTimeout(hoverTimer);
        if(event.pointerType==='mouse')hoverTimer=setTimeout(()=>open(false),actionHoverDelay);
      };
      more.onpointerleave=()=>clearTimeout(hoverTimer);
      actions.append(more);
    }
  }
  new MutationObserver(decorateActions).observe(list,{childList:true});decorateActions();
  list.addEventListener('contextmenu',event=>{
    const row=event.target.closest('.track-row');
    if(!row||document.body.classList.contains('phone-ui'))return;
    event.preventDefault();anchor=row.querySelector('.track-more');showActions(row,event.clientX,event.clientY,true);
  });
  document.addEventListener('pointerdown',event=>{if(!context.contains(event.target)&&!event.target.closest('.track-more'))context.hidePopover?.();});
  context.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();context.hidePopover();anchor?.focus();}});
  render();
})();
