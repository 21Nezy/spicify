(() => {
  const language=(fr,en)=>uiLanguage==='en'?en:fr;
  const dialog=$('lyrics-dialog');
  const stage=$('player-stage');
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
    return {name,root,status,scroll,gap,buttons:[],words:[],near:new Set(),currentWord:null};
  });
  const reader=panels.find(panel=>panel.name==='mobile');
  const stagePanel=panels.find(panel=>panel.name==='stage');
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
  const searchKey='@spicify:library-lyrics';
  const searchIndex=new Map();
  let searchStatus='idle';
  const remember=(id,text)=>searchIndex.set(id,window.spicifySmartSearch.lyricTokens(text));
  function loadSearchIndex(){
    if(searchStatus!=='idle')return;
    searchStatus='loading';
    storage('readonly',store=>{
      const request=store.openCursor();
      request.onsuccess=()=>{
        const cursor=request.result;
        if(!cursor)return;
        if(cursor.key===searchKey&&Array.isArray(cursor.value)){
          for(const [id,text] of cursor.value.filter(item=>Array.isArray(item)&&typeof item[1]==='string')){
            if(!searchIndex.has(id))remember(id,text);
          }
        }else if(typeof cursor.value==='string'){
          remember(cursor.key,sanitize(parseLrc(cursor.value.slice(0,256*1024))).map(line=>line.text).join(' '));
        }
        cursor.continue();
      };
      return request;
    },'lyrics').then(()=>{searchStatus='ready';},()=>{searchStatus='unavailable';}).finally(()=>{
      if(window.spicifySmartSearch.parse($('search').value).filters.some(item=>item.field==='lyrics'))render();
    });
  }
  window.spicifyLyricsSearch={
    lookup(id){loadSearchIndex();return searchIndex.get(id);},
    status(){loadSearchIndex();return searchStatus;}
  };
  function indexLibraryLyrics(id,text){
    const excerpt=text.slice(0,32*1024);
    if(!excerpt.trim())return;
    remember(id,excerpt);
    storage('readwrite',store=>{
      const request=store.get(searchKey);
      request.onsuccess=()=>{
        const entries=Array.isArray(request.result)?request.result:[];
        store.put([[id,excerpt],...entries.filter(entry=>Array.isArray(entry)&&entry[0]!==id)].slice(0,40),searchKey);
      };
      return request;
    },'lyrics').catch(()=>{});
    if(window.spicifySmartSearch.parse($('search').value).filters.some(item=>item.field==='lyrics'))render();
  }
  function wordRanges(line,index) {
    const bound=lines[index+1]?.time ?? (audio.duration>line.time&&Number.isFinite(audio.duration) ? audio.duration : line.time+4);
    const last=Math.max(line.time,Math.min(Number.isFinite(line.end)?line.end:bound,bound));
    const words=line.words;
    if(words.length&&words.every((word,i)=>word.time>=line.time&&word.time<last&&(!i||word.time>=words[i-1].time))&&
       words.map(word=>word.text).join('').replace(/\s/g,'')===line.text.replace(/\s/g,'')){
      return words.map((word,i)=>{
        const next=words[i+1]?.time??Math.min(last,word.time+1.35);
        const end=Number.isFinite(word.end)?Math.min(next,word.end):next;
        const text=word.text.trim();
        const separator=i&& !/^\s/.test(word.text)&&!/\s$/.test(words[i-1].text)&&
          line.text.includes(words[i-1].text.trim()+' '+text)?' ':'';
        return {...word,text:separator+word.text,end:Math.max(word.time,end)};
      });
    }
    return [];
  }
  function wordSpan(word,button) {
    const [,left,text,right]=word.text.match(/^(\s*)(.*?)(\s*)$/su);
    if(left)button.append(document.createTextNode(left));
    const span=element('span','lyric-word',text);
    button.append(span);
    if(right)button.append(document.createTextNode(right));
    return span;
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
    const ranges=lines.map(wordRanges);
    wordsAvailable=ranges.some(range=>range.length);
    active=-2;
    syncModes();
    for(const panel of panels){
      panel.status.textContent=message;
      panel.status.hidden=!message;
      panel.currentWord=null;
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
      panel.words=panel.name==='sidebar'?[]:ranges.map((range,index)=>{
        const button=panel.buttons[index];
        if(!button||!range.length)return [];
        button.setAttribute('aria-label',lines[index].text);
        button.replaceChildren();
        return range.map(word=>({word,span:wordSpan(word,button)}));
      });
      panel.scroll.scrollTop=0;
      panel.near.clear();
      panel.gap.hidden=true;
    }
    syncFollow();sync(true);
    schedule();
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
    updateWords(stagePanel,position,stage.open&&stage.dataset.mode==='karaoke');
    updateWords(reader,position,dialog.open&&mode.value==='karaoke');
  }
  function updateWords(panel,position,visible) {
    const entries=visible?panel.words[active]:null;
    const next=entries?.findLast(({word})=>position>=word.time&&position<word.end)?.span;
    if(next!==panel.currentWord){
      panel.currentWord?.removeAttribute('data-word-current');
      next?.setAttribute('data-word-current','');
      panel.currentWord=next;
    }
  }
  const wordView=()=>stage.open&&stage.dataset.mode==='karaoke'||dialog.open&&mode.value==='karaoke';
  function repaint(){
    frame=0;
    if(!wordView()||audio.paused||document.hidden||!wordsAvailable)return;
    sync();frame=requestAnimationFrame(repaint);
  }
  function schedule(){
    if(!frame&&wordView()&&wordsAvailable&&!audio.paused&&!document.hidden)frame=requestAnimationFrame(repaint);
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
    let embeddedPlain;
    try{
      const imported=await storage('readonly',store=>store.get(id),'lyrics').catch(()=>null);
      if(ticket!==version)return;
      if(typeof imported==='string'&&imported){display(parseLrc(imported));return;}
      if(!track.local||track.id.startsWith('offline-')){
        const response=await fetch('/api/tracks/'+encodeURIComponent(id)+'/lyrics',{signal});
        if(response.ok){
          const data=await response.json();
          if(ticket!==version)return;
          const items=data.lrc?parseLrc(data.lrc):sanitize(data.lines);
          if(typeof data.plainLyrics==='string')embeddedPlain=data.plainLyrics;
          if(items.some(line=>line.text.trim())){
            indexLibraryLyrics(id,sanitize(items).map(line=>line.text).join(' '));
            display(items);return;
          }
          if(embeddedPlain)indexLibraryLyrics(id,embeddedPlain);
        }
      }
    }catch{if(ticket!==version)return;}
    if(ticket!==version)return;
    try{
      const result=await onlineLyrics(track,signal);
      if(ticket!==version)return;
      if(result.lines?.some(line=>line.text.trim()))display(result.lines,sourceLabel);
      else if(result.instrumental)display([],language('Titre instrumental','Instrumental track')+' · LRCLIB');
      else if(embeddedPlain)display([],language('Paroles intégrées non synchronisées','Unsynced embedded lyrics'),embeddedPlain);
      else if(result.plain)display([],language('Paroles non synchronisées','Unsynced lyrics')+' · LRCLIB',result.plain);
      else display([],t('Paroles synchronisées introuvables.'));
    }catch{if(ticket===version)display([],t('LRCLIB est indisponible.'));}
  }
  window.addEventListener('spicify:lyrics-track',event=>load(event.detail));
  const options=$('lyrics-options');
  window.spicifyLyricDraft={
    valid:source=>typeof source==='string'&&source.length<=256*1024&&new TextEncoder().encode(source).length<=256*1024&&
      parseLrc(source).some(line=>line.text.trim()),
    lines:source=>sanitize(parseLrc(source)),
    read:id=>storage('readonly',store=>store.get(id),'lyrics'),
    async save(id,source){
      if(!window.spicifyLyricDraft.valid(source))throw Error(language('Un fichier LRC synchronisé est nécessaire.','A timed LRC file is required.'));
      await storage('readwrite',store=>store.put(source,id),'lyrics');
      remember(id,sanitize(parseLrc(source)).map(line=>line.text).join(' '));
      if(trackKey()===id)await load(selected);
    }
  };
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
    seek.max=master.max;seek.disabled=master.disabled;
    if(!window.spicifyPlayer?.seeking('lyrics-seek')){
      seek.value=audio.currentTime;
      $('lyrics-time').textContent=formatTime(audio.currentTime)+' / '+$('duration').textContent;
    }
    const play=$('lyrics-play');
    play.textContent=audio.paused?'▶':'Ⅱ';
    play.setAttribute('aria-label',$('play').getAttribute('aria-label'));
  }
  $('open-lyrics').addEventListener('click',updateTransport);
  window.addEventListener('spicify:mini-update',updateTransport);
  dialog.addEventListener('close',()=>{cancelAnimationFrame(frame);frame=0;});
  const stageState=new MutationObserver(()=>{
    if(stage.open){sync(true);schedule();}
    else updateWords(stagePanel,0,false);
  });
  stageState.observe(stage,{attributes:true,attributeFilter:['open']});
  window.addEventListener('spicify:stage-mode',()=>{sync(true);schedule();});
  document.addEventListener('visibilitychange',schedule);
  for(const deck of [audio,spareAudio]){
    deck.addEventListener('timeupdate',()=>{if(deck===audio){sync();schedule();}});
    for(const name of ['seeked','pause','play'])deck.addEventListener(name,()=>{if(deck===audio){sync(true);schedule();}});
  }
})();
