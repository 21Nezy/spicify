(() => {
  const scroller=document.querySelector('.collection');
  const pages=[];
  let index=-1, restoring=false;
  const back=$('nav-back'),forward=$('nav-forward');
  const search=$('search'),localSearch=$('collection-search');
  const identify=page=>JSON.stringify([page.view,page.group?.id,page.mix?.id||page.mix?.title,Boolean(page.search)]);
  function controls(){
    back.disabled=index<=0;
    forward.disabled=index===pages.length-1;
  }
  function record(){
    if(restoring)return;
    const next={view,group:groupSelection,mix:selectedMix,search:search.value,sort:playlistSort,
      local:localSearch.value,localOpen:!localSearch.hidden,scroll:scroller.scrollTop};
    const currentPage=pages[index];
    if(currentPage&&identify(currentPage)===identify(next))pages[index]=next;
    else{
      if(currentPage)currentPage.scroll=scroller.scrollTop;
      pages.splice(index+1);
      pages.push(next);
      if(pages.length>60)pages.shift();
      index=pages.length-1;
    }
    controls();
  }
  for(const field of [search,localSearch])field.addEventListener('input',()=>{
    if(!restoring&&pages[index]&&identify(pages[index])===identify({view,group:groupSelection,mix:selectedMix,search:search.value}))
      pages[index][field===search?'search':'local']=field.value;
  });
  function go(delta){
    const target=pages[index+delta];
    if(!target)return;
    pages[index].scroll=scroller.scrollTop;
    index+=delta;
    restoring=true;
    view=target.view;
    groupSelection=target.group;
    selectedMix=target.mix;
    search.value=target.search;
    render();
    if(view==='favorites'||activePlaylist()){
      playlistSort=target.sort;
      setCollectionSearch(target.localOpen);
      localSearch.value=target.local;
      render();
    }
    scroller.scrollTop=target.scroll;
    restoring=false;
    controls();
  }
  back.onclick=()=>go(-1);
  forward.onclick=()=>go(1);
  document.addEventListener('keydown',event=>{
    if(!event.altKey||!['ArrowLeft','ArrowRight'].includes(event.key)||event.target.closest?.('input,textarea,select,[contenteditable=true],dialog'))return;
    if((event.key==='ArrowLeft'?back:forward).disabled)return;
    event.preventDefault();
    go(event.key==='ArrowLeft'?-1:1);
  });

  function entries(track,kind){
    if(kind==='albums'){
      if(!track.album)return [];
      return [{id:track.albumId||normalize(track.album+' · '+(track.albumArtist||track.artist||'')),name:track.album}];
    }
    const names=Array.isArray(track.artists)&&track.artists.length?track.artists:[track.artist||''];
    return names.map(item=>{
      const name=typeof item==='string'?item:item?.name;
      return name?{id:item?.id||normalize(name),name}:null;
    }).filter(Boolean);
  }
  function groups(kind,library){
    const found=new Map();
    for(const track of library){
      for(const entry of entries(track,kind)){
        if(!found.has(entry.id))found.set(entry.id,{...entry,tracks:[]});
        const list=found.get(entry.id).tracks;
        if(list.at(-1)!==track)list.push(track);
      }
    }
    return [...found.values()];
  }
  function open(kind,group){
    for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
    view=kind;groupSelection=group;search.value='';render();
    $('collection-title').focus({preventScroll:true});
  }
  const pinnedKey='studio-pinned-groups';
  const readPins=()=>window.spicifyStudioPreferences.validate(pinnedKey,read(pinnedKey,[]))||[];
  function renderPinnedGroups(library){
    const section=$('studio-pinned-groups');
    const pins=readPins();
    const indexes=new Map([...new Set(pins.map(pin=>pin.kind))].map(kind=>
      [kind,new Map(groups(kind,library).map(group=>[group.id,group]))]));
    const cards=[];
    for(const pin of pins){
      const group=indexes.get(pin.kind)?.get(pin.id);
      if(!group)continue;
      const card=element('button','music-card','');
      card.type='button';
      const artwork=group.tracks.find(track=>track.artwork)?.artwork;
      if(artwork){
        const cover=new Image();
        cover.src=artwork;cover.alt='';cover.loading='lazy';
        card.append(cover);
      }
      card.append(element('strong','',group.name));
      card.onclick=()=>open(pin.kind,group);
      cards.push(card);
    }
    section.hidden=!cards.length;
    section.querySelector('.cards').replaceChildren(...cards);
  }
  window.spicifyPinnedGroups=renderPinnedGroups;
  window.addEventListener('spicify:studio-sync',event=>{
    if(event.detail.includes(pinnedKey))render();
  });
  function links(container,track,kind){
    if(!container||!track)return;
    const list=entries(track,kind);
    if(!list.length)return;
    container.replaceChildren();
    for(const entry of list){
      if(container.childNodes.length)container.append(', ');
      const node=element('button','music-link',entry.name);
      node.type='button';
      node.title=(kind==='albums'?'Ouvrir l’album ':'Ouvrir l’artiste ')+entry.name;
      node.onclick=()=>{
        const group=groups(kind,tracks()).find(item=>item.id===entry.id);
        if(group)open(kind,group);
      };
      container.append(node);
    }
  }
  function playGroup(order){
    const [first,...rest]=order;
    const ids=rest.map(track=>track.id);
    queue=[...new Set([...ids,...queue.filter(id=>id!==first.id)])];
    renderQueue();
    playTrack(first);
  }
  function albumOrder(list){
    if(!list.some(track=>Number(track.trackNumber)>0||Number(track.discNumber)>0))return list.slice();
    const position=value=>Number(value)>0?Number(value):Infinity;
    return list.slice().sort((a,b)=>(position(a.discNumber)-position(b.discNumber))||
      (position(a.trackNumber)-position(b.trackNumber)));
  }
  let detailLibrary, detailGroups;
  function relatedGroups(){
    const library=tracks();
    if(detailLibrary!==library){
      detailLibrary=library;
      detailGroups={albums:groups('albums',library),artists:groups('artists',library)};
    }
    return detailGroups;
  }
  function groupDetails(kind,group){
    const box=$('group-details');
    box.hidden=!group;
    box.replaceChildren();
    if(!group)return;
    const translated=(fr,en)=>uiLanguage==='en'?en:fr;
    const isAlbum=kind==='albums';
    const catalogue=relatedGroups();
    const order=isAlbum?albumOrder(group.tracks):group.tracks;
    box.dataset.kind=kind;
    const artwork=order.find(track=>track.artwork)?.artwork;
    box.dataset.cover=artwork||'';
    box.style.removeProperty('--group-color');
    if(artwork){
      const cover=new Image();
      cover.src=artwork;cover.alt='';cover.draggable=false;
      box.append(cover);
      if(settings.dynamicColors!==false)artworkColor(artwork).then(color=>{
        if(color&&box.dataset.cover===artwork)box.style.setProperty('--group-color',color);
      });
    }
    const details=element('div','group-details-copy','');
    const link=(label,action)=>{
      const item=element('button','','');
      item.type='button';item.textContent=label;item.onclick=action;return item;
    };
    const section=(title,choices)=>{
      if(!choices.length)return;
      const row=element('section','immersive-group-links','');
      row.append(element('h3','',title));
      const actions=element('div','group-actions','');
      actions.append(...choices);row.append(actions);details.append(row);
    };
    if(isAlbum){
      const track=group.tracks[0];
      const artist=element('div','track-meta','');
      links(artist,track,'artists');
      details.append(artist);
      const durations=order.map(track=>track.duration).filter(value=>Number.isFinite(value)&&value>0);
      const seconds=Math.round(durations.reduce((sum,value)=>sum+value,0));
      const years=[...new Set(order.map(track=>Number(track.year)).filter(year=>year>=1900&&year<=new Date().getFullYear()))];
      const duration=seconds?(durations.length<order.length?'≥ ':'')+(seconds>=3600?Math.floor(seconds/3600)+' h ':'')+
        Math.floor(seconds/60)%60+' min '+seconds%60+' s':'';
      details.append(element('p','immersive-group-meta',[years.length===1?String(years[0]):'',duration].filter(Boolean).join(' · ')));
      const discs=[...new Set(order.map(item=>Number(item.discNumber)).filter(value=>value>0))];
      if(discs.length>1)section(translated('Disques','Discs'),discs.map(disc=>link(translated('Lire le disque ','Play disc ')+disc,
        ()=>playGroup(order.filter(item=>Number(item.discNumber)===disc)))));
      const lead=normalize(track.albumArtist||track.artist||'');
      const neighbors=catalogue.albums.filter(item=>item.id!==group.id&&
        lead&&normalize(item.tracks[0]?.albumArtist||item.tracks[0]?.artist||'')===lead).slice(0,6);
      section(translated('Autres albums','Other albums'),neighbors.map(item=>link(item.name,()=>open('albums',item))));
    }else{
      const ids=new Set(order.map(track=>track.id));
      const listenCount=track=>Math.max(Number(deviceCounts[track.id])||0,listeningCounts.get(track.id)||0);
      const heard=order.reduce((sum,track)=>sum+listenCount(track),0);
      const liked=order.filter(track=>favorites.has(track.id)).length;
      details.append(element('p','immersive-group-meta',
        heard+translated(' lancement(s) enregistré(s) · ',' recorded start(s) · ')+liked+translated(' favori(s)',' favorite(s)')));
      const albums=catalogue.albums.filter(item=>item.tracks.some(track=>ids.has(track.id))).slice(0,8);
      section(translated('Discographie disponible','Available discography'),albums.map(item=>link(item.name,()=>open('albums',item))));
      const popular=order.filter(track=>listenCount(track)>0).sort((a,b)=>listenCount(b)-listenCount(a)).slice(0,4);
      section(translated('Les plus lancés sur ce profil','Most played on this profile'),popular.map(track=>link(track.title,()=>playTrack(track))));
      const related=window.spicifyMusicRadio.relatedArtists(catalogue.artists,group);
      section(translated('Crédits en commun','Shared credits'),related.filter(item=>item.joint)
        .map(({group:item,joint})=>link(item.name+' · '+joint,()=>open('artists',item))));
      section(translated('Artistes aux genres proches','Artists with shared genres'),related.filter(item=>!item.joint&&item.shared.length)
        .map(({group:item})=>link(item.name,()=>open('artists',item))));
    }
    const actions=element('div','group-actions','');
    const button=(label,action)=>{
      const item=element('button','',label);
      item.type='button';item.onclick=action;return item;
    };
    actions.append(
      button('Tout écouter',()=>playGroup(order)),
      button('Lecture aléatoire',()=>{
        const order=group.tracks.slice();
        for(let i=order.length-1;i>0;i--){
          const j=Math.floor(Math.random()*(i+1));
          [order[i],order[j]]=[order[j],order[i]];
        }
        playGroup(order);
      }),
      button('Ajouter à la file',()=>{
        const ids=group.tracks.map(track=>track.id).filter(id=>id!==current&&!queue.includes(id));
        if(ids.length)queue.push(...ids);
        renderQueue();
        notice(ids.length?ids.length+' titre(s) ajouté(s) à la file.':'Ces titres sont déjà dans la file.');
      })
    );
    const pin=button('',()=>{
      const pins=readPins();
      const index=pins.findIndex(item=>item.kind===kind&&item.id===group.id);
      if(index>=0)pins.splice(index,1);
      else if(pins.length<24&&group.id.length<=240)pins.push({kind,id:group.id});
      else{notice(t('Impossible d’épingler ce groupe.'));return;}
      save(pinnedKey,pins);
      setPinState();
    });
    function setPinState(){
      const active=readPins().some(item=>item.kind===kind&&item.id===group.id);
      pin.textContent=t(active?'Retirer de l’accueil':'Épingler à l’accueil');
      pin.setAttribute('aria-pressed',String(active));
    }
    setPinState();
    actions.append(pin);
    actions.append(button(t('Lancer la radio'),()=>window.spicifyIntelligence?.radio(group.name,group.tracks.slice(0,30))));
    if(group.tracks.some(track=>!track.local))actions.append(button(t('Partager'),()=>
      window.spicifyShare?.(kind==='albums'?'album':'artist',group.id,group.name)));
    details.append(actions);box.append(details);
  }
  document.addEventListener('dragstart',event=>{
    if(event.target instanceof HTMLImageElement)event.preventDefault();
  });
  window.spicifyNavigation={record,groups,open,links,groupDetails,albumOrder};
})();
