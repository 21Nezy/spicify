(() => {
  const language=(fr,en)=>uiLanguage==='en'?en:fr;
  const dialog=$('lyrics-dialog');
  const mode=$('lyrics-mode');
  const follow=$('lyrics-follow');
  const offsets=read('lyrics-offsets',{});
  const prefs={mode:'classic',size:100,spacing:1,align:'start',blur:24,opacity:.36,speed:250,dynamic:true,auto:true,...read('lyrics-ui',{})};
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let selected, version=0, lines=[], active=-2, request, wordsAvailable=false, manualScroll=false, frame;
  const trackKey=()=>selected?.id.replace(/^offline-/,'');
  const offset=()=>Math.max(-15,Math.min(15,Number(offsets?.[trackKey()])||0));
  const panels=['sidebar','mobile','stage'].map(name=>{
    const root=$('lyrics-'+name), scroll=element('div','lyrics-scroll','');
    root.className='lyrics-panel';root.hidden=true;
    const heading=element('div','lyrics-heading','');
    if(name!=='mobile')heading.append(element('strong','',t('Paroles')));
    if(name==='sidebar'){
      const button=element('button','lyrics-expand','⛶');
      button.type='button';button.title=t('Paroles en plein écran');
      button.setAttribute('aria-label',t('Afficher les paroles en plein écran'));
      button.onclick=()=>$('open-lyrics').click();
      heading.append(button);
    }
    const status=element('p','lyrics-status','');
    const gap=element('p','lyrics-gap',language('Passage instrumental','Instrumental break'));
    gap.hidden=true;
    scroll.setAttribute('role','group');scroll.setAttribute('aria-label',t('Paroles synchronisées'));
    if(heading.childElementCount)root.append(heading);
    root.append(status,scroll,gap);
    return {name,root,status,scroll,gap,buttons:[],words:[],near:new Set()};
  });
  const reader=panels.find(panel=>panel.name==='mobile');
  const time=(minutes,seconds,fraction)=>Number(minutes)*60+Number(seconds)+Number('0.'+(fraction||'0'));
  function parseLrc(source){
    const shift=Number(source.match(/^\s*\[offset:\s*([+-]?\d+)\]/im)?.[1]||0)/1000;
    const output=[];
    for(const line of source.split(/\r?\n/)){
      const stamps=[...line.matchAll(/\[(\d+):([0-5]\d)(?:[.,:](\d{1,3}))?\]/g)];
      if(!stamps.length)continue;
      const last=stamps.at(-1), body=line.slice(last.index+last[0].length).trim();
      const anchors=[...body.matchAll(/<(\d+):([0-5]\d)(?:[.,:](\d{1,3}))?>/g)];
      const words=stamps.length===1 ? anchors.map((stamp,index)=>({
        time:Math.max(0,time(...stamp.slice(1))-shift),
        text:body.slice(stamp.index+stamp[0].length,anchors[index+1]?.index),
      })).filter(word=>word.text) : [];
      for(const stamp of stamps)output.push({
        time:Math.max(0,time(...stamp.slice(1))-shift),
        text:body.replace(/<\d+:[0-5]\d(?:[.,:]\d{1,3})?>/g,''),
        words:words.map((word,index)=>({...word,end:anchors[index+1] && Math.max(0,time(...anchors[index+1].slice(1))-shift)})),
      });
    }
    return output;
  }
  function sanitize(items){
    if(!Array.isArray(items))return [];
    return items.filter(line=>Number.isFinite(line?.time)&&line.time>=0&&typeof line.text==='string')
      .map(line=>({...line, words:Array.isArray(line.words)?line.words.filter(word=>Number.isFinite(word?.time)&&typeof word.text==='string'):[]}))
      .sort((a,b)=>a.time-b.time).slice(0,2000);
  }
  function syncModes(){
    mode.querySelector('[value=karaoke]').disabled=!wordsAvailable;
    mode.value=prefs.mode==='karaoke'&&!wordsAvailable?'classic':prefs.mode;
    if(!mode.value)mode.value='classic';
    dialog.dataset.mode=mode.value;
  }
  function syncFollow(){follow.hidden=prefs.auto&&!manualScroll || !lines.length;}
  function display(items,message='',plain=''){
    lines=sanitize(items);
    if(!lines.some(line=>line.text.trim()))lines=[];
    wordsAvailable=lines.some(line=>line.words.length);
    active=-2;
    syncModes();
    for(const panel of panels){
      panel.status.textContent=message;
      panel.status.hidden=!message;
      panel.scroll.hidden=!lines.length&&!plain;
      panel.scroll.classList.toggle('unsynced',Boolean(plain));
      panel.scroll.replaceChildren();
      panel.buttons=lines.map((line,index)=>{
        if(!line.text.trim())return null;
        const button=element('button','lyrics-line',line.text);
        button.type='button';
        button.onclick=()=>{
          if(!Number.isFinite(audio.duration))return;
          stopFade();fadeAttempted=-1;
          audio.currentTime=Math.max(0,Math.min(line.time+offset(),audio.duration));
          if(panel===reader&&prefs.auto)manualScroll=false;
          syncFollow();sync(true);
        };
        panel.scroll.append(button);
        return button;
      });
      if(plain)panel.scroll.append(element('p','lyrics-plain',plain));
      panel.scroll.scrollTop=0;
      panel.near.clear();
      panel.gap.hidden=true;
    }
    reader.words=lines.map((line,index)=>{
      if(!line.words.length||!reader.buttons[index])return [];
      const count=line.words.map(word=>word.text).join('').length;
      if(!count || line.words.map(word=>word.text).join('').replace(/\s/g,'') !== line.text.replace(/\s/g,''))return [];
      const spans=line.words.map(word=>element('span','lyric-word',word.text));
      reader.buttons[index].replaceChildren(...spans);
      return spans;
    });
    syncFollow();sync(true);
  }
  function sync(force=false){
    if(!lines.length)return;
    const position=audio.currentTime-offset();
    let left=0,right=lines.length;
    while(left<right){
      const middle=(left+right)>>1;
      if(lines[middle].time<=position)left=middle+1;
      else right=middle;
    }
    const index=left-1;
    const item=lines[index];
    const instrumental=item && (!item.text.trim()||Number.isFinite(item.end)&&position>=item.end);
    const next=instrumental ? -1 : index;
    if(force||next!==active||(instrumental&&reader.gap.hidden)){
      const previous=active;active=next;
      const behavior=force||!settings.motion||reducedMotion.matches?'instant':'smooth';
      for(const panel of panels){
        const {scroll,buttons}=panel;
        buttons[previous]?.removeAttribute('aria-current');
        const line=buttons[next];
        line?.setAttribute('aria-current','true');
        scroll.classList.toggle('instrumental-gap',Boolean(instrumental));
        panel.gap.hidden=!instrumental;
        for(const button of panel.near)delete button.dataset.near;
        panel.near.clear();
        for(let i=Math.max(0,index-2);i<=Math.min(buttons.length-1,index+2);i++){
          const item=buttons[i];
          if(item){item.dataset.near=String(Math.abs(i-index));panel.near.add(item);}
        }
        if(!scroll.clientHeight||panel===reader&&(!prefs.auto||manualScroll))continue;
        if(!line){
          if(index<0)scroll.scrollTo({top:0,behavior});
          continue;
        }
        const rect=scroll.getBoundingClientRect();
        const scale=rect.height/scroll.offsetHeight||1;
        const delta=(line.getBoundingClientRect().top-rect.top)/scale;
        scroll.scrollTo({top:scroll.scrollTop+delta-(scroll.clientHeight-line.offsetHeight)/2,behavior});
      }
    }
    if(dialog.open&&mode.value==='karaoke'&&active>=0)updateWords(position);
  }
  function updateWords(position){
    const spans=reader.words[active];
    if(!spans?.length)return;
    lines[active].words.forEach((word,index)=>{
      const progress=position<word.time ? 0
        : Number.isFinite(word.end)&&word.end>word.time ? Math.min(1,(position-word.time)/(word.end-word.time)) : 1;
      spans[index].style.setProperty('--word-progress',Math.round(progress*100)+'%');
    });
  }
  function repaint(){
    frame=0;
    if(!dialog.open||mode.value!=='karaoke'||audio.paused||document.hidden)return;
    sync();frame=requestAnimationFrame(repaint);
  }
  function schedule(){
    if(!frame&&dialog.open&&mode.value==='karaoke'&&!audio.paused)frame=requestAnimationFrame(repaint);
  }
  function stopFollowing(){
    if(!dialog.open||!reader.scroll.clientHeight||!lines.length)return;
    manualScroll=true;syncFollow();
  }
  for(const name of ['wheel','touchmove'])reader.scroll.addEventListener(name,stopFollowing,{passive:true});
  reader.scroll.addEventListener('keydown',event=>{
    if(['ArrowDown','ArrowUp','PageDown','PageUp','Home','End'].includes(event.key))stopFollowing();
  });
  reader.scroll.addEventListener('pointerdown',event=>{
    if(event.target===reader.scroll)stopFollowing();
  });
  follow.onclick=()=>{prefs.auto=true;controls.auto.checked=true;manualScroll=false;writePrefs();sync(true);};
  const controls=Object.fromEntries(['size','spacing','align','blur','opacity','speed','dynamic','auto'].map(name=>[name,$('lyrics-'+name)]));
  const cssVars={size:'--lyrics-font-scale',spacing:'--lyrics-line-spacing',blur:'--lyrics-blur',opacity:'--lyrics-inactive',speed:'--lyrics-speed'};
  function writePrefs(){
    for(const [key,property] of Object.entries(cssVars))dialog.style.setProperty(property,prefs[key]+(key==='blur'?'px':key==='speed'?'ms':''));
    dialog.dataset.align=prefs.align;
    dialog.dataset.dynamic=String(prefs.dynamic);
    save('lyrics-ui',prefs);syncFollow();
  }
  for(const [name,node] of Object.entries(controls)){
    if(node.type==='checkbox')node.checked=prefs[name];
    else node.value=prefs[name];
    node.addEventListener('input',()=>{
      prefs[name]=node.type==='checkbox'?node.checked:node.type==='range'?Number(node.value):node.value;
      if(name==='auto'&&prefs.auto)manualScroll=false;
      writePrefs();sync(true);
    });
  }
  mode.onchange=()=>{prefs.mode=mode.value;syncModes();writePrefs();sync(true);schedule();};
  const shift=$('lyrics-offset');
  shift.onchange=()=>{
    if(!selected)return;
    const key=trackKey(),value=Math.max(-15,Math.min(15,Number(shift.value)||0));
    if(value)offsets[key]=value;
    else delete offsets[key];
    shift.value=value;
    save('lyrics-offsets',offsets);sync(true);
  };
  writePrefs();syncModes();

  const onlineCache=new Map();
  const matchText=text=>String(text??'').normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const baseTitle=title=>title.replace(/\s*[([\-–]?\s*(?:feat\.?|ft\.?|featuring)\s+.*$/i,'').trim();
  const leadArtist=artist=>artist.split(',')[0].trim();
  const sourceLabel=t('Paroles fournies par LRCLIB');
  async function searchLyrics(title,artist,signal){
    const query=new URLSearchParams({track_name:title,artist_name:artist});
    const response=await fetch('/api/lyrics/search?'+query,{signal});
    if(!response.ok)throw Error('LRCLIB '+response.status);
    return response.json();
  }
  async function onlineLyrics(track,signal){
    const title=track.title?.trim(),artist=track.artist?.trim();
    if(!title||!artist||/^(artiste inconnu|unknown artist)$/i.test(artist))return {};
    const key=track.id.replace(/^offline-/,'');
    if(onlineCache.has(key))return onlineCache.get(key);
    const duration=Number(track.duration), mainTitle=baseTitle(title), mainArtist=leadArtist(artist);
    const matches=items=>items.filter(item=>
      matchText(baseTitle(item.trackName||''))===matchText(mainTitle)&&
      (matchText(item.artistName)===matchText(artist)||matchText(leadArtist(item.artistName||''))===matchText(mainArtist))&&
      (!(duration>0)||Math.abs(item.duration-duration)<=3)
    );
    let candidates=matches(await searchLyrics(title,artist,signal));
    if(!candidates.length&&(mainTitle!==title||mainArtist!==artist))candidates=matches(await searchLyrics(mainTitle,mainArtist,signal));
    const rank=item=>item.lines?.some(line=>line.words?.length)?3:item.syncedLyrics?2:item.plainLyrics?1:0;
    candidates.sort((a,b)=>Number(matchText(b.albumName)===matchText(track.album))-Number(matchText(a.albumName)===matchText(track.album))||
      rank(b)-rank(a)||(duration>0?Math.abs(a.duration-duration)-Math.abs(b.duration-duration):0));
    const match=candidates[0];
    const result=match?{
      lines:match.lines?.some(line=>line.words?.length)?match.lines:(match.syncedLyrics?parseLrc(match.syncedLyrics):[]),
      plain:match.plainLyrics, instrumental:match.instrumental===true,
    }:{};
    if(onlineCache.size>=120)onlineCache.delete(onlineCache.keys().next().value);
    onlineCache.set(key,result);
    return result;
  }

  async function load(track){
    const ticket=++version;
    request?.abort();request=new AbortController();
    const signal=request.signal;
    selected=track;manualScroll=false;
    $('open-lyrics').disabled=!track;
    $('lyrics-dialog-title').textContent=track?.title||'';
    $('lyrics-dialog-artist').textContent=track?.artist||'';
    const backdrop=$('lyrics-backdrop');
    backdrop.hidden=!track?.artwork;
    if(track?.artwork)backdrop.src=track.artwork;
    else backdrop.removeAttribute('src');
    for(const {root} of panels)root.hidden=!track;
    shift.value=offset();
    display([],track?t('Recherche des paroles…'):'');
    if(!track){dialog.close();return;}
    const id=trackKey();
    try{
      const imported=await storage('readonly',store=>store.get(id),'lyrics').catch(()=>null);
      if(ticket!==version)return;
      if(imported){display(parseLrc(imported));return;}
      if(!track.local||track.id.startsWith('offline-')){
        const response=await fetch('/api/tracks/'+encodeURIComponent(id)+'/lyrics',{signal});
        if(response.ok){
          const data=await response.json();
          if(ticket!==version)return;
          const items=data.lrc?parseLrc(data.lrc):sanitize(data.lines);
          if(items.some(line=>line.text.trim())){display(items);return;}
        }
      }
    }catch{if(ticket!==version)return;}
    if(ticket!==version)return;
    try{
      const result=await onlineLyrics(track,signal);
      if(ticket!==version)return;
      if(result.lines?.some(line=>line.text.trim()))display(result.lines,sourceLabel);
      else if(result.instrumental)display([],language('Titre instrumental','Instrumental track')+' · LRCLIB');
      else if(result.plain)display([],language('Paroles non synchronisées','Unsynced lyrics')+' · LRCLIB',result.plain);
      else display([],t('Paroles synchronisées introuvables.'));
    }catch{if(ticket===version)display([],t('LRCLIB est indisponible.'));}
  }
  window.addEventListener('spicify:lyrics-track',event=>load(event.detail));
  const options=$('lyrics-options');
  $('lyrics-settings-toggle').onclick=()=>{
    options.hidden=!options.hidden;
    $('lyrics-settings-toggle').setAttribute('aria-expanded',String(!options.hidden));sync(true);
  };
  $('open-lyrics').onclick=()=>{
    if(dialog.open)return;
    manualScroll=false;dialog.showModal();syncFollow();sync(true);schedule();
  };
  for(const control of ['prev','play','next'])$('lyrics-'+control).onclick=()=>$(control).click();
  function updateTransport(){
    if(!dialog.open)return;
    const seek=$('lyrics-seek'), master=$('seek');
    seek.max=master.max;seek.value=master.value;seek.disabled=master.disabled;
    $('lyrics-time').textContent=$('elapsed').textContent+' / '+$('duration').textContent;
    const play=$('lyrics-play');
    play.textContent=$('play').textContent;
    play.setAttribute('aria-label',$('play').getAttribute('aria-label'));
  }
  $('open-lyrics').addEventListener('click',updateTransport);
  window.addEventListener('spicify:mini-update',updateTransport);
  dialog.addEventListener('close',()=>{cancelAnimationFrame(frame);frame=0;});
  $('fullscreen').addEventListener('click',()=>requestAnimationFrame(()=>sync(true)));
  for(const deck of [audio,spareAudio]){
    deck.addEventListener('timeupdate',()=>{if(deck===audio){sync();schedule();}});
    for(const name of ['seeked','pause','play'])deck.addEventListener(name,()=>{if(deck===audio){sync(true);schedule();}});
  }
})();
