(() => {
  const copy = (fr, en) => uiLanguage === 'en' ? en : fr;
  const canonical = id => String(id).replace(/^offline-/, '');
  const localDay = date => [date.getFullYear(),date.getMonth()+1,date.getDate()].map((n,i)=>String(n).padStart(i?2:4,'0')).join('-');
  const dateFrom = key => new Date(...key.split('-').map((part,i)=>Number(part)-(i===1?1:0)));
  const moveDay = (date, offset) => new Date(date.getFullYear(),date.getMonth(),date.getDate()+offset);
  const formatDate = new Intl.DateTimeFormat(uiLanguage,{dateStyle:'medium'});
  const number = new Intl.NumberFormat(uiLanguage,{maximumFractionDigits:0});
  const hourLabel = hour => new Intl.DateTimeFormat(uiLanguage,{hour:'numeric'}).format(new Date(2000,0,1,hour));
  const amount = input => Number.isFinite(input) && input > 0 ? input : 0;
  const known = value => String(value||'').trim().replace(/^(artiste inconnu|unknown artist|unknown album|album inconnu)$/i,'');
  const genres = value => [...new Set(known(value).split(/[;,]/).map(known).filter(Boolean))];
  const recommendationKey='recommendation-options';
  function recommendationOptions(){
    const stored=read(recommendationKey,{});
    return {enabled:stored?.enabled!==false,discovery:[0,1,2].includes(stored?.discovery)?stored.discovery:1,
      acoustic:stored?.acoustic!==false,
      reduced:Array.isArray(stored?.reduced)?stored.reduced.filter(name=>typeof name==='string').slice(0,100):[],
      hidden:Array.isArray(stored?.hidden)?stored.hidden.filter(id=>typeof id==='string').slice(0,200):[]};
  }
  const loweredArtist=track=>normalize(known(track.artist));
  const artistPenalty=(options,track)=>options.reduced.includes(loweredArtist(track))?12:0;
  const flush = () => window.dispatchEvent(new Event('spicify:flush-insights'));
  const setting = $('intelligence-dj');
  const page = $('intelligence-page');
  const content = $('intelligence-content');
  $('intelligence-home-title').textContent=copy('Pour toi','For you');
  $('intelligence-home-more').textContent=copy('Mixes intelligents','Smart mixes');
  $('close-intelligence').textContent=copy('Retour','Back');
  page.querySelector('[data-intelligence=analysis]').textContent=copy('Analyse locale','Local analysis');
  setting.title=copy('Choisit automatiquement le titre suivant selon tes écoutes.','Automatically chooses the next track based on your listening.');
  const periods = [['day',copy('Jour','Day')],['week',copy('Semaine','Week')],['month',copy('Mois','Month')],['year',copy('Année','Year')]];
  let tab = 'mixes', insightPeriod = 'week', wrappedPeriod = 'month', slide = 0;
  let date = localDay(new Date()), focusFilter = null, editing = null, analysisBusy = false, graphArtist = '';
  let cachedDays, cachedRaw, cachedProfile;

  function loggedDays() {
    let raw = null;
    try { raw = localStorage.getItem(storagePrefix+'recap-days'); } catch {}
    if (raw !== cachedRaw) {
      cachedDays = read('recap-days',{});
      cachedRaw = raw;
      cachedProfile = null;
    }
    return cachedDays;
  }
  function eligible(pool=tracks()) {
    const found = new Map();
    for (const track of pool) {
      if (!track.local && !navigator.onLine) continue;
      const id = canonical(track.id);
      if (!found.has(id) || !track.local) found.set(id,track);
    }
    return [...found.values()];
  }
  function profile(list) {
    const days = loggedDays();
    const analyses=getAnalysis();
    const trail = history.map(canonical);
    const liked = new Set([...favorites].map(canonical));
    const key = JSON.stringify([trail,[...liked],list.map(track=>[track.id,track.artist,track.genre,track.album,track.bpm]),analyses]);
    if (cachedProfile?.key === key) return cachedProfile.value;
    const metrics = new Map(), preferences = new Map(), tempos = new Map();
    const add = (name, value) => preferences.set(name,(preferences.get(name)||0)+value);
    const addTempo = (track, weight) => {
      const tempo=track&&bpm(track,analyses);
      if(tempo&&weight>0)tempos.set(tempo,(tempos.get(tempo)||0)+weight);
    };
    const byId = new Map(list.map(track=>[canonical(track.id),track]));
    for (const [day, entries] of Object.entries(days)) for (const [id, row] of Object.entries(entries||{})) {
      const trackId = canonical(id);
      const item = metrics.get(trackId)||{plays:0,heard:0,skips:0,last:''};
      const plays=amount(row.plays), heard=amount(row.duration), skips=amount(row.skips);
      item.plays += plays;
      item.heard += heard;
      item.skips += skips;
      if ((plays||heard) && day > item.last) item.last = day;
      metrics.set(trackId,item);
      const track = byId.get(trackId);
      const age = Math.max(0,(Date.now()-dateFrom(day))/86400000)||0;
      const weight = (Math.log1p(plays) + Math.log1p(heard/60) - Math.log1p(skips)) / (1+age/45);
      const artist=known(row.artist)||known(track?.artist);
      const album=known(row.album)||known(track?.album);
      if (artist) add('artist:'+artist,weight);
      if (album) add('album:'+artist+'|'+album,weight);
      for (const genre of genres(row.genre||track?.genre)) add('genre:'+genre,weight);
      addTempo(track,weight);
    }
    for (const [index,id] of trail.entries()) {
      if(metrics.has(id))continue;
      const artist = known(byId.get(id)?.artist);
      if(artist)add('artist:'+artist,1/(1+index/8));
    }
    for (const id of liked) {
      const track=byId.get(id);
      const artist=known(track?.artist);
      if (artist) add('artist:'+artist,3);
      for (const genre of genres(track?.genre)) add('genre:'+genre,2);
      addTempo(track,2);
    }
    const value={metrics,trail,liked,preferences,tempos,analyses,seen:new Set(trail)};
    cachedProfile={key,value};
    return value;
  }
  const getMetrics = (state,track) => state.metrics.get(canonical(track.id))||{plays:0,heard:0,skips:0,last:''};
  const hasListened = (state,track) => state.seen.has(canonical(track.id))||Boolean(getMetrics(state,track).last);
  const getAnalysis = () => read('intelligence-audio',{});
  const analysisOf = (track, analyses) => {
    const record=analyses[canonical(track.id)];
    return record?.size===(track.size||null)?record:null;
  };
  const bpm = (track, analyses) => {
    return amount(Number(track.bpm)) || amount(analysisOf(track,analyses)?.bpm);
  };
  const keyOf = (track, analyses) => known(track.musicalKey||analysisOf(track,analyses)?.key).toLowerCase();
  function relevance(state,track) {
    const id=canonical(track.id), item=getMetrics(state,track);
    const artist=known(track.artist), album=known(track.album);
    const affinity = name => Math.asinh(state.preferences.get(name)||0);
    const index=state.trail.indexOf(id);
    const tempo=bpm(track,state.analyses);
    let tempoFit=0;
    if(tempo)for(const [preferred,weight] of state.tempos)tempoFit+=weight*Math.max(0,1-Math.abs(tempo-preferred)/24);
    return (state.liked.has(id)?3:0)+2*affinity('artist:'+artist)+affinity('album:'+artist+'|'+album)
      +genres(track.genre).reduce((sum,genre)=>sum+affinity('genre:'+genre),0)
      +Math.min(1,Math.log1p(tempoFit)*.25)
      +Math.log1p(item.heard/120)+Math.log1p(item.plays)*.5
      -2.3*Math.log1p(item.skips) - (index>=0 ? 5/(1+index/5) : 0);
  }
  function seeded(id, seed) {
    let hash=2166136261;
    for (const char of seed+'|'+id) hash=Math.imul(hash^char.charCodeAt(0),16777619);
    return (hash>>>0)/4294967296;
  }
  function djNext(pool,currentId) {
    const all=eligible(pool), state=profile(all), preferences=recommendationOptions();
    const analyses=preferences.acoustic?state.analyses:{};
    const track=pool.find(item=>item.id===currentId);
    const {mode,target}=read('intelligence-dj-mode',{});
    const normalized=value=>normalize(known(value));
    const selected={
      discovery:item=>!hasListened(state,item),
      favorite:item=>state.liked.has(canonical(item.id)),
      energy:item=>bpm(item,analyses)>=125,
      calm:item=>bpm(item,analyses)>0&&bpm(item,analyses)<=95,
      artist:item=>[item.artist,...(Array.isArray(item.artists)?item.artists:[]).map(artist=>artist?.name||artist)].some(name=>normalized(name)===target),
      genre:item=>genres(item.genre).some(genre=>normalized(genre)===target)
    };
    const rule=mode==='rule'?rules().find(item=>item.id===target):null;
    const filtered=mode==='rule'?(rule?byRule(rule,all,state,analyses):[]):
      Object.hasOwn(selected,mode)?all.filter(selected[mode]):all;
    const candidates=filtered.filter(item=>canonical(item.id)!==canonical(currentId));
    const fresh=candidates.filter(item=>state.trail.indexOf(canonical(item.id))<0||state.trail.indexOf(canonical(item.id))>=Math.min(8,Math.floor(candidates.length/2)));
    const reference=track?bpm(track,analyses):0, key=track?keyOf(track,analyses):'';
    function score(item) {
      const tempo=bpm(item,analyses);
      const tempoMatch=reference&&tempo ? 1.6*Math.max(0,1-Math.abs(reference-tempo)/35) : 0;
      const keyMatch=key&&key===keyOf(item,analyses)?0.8:0;
      const sharedGenre=track&&genres(track.genre).some(genre=>genres(item.genre).includes(genre));
      const acoustic=track&&preferences.acoustic?window.spicifyMusicRadio.acousticFit(analysisOf(track,analyses),analysisOf(item,analyses)):0;
      return (preferences.enabled?relevance(state,item)-artistPenalty(preferences,item):0)+tempoMatch+keyMatch+acoustic+Number(Boolean(sharedGenre));
    }
    return (fresh.length?fresh:candidates).map(item=>[item,score(item)]).sort((a,b)=>b[1]-a[1]||a[0].id.localeCompare(b[0].id))[0]?.[0];
  }
  window.spicifyIntelligence = {djNext, radio};

  const select = (options, value) => {
    const field = document.createElement('select');
    for(const [key,label] of options){const option=element('option','',label);option.value=key;field.append(option);}
    field.value=value;
    return field;
  };
  function field(label, input) {
    const node=element('label','intel-field','');
    node.append(element('span','',label),input);
    return node;
  }
  function button(label, action, className='') {
    const node=element('button',className,label);
    node.type='button';
    node.onclick=action;
    return node;
  }
  const byScore = (list,score) => list.map(track=>[track,score(track)]).sort((a,b)=>b[1]-a[1]||a[0].title.localeCompare(b[0].title)).map(([track])=>track);
  function showMix(title, list, extra={}) {
    if (!list.length) return;
    selectedMix={title,ids:list.map(track=>track.id),...extra};
    view='mix';
    $('search').value='';
    render();
    $('play-mix').focus();
  }
  const openButton = $('open-intelligence');
  function updateDj() {
    const enabled=settings.intelligentDj===true;
    setting.setAttribute('aria-pressed',String(enabled));
    setting.textContent=enabled?'DJ · '+copy('activé','on'):'DJ · '+copy('désactivé','off');
  }
  setting.onclick=()=>{
    settings.intelligentDj=settings.intelligentDj!==true;
    save('settings',settings);
    discardPreload();
    updateDj();
    notice(settings.intelligentDj?copy('Spicify DJ est activé.','Spicify DJ is on.'):copy('Spicify DJ est désactivé.','Spicify DJ is off.'));
  };
  updateDj();
  function open(which) {
    tab=which;
    slide=0;
    for (const control of page.querySelectorAll('[data-intelligence]')) control.setAttribute('aria-pressed',String(control.dataset.intelligence===tab));
    if(view==='intelligence'&&!page.hidden){refresh();return;}
    view='intelligence';
    $('search').value='';
    render();
    page.closest('.collection').scrollTop=0;
    $('intelligence-title').focus();
  }
  const explore=button(copy('Explorer','Explore'),()=>open('explore'));
  explore.dataset.intelligence='explore';
  const djTab=button('DJ',()=>open('dj'));
  djTab.dataset.intelligence='dj';
  page.querySelector('.intel-nav').append(explore,djTab);
  openButton.onclick=()=>open('mixes');
  $('close-intelligence').onclick=()=>{
    if(!$('nav-back').disabled){$('nav-back').click();return;}
    view='home';render();$('collection-title').focus();
  };
  for (const control of page.querySelectorAll('[data-intelligence]')) control.onclick=()=>open(control.dataset.intelligence);

  function reasons(track, state) {
    if (state.liked.has(canonical(track.id))) return copy('Dans tes favoris','In your favorites');
    if ((state.preferences.get('artist:'+known(track.artist))||0)>0) return copy('Tu écoutes déjà cet artiste','You already listen to this artist');
    if (genres(track.genre).some(genre=>state.preferences.get('genre:'+genre)>0)) return copy('Un genre que tu écoutes','A genre you listen to');
    return copy('Dans ta bibliothèque','In your library');
  }
  function artwork(track) {
    const art=element('span','intel-art','♫');
    art.setAttribute('aria-hidden','true');
    if(track?.artwork){
      const img=new Image();
      img.alt='';
      img.loading='lazy';
      img.onerror=()=>img.remove();
      img.src=track.artwork;
      art.append(img);
    }
    return art;
  }
  function radioBatch(station,played=[]){
    const library=eligible(), state=profile(library);
    const options=recommendationOptions();
    const analyses=options.acoustic?state.analyses:{};
    const results=window.spicifyMusicRadio.plan(library,station.seeds,{genre:station.genre,mood:station.mood,played,limit:16,offline:!navigator.onLine,
      recent:new Set(options.enabled?state.trail.slice(0,12):[]),
      analysis:options.acoustic?track=>analysisOf(track,analyses):undefined,
      tempo:track=>bpm(track,analyses),personal:options.enabled?track=>relevance(state,track)-artistPenalty(options,track):undefined});
    const labels={album:copy('Album','Album'),artist:copy('Artiste','Artist'),genre:copy('Genre','Genre'),tempo:copy('Tempo proche','Similar tempo'),
      calm:copy('Tempo lent','Slower tempo'),energy:copy('Tempo rapide','Faster tempo'),
      acoustic:copy('Sonie et spectre proches','Similar loudness and spectrum')};
    const reasons=Object.fromEntries(results.map(({track,details})=>[track.id,details.map(key=>labels[key]).join(' · ')]));
    return {tracks:results.map(item=>item.track),reasons};
  }
  function radio(title,seeds,genre,mood){
    const station={seeds,genre,mood,exhausted:false};
    const batch=radioBatch(station);
    if(!batch.tracks.length){
      notice(copy('Aucun titre lié d’après les données du catalogue.','No related tracks found in the catalogue data.'));
      return;
    }
    showMix(copy('Radio','Radio')+' · '+title,batch.tracks,{radio:batch.reasons,station});
  }
  window.addEventListener('spicify:lyrics-track',({detail:track})=>{
    const station=selectedMix?.station;
    if(!track||!station||station.exhausted)return;
    const index=selectedMix.ids.indexOf(track.id);
    if(index<0||selectedMix.ids.length-index>4)return;
    const batch=radioBatch(station,selectedMix.ids.map(canonical));
    if(!batch.tracks.length){station.exhausted=true;return;}
    selectedMix.ids.push(...batch.tracks.map(item=>item.id));
    Object.assign(selectedMix.radio,batch.reasons);
    render();
  });
  function renderExplore(){
    const library=eligible();
    const {byGenre,byDecade}=window.spicifyMusicRadio.facets(library);
    content.append(element('h3','',copy('Explorer ta bibliothèque','Explore your library')));
    const options=recommendationOptions();
    const controls=element('div','intel-toolbar','');
    const personalize=element('input','','');personalize.type='checkbox';personalize.checked=options.enabled;
    personalize.onchange=()=>{
      const current=recommendationOptions();
      current.enabled=personalize.checked;save(recommendationKey,current);recommendations();refresh();
    };
    const discovery=select([['0',copy('Familiarité','Familiar')],['1',copy('Équilibre','Balanced')],['2',copy('Découverte','Discovery')]],String(options.discovery));
    discovery.disabled=!options.enabled;
    discovery.onchange=()=>{
      save(recommendationKey,{...recommendationOptions(),discovery:Number(discovery.value)});recommendations();
    };
    const acoustic=element('input','','');acoustic.type='checkbox';acoustic.checked=options.acoustic;
    acoustic.onchange=()=>{
      save(recommendationKey,{...recommendationOptions(),acoustic:acoustic.checked});
      nextDecision=null;
      discardPreload();
    };
    controls.append(field(copy('Personnaliser les suggestions','Personalize suggestions'),personalize),
      field(copy('Préférence de découverte','Discovery preference'),discovery),
      field(copy('Utiliser les mesures audio dans le DJ et les radios','Use audio measurements in DJ and radio'),acoustic),
      button(copy('Réinitialiser les suggestions','Reset suggestions'),()=>{
        save(recommendationKey,{enabled:true,discovery:1,hidden:[]});recommendations();refresh();
      }));
    content.append(controls);
    const section=(title,entries,action)=>{
      if(!entries.length)return;
      const row=element('div','intel-recommendations','');
      for(const [name,list,key] of entries.slice(0,24)){
        const tile=button('',()=>action(name,list,key),'intel-suggestion');
        const details=element('span','intel-copy','');
        details.append(element('strong','',name),element('small','',number.format(list.length)+copy(' titre(s)',' track(s)')));
        tile.append(artwork(list.find(track=>track.artwork)||list[0]),details);
        row.append(tile);
      }
      content.append(element('h3','',title),row);
    };
    const ordering=(a,b)=>b[1].length-a[1].length||String(a[0]).localeCompare(String(b[0]),uiLanguage);
    section(copy('Genres renseignés','Known genres'),[...byGenre].sort(ordering).map(([genre,list])=>[
      genre[0].toLocaleUpperCase(uiLanguage)+genre.slice(1),list,genre
    ]),(name,list,key)=>radio(name,[],key));
    section(copy('Décennies','Decades'),[...byDecade].sort((a,b)=>b[0]-a[0]).map(([decade,list])=>[
      copy('Années ','')+decade+copy('','s'),list
    ]),(name,list)=>showMix(name,list));
    const unfamiliar=profile(library);
    section(copy('Ambiances par tempo','Moods by tempo'),[
      [copy('Calme','Calm'),library.filter(track=>bpm(track,unfamiliar.analyses)>0&&bpm(track,unfamiliar.analyses)<=95),'calm'],
      [copy('Énergie','Energy'),library.filter(track=>bpm(track,unfamiliar.analyses)>=125),'energy']
    ].filter(([,songs])=>songs.length),(name,list,key)=>radio(name,[],undefined,key));
    const rare=window.spicifyNavigation.groups('artists',library).map(group=>[group.name,group.tracks,group])
      .filter(([,songs])=>songs.every(song=>!hasListened(unfamiliar,song))).sort(ordering);
    section(copy('Artistes sans écoute enregistrée','Artists with no recorded plays'),rare,
      (name,list,group)=>window.spicifyNavigation.open('artists',group));
    const forgotten=window.spicifyNavigation.groups('albums',library)
      .filter(group=>group.tracks.some(song=>hasListened(unfamiliar,song))&&group.tracks.every(song=>{
        const last=getMetrics(unfamiliar,song).last;
        return !hasListened(unfamiliar,song)||(last&&last<=localDay(moveDay(new Date(),-30)));
      })).map(group=>[group.name,group.tracks,group]);
    section(copy('Albums oubliés','Forgotten albums'),forgotten,(name,list,group)=>window.spicifyNavigation.open('albums',group));
    const newTracks=byScore(library.filter(track=>Number.isFinite(Date.parse(track.addedAt))),track=>Date.parse(track.addedAt)).slice(0,25);
    if(newTracks.length)content.append(mixCard(copy('Nouveautés de ma bibliothèque','Recently added'),newTracks));
    renderArtistGraph(library);
    if(!byGenre.size&&!byDecade.size&&!rare.length)
      content.append(element('p','intel-muted',copy('Aucun groupe à explorer pour le moment.','No groups to explore yet.')));
  }
  function renderDj(){
    const saved=read('intelligence-dj-mode',{});
    const modes=[['balanced',copy('Équilibre','Balanced')],['discovery',copy('Découverte','Discovery')],
      ['favorite',copy('Favoris','Favorites')],['energy',copy('Énergie · tempo rapide','Energy · faster tempos')],
      ['calm',copy('Ambiance calme · tempo lent','Calm · slower tempos')],['artist',copy('Artiste','Artist')],
      ['genre','Genre'],['rule',copy('Règle personnalisée','Custom rule')]];
    const mode=select(modes,modes.some(([id])=>id===saved.mode)?saved.mode:'balanced');
    const target=select([],'');
    const targetField=field(copy('Sélection','Selection'),target);
    const list=eligible();
    const names=values=>[...new Set(values.filter(Boolean))].sort((a,b)=>a.localeCompare(b,uiLanguage)).map(name=>[normalize(name),name]);
    const targets={artist:()=>names(window.spicifyNavigation.groups('artists',list).map(group=>group.name)),
      genre:()=>names(list.flatMap(track=>genres(track.genre))),rule:()=>rules().map(rule=>[rule.id,rule.name])};
    function updateTarget(value){
      target.replaceChildren(new Option(copy('Choisir…','Choose…'),''));
      targetField.hidden=!Object.hasOwn(targets,mode.value);
      if(!targetField.hidden)for(const [id,title] of targets[mode.value]())target.add(new Option(title,id));
      target.value=Array.from(target.options).some(option=>option.value===value)?value:'';
    }
    const apply=()=>{
      save('intelligence-dj-mode',{mode:mode.value,target:target.value});
      nextDecision=null;
      discardPreload();
    };
    mode.onchange=()=>{updateTarget('');apply();};
    target.onchange=apply;
    updateTarget(saved.target||'');
    content.append(field(copy('Mode DJ','DJ mode'),mode),targetField,
      element('p','intel-muted',copy('Le DJ choisit le prochain titre lors de la lecture automatique. Si le mode ne trouve aucun morceau, la lecture reprend l’ordre habituel.',
        'The DJ picks the next track during automatic playback. If the selected mode has no matches, playback follows its usual order.')));
  }
  function renderArtistGraph(library){
    const artists=window.spicifyNavigation.groups('artists',library).filter(artist=>known(artist.name))
      .sort((a,b)=>a.name.localeCompare(b.name,uiLanguage));
    if(artists.length<2)return;
    const graph=element('details','intel-artist-graph','');
    const control=select(artists.map(group=>[group.id,group.name]),artists.some(group=>group.id===graphArtist)?graphArtist:artists[0].id);
    const map=element('div','intel-graph-map','');
    function update(){
      const anchor=artists.find(group=>group.id===control.value);
      if(!anchor)return;
      graphArtist=anchor.id;
      const landmark=button(anchor.name,()=>window.spicifyNavigation.open('artists',anchor),'intel-graph-anchor');
      const edges=element('ul','intel-graph-edges','');
      for(const {group,joint,shared} of window.spicifyMusicRadio.relatedArtists(artists,anchor)){
        const row=element('li','','');
        const label=button(group.name,()=>{control.value=group.id;update();control.focus();});
        const details=[
          joint?number.format(joint)+copy(' titre(s) crédité(s) aux deux',' shared track credit(s)'):'',
          shared.length?copy('Genres communs · ','Shared genres · ')+shared.join(', '):''
        ].filter(Boolean);
        row.append(label,element('small','intel-muted',details.join(' · ')));
        edges.append(row);
      }
      map.replaceChildren(landmark,edges.childElementCount?edges:element('p','intel-muted',
        copy('Aucun genre ou crédit commun renseigné.','No known shared genres or credits.')));
    }
    control.onchange=update;
    graph.addEventListener('toggle',()=>{if(graph.open&&!map.childElementCount)update();});
    graph.append(element('summary','',copy('Connexions entre artistes','Artist connections')),field(copy('Artiste de départ','Starting artist'),control),map);
    content.append(graph);
  }
  function recommendations() {
    const home=$('intelligence-home');
    if(view!=='home'||$('search').value.trim()) return;
    const list=eligible();
    const options=recommendationOptions();
    home.hidden=!list.length||!options.enabled;
    if (home.hidden) return;
    const state=profile(list);
    const hidden=new Set(options.hidden);
    const suggestions=byScore(list.filter(track=>canonical(track.id)!==canonical(current)&&!hidden.has(canonical(track.id))),track=>relevance(state,track)-artistPenalty(options,track)
      + (hasListened(state,track)?0:options.discovery*3) + seeded(track.id,localDay(new Date())));
    const row=home.querySelector('.intel-recommendations');
    row.replaceChildren(...suggestions.slice(0,4).map(track=>{
      const item=button('',()=>playTrack(track),'intel-suggestion');
      const text=element('span','intel-copy','');
      text.append(element('strong','',track.title),element('small','',track.artist||''),element('small','intel-reason',reasons(track,state)));
      item.append(artwork(track),text);
      const wrapper=element('div','intel-recommendation-item','');
      const hide=button(copy('Masquer','Hide'),()=>{
        const fresh=recommendationOptions();
        fresh.hidden=[canonical(track.id),...fresh.hidden.filter(id=>id!==canonical(track.id))].slice(0,200);
        save(recommendationKey,fresh);recommendations();
        row.querySelector('button')?.focus();
      });
      hide.setAttribute('aria-label',copy('Masquer la suggestion ','Hide suggestion ')+track.title);
      wrapper.append(item,hide);
      const explanation=element('details','intel-recommendation-explanation','');
      explanation.append(element('summary','',copy('Pourquoi ce titre ?','Why this track?')),
        element('p','intel-muted',reasons(track,state)+'. '+(hasListened(state,track)?
          copy('Écoute enregistrée sur ce profil.','This profile has played it before.'):
          copy('Aucune écoute enregistrée sur ce profil.','This profile has no recorded plays.'))));
      wrapper.append(explanation);
      const artist=loweredArtist(track);
      if(artist&&!options.reduced.includes(artist)){
        wrapper.append(button(copy('Moins de cet artiste','Less from this artist'),()=>{
          const fresh=recommendationOptions();
          save(recommendationKey,{...fresh,reduced:[artist,...fresh.reduced.filter(name=>name!==artist)].slice(0,100)});
          recommendations();row.querySelector('button')?.focus();
        }));
      }
      return wrapper;
    }));
  }
  $('intelligence-home-more').onclick=()=>open('mixes');
  window.addEventListener('spicify:premium-render',({detail})=>{
    const active=view==='intelligence'&&!detail.searching;
    if(active===page.hidden){
      page.hidden=!active;
      page.closest('.collection').classList.toggle('intelligence-visible',active);
      page.closest('.collection').setAttribute('aria-labelledby',active?'intelligence-title':'collection-title');
      if(active)refresh();
    }
    recommendations();
  });
  window.addEventListener('spicify:play-start',()=>{
    queueMicrotask(()=>{
      if(view==='home')recommendations();
      if(!page.hidden&&tab==='analysis')refresh();
    });
  });
  window.addEventListener('spicify:clear-history',()=>queueMicrotask(()=>{
    recommendations();
    if(!page.hidden)refresh();
  }));
  recommendations();

  function mixCard(title, list, detail) {
    const node=button('',()=>showMix(title,list),'intel-mix');
    const body=element('span','intel-copy','');
    body.append(element('strong','',title),element('small','',detail||(list.length
      ? number.format(list.length)+copy(' titre(s)',' track(s)') : copy('Aucun titre correspondant','No matching tracks'))));
    node.append(artwork(list.find(track=>track.artwork)),body);
    node.disabled=!list.length;
    return node;
  }
  const rules = () => read('intelligence-rules',[]);
  function byRule(rule,list,state,analyses) {
    const matches=window.spicifySmartRules.filter(list,rule.conditions,smartSearchContext).filter(track=>{
      if (rule.artist && !normalize(known(track.artist)).includes(normalize(rule.artist))) return false;
      if (rule.genre && !genres(track.genre).some(genre=>normalize(genre).includes(normalize(rule.genre)))) return false;
      const tempo=bpm(track,analyses);
      if ((rule.min||rule.max)&&(!tempo||rule.min&&tempo<rule.min||rule.max&&tempo>rule.max)) return false;
      switch(rule.listen){
        case 'liked': return state.liked.has(canonical(track.id));
        case 'new': return !hasListened(state,track);
        case 'played': return hasListened(state,track);
        default: return true;
      }
    });
    const score=rule.sort==='heard'?track=>getMetrics(state,track).heard
      :rule.sort==='recent'?track=>Date.parse(track.addedAt)||0 : track=>relevance(state,track);
    return byScore(matches,score).slice(0,rule.limit||25);
  }
  function renderMixes() {
    const list=eligible(), state=profile(list), analyses=getAnalysis();
    const today=localDay(new Date()), week=localDay(bounds('week',new Date()).start);
    const rank = (items,score=track=>relevance(state,track)) => byScore(items,score).slice(0,25);
    const old = days => list.filter(track=>{
      const {last}=getMetrics(state,track);
      return last&&last<=localDay(moveDay(new Date(),-days));
    });
    const definitions=[
      [copy('Mes titres les plus écoutés','My most played'),rank(list.filter(track=>hasListened(state,track)),track=>{
        const row=getMetrics(state,track);
        return Math.max(row.plays,deviceCounts[track.id]||0,listeningCounts.get(track.id)||0)+Math.min(.9,row.heard/400);
      })],
      [copy('Découvertes personnelles','Personal discoveries'),rank(list.filter(track=>!hasListened(state,track)))],
      [copy('À redécouvrir','Rediscover'),rank(old(7))],
      [copy('Mix quotidien','Daily mix'),rank(list,track=>relevance(state,track)+8*seeded(track.id,today))],
      [copy('Mix hebdomadaire','Weekly mix'),rank(list,track=>relevance(state,track)+9*seeded(track.id,week))],
      [copy('Titres oubliés','Forgotten tracks'),rank(old(30),track=>-Date.parse(getMetrics(state,track).last))],
      [copy('Nouveautés de ma bibliothèque','Recently added'),rank(list.filter(track=>Number.isFinite(Date.parse(track.addedAt))),track=>Date.parse(track.addedAt))],
      [copy('Favoris oubliés','Forgotten favorites'),rank(old(30).filter(track=>state.liked.has(canonical(track.id)))),
        copy('Favoris sans écoute depuis 30 jours','Favorites with no plays in 30 days')],
      [copy('Mix rétro','Throwback mix'),rank(list.filter(track=>Number(track.year)>0&&Number(track.year)<=new Date().getFullYear()-10)),
        copy('Sortis il y a au moins dix ans','Released at least ten years ago')],
      [copy('Mix calme','Chill mix'),rank(list.filter(track=>bpm(track,analyses)>0&&bpm(track,analyses)<=95)),
        copy('Tempo jusqu’à 95 BPM','Tempos up to 95 BPM')],
      [copy('Mix énergie','Energy mix'),rank(list.filter(track=>bpm(track,analyses)>=125)),
        copy('Tempo à partir de 125 BPM','Tempos from 125 BPM')]
    ];
    const grid=element('div','intel-grid','');
    grid.append(...definitions.map(([title,items,reason])=>mixCard(title,items,items.length&&reason?
      reason+' · '+number.format(items.length)+copy(' titre(s)',' track(s)'):undefined)));
    const filters=element('div','intel-filters','');
    const output=element('div','intel-grid intel-filter-output','');
    function addFilter(title, id, options, match) {
      const control=select([['',copy('Choisir…','Choose…')],...options],focusFilter?.[id]||'');
      const panel=element('div','intel-filter','');
      panel.append(field(title,control));
      const update=()=>{
        focusFilter={...focusFilter,[id]:control.value};
        const selection=control.options[control.selectedIndex]?.textContent;
        panel.querySelector('.intel-mix')?.remove();
        if(control.value)panel.append(mixCard(title+' · '+selection,rank(list.filter(track=>match(track,control.value)))));
      };
      control.onchange=update;
      update();
      output.append(panel);
    }
    const options = items => [...new Set(items.filter(Boolean))].sort((a,b)=>a.localeCompare(b)).map(name=>[name,name]);
    addFilter(copy('Mix par artiste','Artist mix'),'artist',options(list.map(track=>known(track.artist))),(track,value)=>known(track.artist)===value);
    addFilter(copy('Mix par genre','Genre mix'),'genre',options(list.flatMap(track=>genres(track.genre))),(track,value)=>genres(track.genre).includes(value));
    addFilter(copy('Mix selon le tempo','Tempo mix'),'tempo',[['70','< 70 BPM'],['100','70–99 BPM'],['130','100–129 BPM'],['200','≥ 130 BPM']],(track,value)=>{
      const tempo=bpm(track,analyses);
      return tempo && (value==='70'?tempo<70:value==='100'?tempo>=70&&tempo<100:value==='130'?tempo>=100&&tempo<130:tempo>=130);
    });
    filters.append(element('h3','',copy('Choisir la sélection','Filter the mix')),output);
    const custom=element('section','intel-rules','');
    const heading=element('div','intel-heading','');
    heading.append(element('h3','',copy('Mes règles','My rules')),button(copy('Nouvelle règle','New rule'),()=>{editing={};refresh();}));
    custom.append(heading);
    const cards=element('div','intel-grid','');
    for (const rule of rules()) {
      const card=element('div','intel-rule','');
      card.append(mixCard(rule.name,byRule(rule,list,state,analyses)),button(copy('Modifier','Edit'),()=>{editing=rule;refresh();},'intel-edit'));
      const condition=window.spicifySmartRules.parse(rule.conditions);
      if(condition)for(const [key,label] of [['include','ET'],['either','OU'],['exclude','NON']]){
        if(condition[key])card.append(element('p','intel-muted',copy(label,{ET:'AND',OU:'OR',NON:'NOT'}[label])+' · '+condition[key].split('\n').join(' / ')));
      }
      cards.append(card);
    }
    custom.append(cards);
    if(editing)custom.append(ruleForm(editing));
    content.append(grid,filters,custom);
  }
  function ruleForm(rule) {
    const form=element('form','intel-form','');
    function input(label,key,maxLength,type='text',min=0,max=300) {
      const control=element('input','','');
      control.name=key;
      control.type=type;
      control.maxLength=maxLength;
      if(type==='number'){control.min=min;control.max=max;}
      control.value=rule[key]??(key==='limit'?25:'');
      form.append(field(label,control));
      return control;
    }
    input(copy('Nom','Name'),'name',60).required=true;
    input(copy('Artiste contient','Artist contains'),'artist',80);
    input(copy('Genre contient','Genre contains'),'genre',80);
    input('BPM min.','min',3,'number',20);
    input('BPM max.','max',3,'number',20);
    input(copy('Nombre de titres','Track limit'),'limit',2,'number',1,99).required=true;
    const listen=select([['all',copy('Tous','All')],['liked',copy('Favoris','Favorites')],['new',copy('Jamais écoutés','Never played')],['played',copy('Déjà écoutés','Played before')]],rule.listen||'all');
    const sort=select([['score',copy('Pertinence','Relevance')],['heard',copy('Temps d’écoute','Listening time')],['recent',copy('Ajouts récents','Recently added')]],rule.sort||'score');
    listen.name='listen';sort.name='sort';
    form.append(field(copy('Écoute','History'),listen),field(copy('Tri','Sort'),sort));
    const advanced=element('details','intel-rule-conditions','');
    advanced.append(element('summary','',copy('Conditions ET, OU et NON','AND, OR and NOT conditions')),
      element('p','intel-muted',copy('Une recherche par ligne. Exemples : ajout:<=30, ecoutes:>10, genre:rap.','One search per line. Examples: added:<=30, plays:>10, genre:rap.')));
    const values=window.spicifySmartRules.parse(rule.conditions)||{};
    const fields={};
    for(const [key,fr,en] of [['include','ET · toutes ces lignes','AND · all of these'],['either','OU · au moins une ligne','OR · at least one of these'],['exclude','NON · exclure ces lignes','NOT · exclude any of these']]){
      const control=element('textarea','','');
      control.name=key;control.rows=2;control.maxLength=240;control.value=values[key]||'';
      advanced.append(field(copy(fr,en),control));fields[key]=control;
    }
    advanced.open=Object.values(values).some(Boolean);
    form.append(advanced);
    const actions=element('div','intel-actions','');
    const submit=element('button','intel-primary',copy('Enregistrer','Save'));
    submit.type='submit';
    actions.append(submit,button(copy('Annuler','Cancel'),()=>{editing=null;refresh();}));
    if(rule.id)actions.append(button(copy('Supprimer la règle','Delete rule'),()=>{
      if(!confirm(copy('Supprimer cette règle ?','Delete this rule?')))return;
      save('intelligence-rules',rules().filter(item=>item.id!==rule.id));editing=null;refresh();
    }));
    form.append(actions);
    const maxField=form.elements.namedItem('max');
    form.oninput=()=>maxField.setCustomValidity('');
    form.onsubmit=event=>{
      event.preventDefault();
      const values=Object.fromEntries(new FormData(form));
      if(!values.name.trim())return;
      const min=Number(values.min)||0,max=Number(values.max)||0;
      if(min&&max&&min>max){
        maxField.setCustomValidity(copy('Le maximum doit être supérieur ou égal au minimum.','Maximum must be at least the minimum.'));
        maxField.reportValidity();
        return;
      }
      if(!rule.id&&rules().length>=100){notice(copy('Maximum de 100 règles atteint.','Maximum of 100 rules reached.'));return;}
      const conditions=window.spicifySmartRules.parse(Object.fromEntries(Object.keys(fields).map(key=>[key,values[key]])));
      if(!conditions){notice(copy('Vérifie les conditions avancées. Six lignes maximum par champ.','Check the advanced conditions. Use up to six lines per field.'));return;}
      const updated={id:rule.id||String(Date.now()),name:values.name.trim(),artist:values.artist.trim(),genre:values.genre.trim(),
        min,max,limit:Number(values.limit),listen:values.listen,sort:values.sort,conditions};
      save('intelligence-rules',[...rules().filter(item=>item.id!==updated.id),updated]);
      editing=null;
      refresh();
    };
    return form;
  }

  let customFrom=localDay(moveDay(new Date(),-29)),customThrough=localDay(new Date());
  const insightChoices=[...periods,['last7',copy('7 derniers jours','Last 7 days')],['last30',copy('30 derniers jours','Last 30 days')],
    ['last90',copy('90 derniers jours','Last 90 days')],['custom',copy('Dates personnalisées','Custom dates')]];
  function bounds(period, day) {
    if(period==='custom')return {start:dateFrom(customFrom),end:moveDay(dateFrom(customThrough),1)};
    const span={'last7':7,'last30':30,'last90':90}[period];
    if(span)return {start:moveDay(day,1-span),end:moveDay(day,1)};
    let start=moveDay(day,0), end;
    if(period==='week'){
      start=moveDay(start,-(start.getDay()+6)%7);end=moveDay(start,7);
    }else if(period==='month'){
      start.setDate(1);end=new Date(start.getFullYear(),start.getMonth()+1,1);
    }else if(period==='year'){
      start.setMonth(0,1);end=new Date(start.getFullYear()+1,0,1);
    }else end=moveDay(start,1);
    return {start,end};
  }
  function report({start,end}) {
    const first=localDay(start), last=localDay(end);
    const catalogueById=new Map(tracks().map(track=>[canonical(track.id),track]));
    const hoursByDay=read('insight-hours',{});
    const result={total:0,days:new Map(),hours:Array(24).fill(0),titles:new Map(),artists:new Map(),genres:new Map(),albums:new Map(),
      firstTracks:new Map(),previousTracks:new Map(),firstArtists:new Map(),firstInPeriod:new Map()};
    function rank(map,id,label,seconds,plays) {
      if(!label)return;
      const item=map.get(id)||{label,seconds:0,plays:0};
      item.seconds+=seconds;item.plays+=plays;map.set(id,item);
    }
    for (const [day,entries] of Object.entries(loggedDays())) {
      if(day>=last)continue;
      for (const [id,row] of Object.entries(entries||{})){
        const seconds=amount(row.duration), plays=amount(row.plays);
        if(!seconds&&!plays)continue;
        const key=canonical(id), track=catalogueById.get(key);
        const artist=known(row.artist)||known(track?.artist);
        if(!result.firstTracks.has(key)||day<result.firstTracks.get(key))result.firstTracks.set(key,day);
        if(artist&&(!result.firstArtists.has(artist)||day<result.firstArtists.get(artist)))result.firstArtists.set(artist,day);
        if(day<first){
          if(!result.previousTracks.has(key)||day>result.previousTracks.get(key))result.previousTracks.set(key,day);
          continue;
        }
        if(!result.firstInPeriod.has(key)||day<result.firstInPeriod.get(key))result.firstInPeriod.set(key,day);
        const title=known(row.title)||known(track?.title)||copy('Titre inconnu','Unknown track');
        const album=known(row.album)||known(track?.album);
        result.total+=seconds;
        result.days.set(day,(result.days.get(day)||0)+seconds);
        rank(result.titles,key,[title,artist].filter(Boolean).join(' · '),seconds,plays);
        rank(result.artists,artist,artist,seconds,plays);
        rank(result.albums,artist+'|'+album,album&&[album,artist].filter(Boolean).join(' · '),seconds,plays);
        for(const genre of genres(row.genre||track?.genre))rank(result.genres,genre,genre,seconds,plays);
      }
    }
    for (const [day,values] of Object.entries(hoursByDay)){
      if(day<first||day>=last||!result.days.has(day)||!Array.isArray(values))continue;
      for(let hour=0;hour<24;hour++)result.hours[hour]+=amount(values[hour]);
    }
    return result;
  }
  const top = items => [...items.values()].sort((a,b)=>b.seconds-a.seconds||b.plays-a.plays||a.label.localeCompare(b.label));
  function duration(seconds) {
    if(seconds>0&&seconds<1)return '< 1 s';
    const minutes=Math.floor(seconds/60);
    if(minutes<1)return Math.floor(seconds)+' s';
    return minutes<60?minutes+' min':Math.floor(minutes/60)+' h '+Math.floor(minutes%60)+' min';
  }
  function dateControl(period, start) {
    const input=element('input','','');
    input.type=period==='month'?'month': period==='year'?'number':'date';
    if(period==='year'){
      input.min=2000;input.max=new Date().getFullYear();input.value=start.getFullYear();
    }else{
      input.max=period==='month'?localDay(new Date()).slice(0,7):localDay(new Date());
      input.value=period==='month'?date.slice(0,7):date;
    }
    input.onchange=()=>{
      if(!input.value||!input.checkValidity())return;
      date=period==='year'?input.value+'-01-01':period==='month'?input.value+'-01':input.value;
      slide=0;
      refresh();
    };
    return input;
  }
  function toolbar(isWrapped, period, start) {
    const panel=element('div','intel-toolbar','');
    const choices=select(isWrapped?periods.slice(2):insightChoices,period);
    choices.onchange=()=>{
      if(isWrapped)wrappedPeriod=choices.value;
      else insightPeriod=choices.value;
      slide=0;refresh();
    };
    panel.append(field(copy('Période','Period'),choices));
    if(period==='custom'){
      const from=element('input','',''),through=element('input','','');
      from.type=through.type='date';from.value=customFrom;through.value=customThrough;
      through.max=localDay(new Date());from.max=customThrough;through.min=customFrom;
      const apply=()=>{
        if(from.value&&through.value&&from.value<=through.value&&through.value<=localDay(new Date())){
          const end=dateFrom(through.value);
          // Keep the activity grid bounded for multi-year libraries.
          customFrom=from.value<localDay(moveDay(end,-365))?localDay(moveDay(end,-365)):from.value;
          customThrough=through.value;refresh();
        }
      };
      from.onchange=through.onchange=apply;
      panel.append(field(copy('Du','From'),from),field(copy('Au','Through'),through));
    }else if(!period.startsWith('last'))panel.append(field(copy('Date','Date'),dateControl(period,start)));
    return panel;
  }
  function labelRange(range) {
    return formatDate.formatRange(range.start,moveDay(range.end,-1));
  }
  function metric(label,value) {
    const card=element('div','intel-metric','');
    card.append(element('strong','',value),element('span','',label));
    return card;
  }
  function displayRanking(label,items,limit=5) {
    const card=element('section','intel-rank','');
    card.append(element('h3','',label));
    const list=element('ol','','');
    for(const entry of top(items).slice(0,limit)){
      const item=element('li','','');
      item.append(element('span','',entry.label),element('small','',duration(entry.seconds)+' · '+number.format(entry.plays)+copy(' lancement(s)',' start(s)')));
      list.append(item);
    }
    card.append(list.childElementCount?list:element('p','intel-muted',copy('Aucune donnée pour cette période.','No data for this period.')));
    return card;
  }
  function calendar(range,data) {
    const section=element('section','intel-chart','');
    section.append(element('h3','',copy('Calendrier d’activité','Activity calendar')));
    const calendar=element('div','intel-calendar','');
    const pastEnd=localDay(new Date());
    const max=Math.max(1,...data.days.values());
    for(let day=range.start;day<range.end;day=moveDay(day,1)){
      const key=localDay(day);
      const seconds=data.days.get(key)||0;
      const cell=element('span','intel-day','');
      cell.dataset.level=key>pastEnd?'future':seconds>0?String(Math.max(1,Math.ceil(seconds/max*4))):'0';
      cell.title=formatDate.format(day)+' · '+(key>pastEnd?copy('À venir','Upcoming'):duration(seconds));
      cell.setAttribute('role','img');
      cell.setAttribute('aria-label',cell.title);
      calendar.append(cell);
    }
    section.append(calendar,element('p','intel-muted',copy('Chaque case représente un jour. Une teinte plus vive indique plus d’écoute.','Each square is a day. Brighter squares show more listening.')));
    return section;
  }
  function hourChart(data) {
    const section=element('section','intel-chart','');
    section.append(element('h3','',copy('Heures d’écoute','Listening hours')));
    const max=Math.max(...data.hours);
    if(!max){
      section.append(element('p','intel-muted',copy('Les heures apparaîtront après des écoutes enregistrées depuis la V5.90.','Hours appear after listening time is recorded in V5.90 or later.')));
      return section;
    }
    const chart=element('div','intel-hours','');
    data.hours.forEach((seconds,hour)=>{
      const column=element('div','intel-hour','');
      const bar=element('span','','');
      bar.style.setProperty('--level',seconds/max*100+'%');
      bar.setAttribute('role','img');
      column.title=hourLabel(hour)+' · '+duration(seconds);
      bar.setAttribute('aria-label',column.title);
      column.append(bar,element('small','',hour%4===0?String(hour):''));
      chart.append(column);
    });
    section.append(chart);
    return section;
  }
  function trend(currentPeriod, data) {
    const endingKey=localDay(currentPeriod.end);
    let span=0;
    for(let day=currentPeriod.start;localDay(day)<endingKey;day=moveDay(day,1))span++;
    const previousRange={end:currentPeriod.start,start:moveDay(currentPeriod.start,-span)};
    const previous=report(previousRange);
    const section=element('section','intel-chart','');
    section.append(element('h3','',copy('Évolution des écoutes','Listening trends')));
    const max=Math.max(1,previous.total,data.total);
    for(const [label,seconds] of [[labelRange(previousRange),previous.total],[labelRange(currentPeriod),data.total]]){
      const row=element('div','intel-trend','');
      const track=element('span','intel-trend-track','');
      const bar=element('span','','');
      bar.style.width=seconds/max*100+'%';
      track.append(bar);
      row.append(element('span','',label),track,element('strong','',duration(seconds)));
      section.append(row);
    }
    return section;
  }
  function renderInsights() {
    const range=bounds(insightPeriod,insightPeriod.startsWith('last')?new Date():dateFrom(date)), data=report(range);
    const summary=element('div','intel-summary','');
    const first=localDay(range.start), last=localDay(range.end);
    const within=day=>day>=first&&day<last;
    const discoveries=[...data.firstTracks.values()].filter(within).length;
    const emerging=new Map([...data.artists].filter(([artist])=>within(data.firstArtists.get(artist))));
    const rediscovered=new Map([...data.titles].filter(([id])=>data.previousTracks.has(id)&&
      data.previousTracks.get(id)<=localDay(moveDay(dateFrom(data.firstInPeriod.get(id)),-30))));
    const newFavorites=Object.values(favoriteDates).filter(value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&
      within(localDay(new Date(value)))).length;
    summary.append(metric(copy('Temps d’écoute','Listening time'),duration(data.total)),
      metric(copy('Titres distincts','Unique tracks'),number.format(data.titles.size)),
      metric(copy('Artistes distincts','Unique artists'),number.format(data.artists.size)),
      metric(copy('Albums distincts','Unique albums'),number.format(data.albums.size)),
      metric(copy('Jours avec du temps écouté','Days with listening time'),number.format([...data.days.values()].filter(Boolean).length)),
      metric(copy('Titres écoutés pour la première fois enregistrée','Tracks with a first recorded play'),number.format(discoveries)),
      metric(copy('Favoris actuels ajoutés sur la période','Current favorites added in this period'),number.format(newFavorites)));
    const rankings=element('div','intel-rankings','');
    rankings.append(displayRanking(copy('Titres','Tracks'),data.titles),displayRanking(copy('Artistes','Artists'),data.artists),
      displayRanking('Albums',data.albums),displayRanking(copy('Genres','Genres'),data.genres),
      displayRanking(copy('Nouveaux artistes dans ton historique','New artists in your history'),emerging),
      displayRanking(copy('Titres réécoutés après 30 jours ou plus','Tracks revisited after at least 30 days'),rediscovered));
    const exportData=button(copy('Exporter cette période','Export this period'),()=>{
      const sections=Object.fromEntries(['titles','artists','albums','genres'].map(key=>[key,[...data[key].values()]]));
      window.spicifyBackup.saveJson('spicify-ecoutes-'+first+'.json',{
        format:'spicify-listening-report',version:1,from:first,through:localDay(moveDay(range.end,-1)),
        listeningSeconds:data.total,currentFavoritesAdded:newFavorites,recordedDiscoveries:discoveries,
        secondsByDay:Object.fromEntries(data.days),secondsByHour:data.hours,...sections
      });
    });
    exportData.disabled=!data.titles.size;
    const options=toolbar(false,insightPeriod,range.start);options.append(exportData);
    content.append(options,element('p','intel-muted',labelRange(range)),
      summary,rankings,calendar(range,data),hourChart(data),trend(range,data));
  }
  function renderWrapped() {
    const range=bounds(wrappedPeriod,dateFrom(date)), data=report(range);
    content.append(toolbar(true,wrappedPeriod,range.start));
    const card=element('section','intel-wrapped','');
    card.dataset.slide=String(slide);
    card.append(element('p','intel-wrapped-date',labelRange(range)));
    if(!data.titles.size){
      card.append(element('h3','',copy('Aucune écoute sur cette période','No plays in this period')),
        element('p','',copy('Choisis un autre mois ou une autre année pour retrouver tes écoutes.','Choose another month or year to see your listening.')));
      content.append(card);
      return;
    }
    const favorite = (map, empty) => top(map)[0]?.label || empty;
    const bestDay=[...data.days].sort((a,b)=>b[1]-a[1])[0];
    const bestHour=Math.max(...data.hours);
    const slides=[
      [copy('Ton temps d’écoute','Your listening time'),duration(data.total),number.format(data.titles.size)+copy(' titres distincts',' unique tracks')],
      [copy('Ton artiste de la période','Your top artist'),favorite(data.artists,copy('Artiste inconnu','Unknown artist')),
        [favorite(data.albums,''),favorite(data.genres,'')].filter(Boolean).join(' · ')],
      [copy('Tes titres les plus écoutés','Your top tracks'),'', ''],
      [copy('Ton jour le plus musical','Your biggest listening day'),bestDay?.[1]>0?formatDate.format(dateFrom(bestDay[0])):copy('Temps d’écoute indisponible','Listening time unavailable'),
        [bestDay?.[1]>0?duration(bestDay[1]):'',bestHour>0?copy('Heure préférée','Top hour')+' · '+hourLabel(data.hours.indexOf(bestHour)):''].filter(Boolean).join(' · ')]
    ];
    const [title,value,detail]=slides[slide];
    const live=element('div','intel-slide','');
    live.setAttribute('aria-live','polite');
    live.append(element('h3','',title));
    if(value)live.append(element('strong','intel-wrapped-value',value));
    if(detail)live.append(element('p','',detail));
    if(slide===2){
      const list=element('ol','','');
      for(const row of top(data.titles).slice(0,3))list.append(element('li','',row.label+' · '+duration(row.seconds)));
      live.append(list);
    }
    if(slide===3&&bestHour>0)live.append(hourChart(data));
    const actions=element('div','intel-wrapped-actions','');
    const go = target => {
      slide=target;refresh();
      content.querySelector(target===0?'[data-wrapped-next]':target===slides.length-1?'[data-wrapped-back]':'[data-wrapped-page="'+target+'"]')?.focus();
    };
    const back=button('←',()=>go(slide-1));
    back.dataset.wrappedBack='';
    back.setAttribute('aria-label',copy('Carte précédente','Previous card'));
    back.disabled=slide===0;
    const next=button('→',()=>go(slide+1));
    next.dataset.wrappedNext='';
    next.setAttribute('aria-label',copy('Carte suivante','Next card'));
    next.disabled=slide===slides.length-1;
    actions.append(back);
    slides.forEach((_,index)=>{
      const dot=button(String(index+1),()=>go(index),'intel-dot');
      dot.dataset.wrappedPage=String(index);
      dot.setAttribute('aria-label',copy('Carte ','Card ')+(index+1));
      dot.setAttribute('aria-pressed',String(index===slide));
      actions.append(dot);
    });
    actions.append(next);
    card.append(live,actions);
    if(window.spicifyConnectActive&&window.spicifyManageSharedRecap){
      card.append(button(copy('Partager ce récapitulatif','Share this recap'),()=>{
        const summary={period:wrappedPeriod,start:localDay(range.start),seconds:Math.round(data.total),titles:data.titles.size};
        window.spicifyManageSharedRecap(summary,dialog);
      }));
    }
    content.append(card);
  }

  const analysisLimit=48*1024*1024;
  async function audioBytes(track) {
    if(track.local){
      const entry=await storage('readonly',store=>store.get(track.id));
      if(!entry?.file)throw Error(copy('Fichier introuvable.','File was not found.'));
      if(entry.file.size>analysisLimit)throw Error(copy('Fichier trop volumineux pour l’analyse locale (48 Mio).','File is too large for local analysis (48 MiB).'));
      return entry.file.arrayBuffer();
    }
    if(!track.url)throw Error(copy('Fichier introuvable.','File was not found.'));
    const url=new URL(track.url,location.href);
    if(url.origin!==location.origin)throw Error(copy('Cette source ne permet pas l’analyse.','This source does not support analysis.'));
    const response=await fetch(url);
    if(!response.ok)throw Error(copy('Impossible de charger le fichier audio.','Could not load the audio file.'));
    if(Number(response.headers.get('Content-Length'))>analysisLimit){
      await response.body?.cancel();
      throw Error(copy('Fichier trop volumineux pour l’analyse locale (48 Mio).','File is too large for local analysis (48 MiB).'));
    }
    const reader=response.body?.getReader();
    if(!reader)throw Error(copy('Lecture du fichier incompatible avec le navigateur.','File reading is unsupported in this browser.'));
    const chunks=[];
    let length=0;
    try{
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        length+=value.byteLength;
        if(length>analysisLimit){
          await reader.cancel();
          throw Error(copy('Fichier trop volumineux pour l’analyse locale (48 Mio).','File is too large for local analysis (48 MiB).'));
        }
        chunks.push(value);
      }
    }finally{reader.releaseLock();}
    const bytes=new Uint8Array(length);
    let offset=0;
    for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    return bytes.buffer;
  }
  function rememberAnalysis(track,output){
    const id=canonical(track.id);
    const records=getAnalysis();
    delete records[id];
    records[id]={...output,size:track.size||null};
    localStorage.setItem(storagePrefix+'intelligence-audio',JSON.stringify(Object.fromEntries(Object.entries(records).slice(-600))));
  }
  async function analyze(track) {
    analysisBusy=true;
    refresh();
    try{
      const cloud=!track.local&&Number.isSafeInteger(track.size)&&track.size>0&&read('intelligence-cloud-analysis',false)&&
        window.spicifyAudioAnalysisCloud?.();
      const entry={track:track.id,size:track.size};
      const cached=cloud?await cloud(entry).catch(()=>null):null;
      if(cached?.analysis?.method===2){rememberAnalysis(track,cached.analysis);return;}
      const Context=window.OfflineAudioContext||window.webkitOfflineAudioContext;
      if(!Context)throw Error(copy('Analyse audio indisponible sur cet appareil.','Audio analysis is unavailable on this device.'));
      if(track.duration>30*60)throw Error(copy('L’analyse locale accepte les titres jusqu’à 30 min.','Local analysis supports tracks up to 30 minutes.'));
      const context=new Context(1,1,11025);
      const buffer=await context.decodeAudioData(await audioBytes(track));
      const length=Math.min(buffer.length,buffer.sampleRate*90);
      const channels=Array.from({length:Math.min(buffer.numberOfChannels,2)},(_,i)=>buffer.getChannelData(i).slice(0,length));
      const worker=new Worker('./intelligence-worker.js?v=3');
      let output;
      try{
        output=await new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>reject(Error(copy('Délai d’analyse dépassé.','Analysis timed out.'))),15000);
          worker.onmessage=event=>{clearTimeout(timer);resolve(event.data);};
          worker.onerror=()=>{clearTimeout(timer);reject(Error(copy('Impossible d’analyser ce fichier.','Could not analyze this file.')));};
          worker.postMessage({channels,rate:buffer.sampleRate,completeChannels:buffer.numberOfChannels<=2},channels.map(channel=>channel.buffer));
        });
      }finally{worker.terminate();}
      const measurements={...output,method:2};
      rememberAnalysis(track,measurements);
      if(cloud&&read('intelligence-cloud-analysis',false)){
        void cloud({...entry,measurements}).catch(()=>notice(copy('Analyse enregistrée sur cet appareil. Le cache Connect est indisponible.',
          'Analysis saved on this device. The Connect cache is unavailable.')));
      }
    }catch(error){notice(error.message||copy('Analyse impossible.','Analysis unavailable.'));}
    finally{
      analysisBusy=false;
      if(!page.hidden&&tab==='analysis')refresh();
    }
  }
  function renderAnalysis() {
    const track=tracks().find(item=>item.id===current);
    if (!track){
      content.append(element('p','intel-muted',copy('Lance un titre pour pouvoir l’analyser.','Start a track to analyze it.')));
      return;
    }
    const row=element('div','intel-analysis-track','');
    const heading=element('div','intel-copy','');
    heading.append(element('strong','',track.title),element('small','',track.artist||''));
    row.append(artwork(track),heading);
    const run=button(analysisBusy?copy('Analyse en cours…','Analyzing…'):copy('Analyser le titre','Analyze track'),()=>analyze(track),'intel-primary');
    run.disabled=analysisBusy;
    const cloud=element('input','','');cloud.type='checkbox';
    cloud.checked=Boolean(window.spicifyConnectActive&&read('intelligence-cloud-analysis',false)===true);
    cloud.disabled=!window.spicifyConnectActive;
    cloud.onchange=()=>save('intelligence-cloud-analysis',cloud.checked);
    content.append(row,run,field(copy('Réutiliser les mesures via mon compte Connect','Reuse measurements through my Connect account'),cloud),
      element('p','intel-muted',copy(
        'Analyse des 90 premières secondes. Le cache Connect, facultatif, conserve uniquement les mesures des titres du catalogue.',
        'Analyzes the first 90 seconds. The optional Connect cache stores only measurements for catalog tracks.')));
    const stats=element('div','intel-summary','');
    const saved=getAnalysis()[canonical(track.id)];
    const data=saved?.size===(track.size||null)?saved:null;
    const unknown=copy('Indisponible','Unavailable');
    const numberLabel = value => new Intl.NumberFormat(uiLanguage,{maximumFractionDigits:1}).format(value);
    stats.append(metric(track.bpm?copy('Tempo du fichier','File tempo'):copy('Tempo estimé','Estimated tempo'),
      track.bpm?numberLabel(track.bpm)+' BPM':data?.bpm?numberLabel(data.bpm)+' BPM':unknown),
      metric(track.musicalKey?copy('Tonalité du fichier','File key'):copy('Tonalité estimée','Estimated key'),
        known(track.musicalKey)||data?.key||unknown),
      metric(copy('Genre du fichier','File genre'),known(track.genre)||unknown));
    if(data){
      const level=(value,unit)=>Number.isFinite(value)?numberLabel(value)+' '+unit:unknown;
      stats.append(metric(copy('Niveau RMS','RMS level'),level(data.rms,'dBFS')),
        metric(copy('Crête mesurée','Sample peak'),level(data.peak,'dBFS')),
        metric(copy('Écart crête / RMS','Peak-to-RMS range'),level(data.crest,'dB')),
        metric(copy('Variation des niveaux actifs','Active level variation'),level(data.dynamicRange,'dB')),
        metric(copy('Sonie intégrée de l’extrait (estimation)','Integrated sample loudness (estimate)'),level(data.lufs,'LUFS')),
        metric(copy('Centre spectral de l’extrait','Sample spectral centroid'),level(data.centroid,'Hz')),
        metric(copy('Extrait analysé','Sample analyzed'),duration(data.seconds)));
    }
    content.append(stats);
  }
  function refresh() {
    flush();
    content.replaceChildren();
    if(tab==='mixes')renderMixes();
    if(tab==='insights')renderInsights();
    if(tab==='wrapped')renderWrapped();
    if(tab==='analysis')renderAnalysis();
    if(tab==='explore')renderExplore();
    if(tab==='dj')renderDj();
  }
})();
