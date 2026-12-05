(() => {
  const phone=matchMedia('(max-width:760px), (pointer:coarse) and (max-height:520px)');
  if(window.spicifyDesktop)return;
  const nav=document.querySelector('.mobile-navigation'), scroller=document.querySelector('.collection');
  const search=$('search'), stage=$('player-stage');
  const node=(tag,cls,label='')=>element(tag,cls,label);
  const button=(label,fn)=>{const b=node('button','',label);b.type='button';b.onclick=fn;return b;};
  const bar=node('div','phone-mini');
  const image=node('img','');image.alt='';
  const title=node('strong',''),artist=node('small',''),copy=node('span','phone-copy');
  copy.append(title,artist);
  const open=button('',()=>$('fullscreen').click());open.className='phone-open';open.setAttribute('aria-label','Ouvrir le lecteur');open.append(image,copy);
  const play=button('▶',()=>$('play').click()),next=button('⏭',()=>$('next').click());
  next.setAttribute('aria-label','Suivant');
  const progress=node('progress','');progress.max=1;progress.setAttribute('aria-label','Progression');
  bar.append(open,play,next,progress);nav.before(bar);
  const back=button('←',()=>window.history.back());back.id='phone-back';back.setAttribute('aria-label','Retour');
  document.querySelector('.top-start').prepend(back);
  let page='home', applying=false, last, pendingScroll, searchTimer, modalDepth=0;
  const historyKey='spicifyPhone';
  const route=()=>({page,view,query:search.value,group:groupSelection?.name||'',scroll:scroller.scrollTop});
  const key=value=>[value.page,value.view,value.group].join('|');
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
    back.hidden=page==='home'&&view==='home';
    for(const b of nav.querySelectorAll('button')){
      if(b.dataset.mobileView===page)b.setAttribute('aria-current','page');
      else b.removeAttribute('aria-current');
    }
  }
  function navigate(target){
    page=target;groupSelection=null;search.value='';
    view=target==='favorites'?'favorites':target==='library'?'all':'home';
    render();write();
    if(target==='search')search.focus();
  }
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
    groupSelection=snapshot.group?{name:snapshot.group,tracks:tracks().filter(track=>track[view==='artists'?'artist':'album']===snapshot.group)}:null;
    document.body.dataset.phonePage=page;
    render();applying=false;write(true);
    requestAnimationFrame(()=>{scroller.scrollTop=snapshot.scroll;});
  });
  scroller.addEventListener('scroll',()=>{
    clearTimeout(pendingScroll);
    if(!applying&&phone.matches)pendingScroll=setTimeout(()=>{if(key(route())===key(last||{}))write(true);},100);
  },{passive:true});
  const searchTools=node('section','phone-search-tools');
  const library=node('div','phone-library');
  for(const [name,id] of [['Titres','all'],['Albums','albums'],['Artistes','artists'],['Favoris','favorites'],['Téléchargements','local']]){
    library.append(button(name,()=>document.querySelector('[data-view="'+id+'"]').click()));
  }
  library.append(button('Playlists',()=>{
    const side=sidePanels.library;
    if(side.panel.hidden)side.button.click();
    document.body.classList.toggle('mobile-library-open');
  }));
  $('collection-title').parentElement.after(library,searchTools);
  function searches(){
    searchTools.replaceChildren();
    const query=normalize(search.value.trim());
    if(!query){
      for(const value of read('phone-searches',[]))searchTools.append(button(value,()=>{search.value=value;render();}));
      return;
    }
    for(const type of ['artist','album']){
      const groups=new Map();
      for(const track of tracks())if(track[type]&&normalize(track[type]).includes(query)){
        const name=track[type];if(!groups.has(name))groups.set(name,[]);groups.get(name).push(track);
      }
      for(const [name,items] of [...groups].slice(0,4))searchTools.append(button((type==='artist'?'Artiste · ':'Album · ')+name,()=>{
        remember();page='library';search.value='';view=type==='artist'?'artists':'albums';groupSelection={name,tracks:items};render();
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
  search.addEventListener('input',()=>{
    if(!phone.matches)return;
    clearTimeout(searchTimer);
    searchTimer=setTimeout(remember,1100);
  });
  window.addEventListener('spicify:premium-render',()=>{
    if(!phone.matches)return;
    if(page!=='search'&&page!=='library'&&view!=='home')page=view==='favorites'?'favorites':'library';
    write();
    if(page==='search')searches();
  });
  function toggle(){
    document.body.classList.toggle('phone-ui',phone.matches);
    const report=document.querySelector('.playback-report');
    if(report)(phone.matches?bar:document.querySelector('body > footer')).append(report);
    if(phone.matches)write(true);
  }
  phone.addEventListener('change',toggle);toggle();
  function update(){
    if(!phone.matches)return;
    title.textContent=$('playing').textContent;artist.textContent=$('artist').textContent;
    const url=$('player-artwork').querySelector('img')?.src;
    if(url&&image.src!==url)image.src=url;
    play.textContent=playbackIsActive()?'Ⅱ':'▶';
    play.setAttribute('aria-label',playbackIsActive()?'Pause':'Lecture');
    progress.value=audio.duration>0&&Number.isFinite(audio.duration)?audio.currentTime/audio.duration:0;
    remaining.textContent=audio.duration>0&&Number.isFinite(audio.duration)?'−'+formatTime(Math.max(0,audio.duration-audio.currentTime)):'';
  }
  const remaining=node('output','phone-remaining');
  $('stage-time').after(remaining);
  window.addEventListener('spicify:mini-update',update);update();
  const extras=node('div','phone-stage-actions');
  for(const [label,id] of [['File','queue-open'],['Connect','open-connect'],['Paroles','open-lyrics']])extras.append(button(label,()=>$(id).click()));
  extras.append(button('⋯',()=>{
    const row=[...$('tracks').querySelectorAll('.track-row')].find(item=>item.querySelector('.track-main[aria-current]'));
    if(row)showActions(row);
    else {
      const track=tracks().find(item=>item.id===current);
      if(!track)return;
      sheet.replaceChildren(node('h3','',track.title),button('Ajouter à une playlist',()=>{sheet.close();choosePlaylist(track);}),
        button('Ajouter à la file',()=>{sheet.close();if(!queue.includes(track.id)){queue.push(track.id);renderQueue();notice('Ajouté à la file d’attente.');}}),
        button('Fermer',()=>sheet.close()));
      sheet.showModal();
    }
  }));
  stage.querySelector('.stage-bottom').append(extras);
  const sheet=node('dialog','phone-sheet');
  sheet.setAttribute('aria-label','Actions du morceau');
  document.body.append(sheet);
  const trackList=$('tracks');
  function showActions(row){
    if(!row||sheet.open)return;
    const actions=[...row.querySelectorAll('.track-actions > button:not(.phone-track-menu)')];
    sheet.replaceChildren(node('h3','',row.querySelector('.track-title')?.textContent||'Actions'));
    for (const action of actions) {
      const label=action.title||action.getAttribute('aria-label');
      if(label)sheet.append(button(label,()=>{sheet.close();action.click();}));
    }
    const track=tracks().find(item=>!item.local&&item.id===row.dataset.trackId);
    if(track)sheet.append(button('Partager le morceau',()=>window.spicifyShare?.('track',track.id,track.title,sheet)));
    const seed=tracks().find(item=>item.id===row.dataset.trackId);
    if(seed)sheet.append(button('Lancer la radio',()=>{sheet.close();window.spicifyIntelligence?.radio(seed.title,[seed]);}));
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
  let start;
  cover.addEventListener('touchstart',event=>{const p=event.touches[0];start={x:p.clientX,y:p.clientY};},{passive:true});
  cover.addEventListener('touchend',event=>{
    if(!phone.matches||!start)return;
    const p=event.changedTouches[0],x=p.clientX-start.x,y=p.clientY-start.y;start=null;
    if(Math.abs(x)>62&&Math.abs(x)>1.5*Math.abs(y))$(x<0?'next':'prev').click();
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
  const black=button('OLED Black',()=>{
    const on=document.documentElement.dataset.phoneOled!=='true';
    document.documentElement.dataset.phoneOled=String(on);
    black.setAttribute('aria-pressed',String(on));save('phone-oled',on);
  });
  document.documentElement.dataset.phoneOled=String(read('phone-oled',false));
  black.setAttribute('aria-pressed',document.documentElement.dataset.phoneOled);
  phoneOptions.append(black,button('Spicify Connect',()=>{quality.close();$('open-connect').click();}),
    button('Réglages des paroles',()=>{if(current){quality.close();$('open-lyrics').click();$('lyrics-settings-toggle').click();}else notice('Lance un titre pour ouvrir les paroles.');}));
  quality.append(phoneOptions);
  for(const select of quality.querySelectorAll('.source-quality-select')){
    let activeSheet;
    const picker=button(select.selectedOptions[0]?.textContent||'Qualité',()=>{
      if(activeSheet?.open)return;
      activeSheet=node('dialog','phone-sheet');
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
