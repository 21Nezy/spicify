(() => {
  const key = 'recap-days';
  const dateFormat = new Intl.DateTimeFormat(uiLanguage, {dateStyle:'medium'});
  const numberFormat = new Intl.NumberFormat(uiLanguage);
  const dialog = $('recap');
  const totalCard=$('recap-time').parentElement;
  const summary=element('div','recap-metrics','');
  const playsTotal=element('strong','','');
  const titlesTotal=element('strong','','');
  for(const [value,label] of [[playsTotal,'Lancements'],[titlesTotal,'Titres écoutés']]){
    const item=element('div','recap-metric','');item.append(value,element('span','',t(label)));summary.append(item);
  }
  totalCard.after(summary);
  const activity=element('section','recap-activity','');
  const chart=element('ul','recap-chart','');
  chart.setAttribute('aria-label',t('Temps d’écoute par intervalle'));
  activity.append(element('h3','',t('Activité d’écoute')),chart);
  summary.after(activity);
  dialog.addEventListener('click',event=>{
    if(event.target!==dialog)return;
    const bounds=dialog.getBoundingClientRect();
    if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)dialog.close();
  });
  let sample = null;
  let pending = Object.create(null);
  let storageError = false;
  let hourly = Object.create(null);

  function dayKey(date) {
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((value, index) => String(value).padStart(index ? 2 : 4, '0')).join('-');
  }

  function add(track, date, plays, duration, skips=0) {
    const day = dayKey(date);
    const entries = pending[day] ??= Object.create(null);
    const entry = entries[track.id] ??= {title:track.title, artist:track.artist, album:track.album||'', genre:track.genre||'', plays:0, duration:0, skips:0};
    entry.plays += plays;
    entry.duration += duration;
    entry.skips += skips;
  }

  function flush() {
    if (!Object.keys(pending).length && !Object.keys(hourly).length) return;
    try {
      const storageKey = storagePrefix + key;
      const days = JSON.parse(localStorage.getItem(storageKey) || '{}');
      for (const [day, tracks] of Object.entries(pending)) {
        const entries = days[day] ??= {};
        for (const [id, update] of Object.entries(tracks)) {
          const previous = Object.hasOwn(entries,id) ? entries[id] : null;
          Object.defineProperty(entries,id,{enumerable:true, configurable:true, writable:true, value:{
            ...update, plays:(previous?.plays || 0) + update.plays,
            duration:(previous?.duration || 0) + update.duration, skips:(previous?.skips||0)+update.skips,
          }});
        }
      }
      localStorage.setItem(storageKey,JSON.stringify(days));
      pending = Object.create(null);
      const hours=read('insight-hours',{});
      for(const [day,buckets] of Object.entries(hourly)){
        const before=hours[day]||[];
        hours[day]=buckets.map((seconds,hour)=>seconds+(Number(before[hour])||0));
      }
      localStorage.setItem(storagePrefix+'insight-hours',JSON.stringify(hours));
      hourly=Object.create(null);
      storageError = false;
    } catch { storageError = true; }
  }

  const audible=()=>!audio.paused&&!audio.muted&&(deckVolume.get(audio)??audio.volume)>0;
  function addHours(end,seconds){
    let cursor=end.getTime(),remaining=seconds;
    while(remaining>0){
      const time=new Date(cursor-1);
      const boundary=time.getTime()-time.getMinutes()*60000-time.getSeconds()*1000-time.getMilliseconds();
      const elapsed=Math.min(remaining,(cursor-boundary)/1000);
      if(elapsed<=0)break;
      const bins=hourly[dayKey(time)]??=Array(24).fill(0);
      bins[time.getHours()]+=elapsed;
      remaining-=elapsed;cursor=boundary;
    }
  }
  window.addEventListener('spicify:skip-track',()=>{
    if(!sample||sample.track.id!==current||audio.ended||sample.skipped)return;
    collect();
    const threshold=Math.min(20,(sample.track.duration||audio.duration||100)*.18);
    if((sample.heard||0)<threshold){
      sample.skipped=true;add(sample.track,new Date(),0,0,1);flush();
    }
  });
  window.addEventListener('spicify:flush-insights',()=>{collect();flush();});
  function collect() {
    if (!sample || sample.deck !== audio || sample.track.id !== current) return;
    const time = performance.now();
    const position = audio.currentTime;
    const elapsed = (time - sample.time) / 1000;
    const progress = position - sample.position;
    if (sample.audible && !audio.seeking && progress > 0 && progress <= elapsed * Math.max(1,audio.playbackRate) + 0.4) {
      const seconds = Math.min(progress / Math.max(0.1,audio.playbackRate),elapsed);
      sample.heard=(sample.heard||0)+seconds;
      const now = new Date();
      addHours(now,seconds);
      const midnight = new Date(now.getFullYear(),now.getMonth(),now.getDate());
      const today = Math.min(seconds,(now - midnight) / 1000);
      if (seconds > today) add(sample.track,new Date(midnight.getTime() - 1),0,seconds - today);
      add(sample.track,now,0,today);
    }
    sample.time = time;
    sample.position = position;
    sample.audible = audible();
  }

  function periodStart(now, period) {
    const start = new Date(now.getFullYear(),now.getMonth(),now.getDate());
    if (period === 'week') start.setDate(start.getDate() - (start.getDay() + 6) % 7);
    if (period === 'month') start.setDate(1);
    if (period === 'year') start.setMonth(0,1);
    return start;
  }

  function durationLabel(seconds) {
    const minutes = Math.floor(seconds / 60);
    if (minutes === 0) return Math.floor(seconds) + ' s';
    return minutes < 60 ? minutes + ' min' : Math.floor(minutes / 60) + ' h ' + minutes % 60 + ' min';
  }

  function ranks(id, items) {
    const list = $(id);
    list.replaceChildren();
    for (const {label, plays} of [...items].filter(item => item.plays > 0)
      .sort((a,b) => b.plays - a.plays || a.label.localeCompare(b.label,'fr')).slice(0,5)) {
      const row = element('li','recap-rank-row', '');
      row.append(element('span','',label),element('small','',numberFormat.format(plays) + (plays === 1 ? t(' écoute') : t(' écoutes'))));
      list.append(row);
    }
    if (!list.children.length) list.append(element('li','recap-empty',t('Aucune écoute sur cette période.')));
  }

  function drawActivity(start,now,period,durations){
    const buckets=new Map();
    const format=new Intl.DateTimeFormat(uiLanguage,period==='year'?{month:'short'}:period==='week'?{weekday:'short'}:{day:'numeric'});
    const full=new Intl.DateTimeFormat(uiLanguage,period==='year'?{month:'long',year:'numeric'}:{day:'numeric',month:'short'});
    for(let day=new Date(start);day<=now;day.setDate(day.getDate()+1)){
      const from=new Date(day);
      if(period==='year')from.setDate(1);
      else if(period==='month')from.setDate(1+7*Math.floor((day.getDate()-1)/7));
      const key=dayKey(from);
      if(!buckets.has(key))buckets.set(key,{start:from,seconds:0});
      buckets.get(key).seconds+=durations.get(dayKey(day))||0;
    }
    const peak=Math.max(1,...[...buckets.values()].map(item=>item.seconds));
    chart.replaceChildren(...[...buckets.values()].map(({start,seconds})=>{
      const row=element('li','','');
      const caption=full.format(start)+' · '+durationLabel(seconds);
      row.title=caption;row.setAttribute('aria-label',caption);
      const lane=element('span','recap-lane','');
      const bar=element('span','recap-bar','');
      bar.style.setProperty('--recap-height',100*seconds/peak+'%');lane.append(bar);
      const label=element('span','recap-bucket-label',format.format(start));
      lane.setAttribute('aria-hidden','true');label.setAttribute('aria-hidden','true');
      row.append(lane,label);return row;
    }));
  }

  function renderRecap() {
    collect();
    flush();
    const now = new Date();
    const period=$('recap-period').value;
    const start = periodStart(now,period);
    const first = dayKey(start), last = dayKey(now);
    let total = 0, plays = 0;
    const durations=new Map();
    const artists = new Map(), titles = new Map();
    function rank(map,id,label,plays) {
      const entry = map.get(id) || {label,plays:0};
      entry.label = label;
      entry.plays += plays;
      map.set(id,entry);
    }
    const days = {...read(key, {})};
    for (const [day, entries] of Object.entries(pending)) {
      const combined = {...days[day]};
      for (const [id, item] of Object.entries(entries)) {
        combined[id] = {...item, plays:(combined[id]?.plays || 0) + item.plays, duration:(combined[id]?.duration || 0) + item.duration};
      }
      days[day] = combined;
    }
    for (const [day, entries] of Object.entries(days)) {
      if (day < first || day > last) continue;
      for (const [id, entry] of Object.entries(entries)) {
        const artist = entry.artist || 'Artiste inconnu';
        const trackId = id.startsWith('offline-') ? id.slice(8) : id;
        rank(artists,artist,artist,entry.plays);
        rank(titles,trackId,entry.title + ' · ' + artist,entry.plays);
        const seconds=Math.max(0,Number(entry.duration)||0);
        total += seconds;
        plays += Math.max(0,Number(entry.plays)||0);
        durations.set(day,(durations.get(day)||0)+seconds);
      }
    }
    $('recap-dates').textContent = dateFormat.formatRange(start,now);
    $('recap-time').textContent = durationLabel(total);
    playsTotal.textContent=numberFormat.format(plays);
    titlesTotal.textContent=numberFormat.format([...titles.values()].filter(item=>item.plays>0).length);
    drawActivity(start,now,period,durations);
    $('recap-status').textContent = storageError ? t('Le navigateur n’a pas pu enregistrer les dernières écoutes.') : t('Écoutes mesurées depuis l’ajout du récap, dans ce navigateur.');
    ranks('recap-artists',artists.values());
    ranks('recap-tracks',titles.values());
  }

  $('open-recap').onclick = () => { renderRecap(); dialog.showModal(); };
  $('recap-period').onchange = renderRecap;
  window.addEventListener('spicify:play-start', event => {
    const track = event.detail;
    sample = {track,deck:audio,time:performance.now(),position:audio.currentTime,audible:audible(),heard:0,skipped:false};
    if(!track.recovered)add(track,new Date(),1,0);
    flush();
    if (dialog.open) renderRecap();
  });
  window.addEventListener('spicify:before-track-change', () => { collect(); flush(); sample = null; });
  window.addEventListener('spicify:clear-history', () => {
    pending = Object.create(null);
    if (sample) {
      sample.time = performance.now();
      sample.position = audio.currentTime;
    }
    try { localStorage.removeItem(storagePrefix + key); localStorage.removeItem(storagePrefix+'insight-hours'); hourly=Object.create(null); storageError = false; }
    catch { storageError = true; notice('Impossible d’effacer le récap dans ce navigateur.'); }
  });
  let lastFlush = 0;
  for (const deck of [audio, spareAudio]) {
    deck.addEventListener('timeupdate', () => {
      if (deck !== audio) return;
      collect();
      if (performance.now() - lastFlush < 5000) return;
      lastFlush = performance.now();
      if (dialog.open) renderRecap();
      else flush();
    });
    for (const event of ['pause','playing','ended','seeked','volumechange']) {
      deck.addEventListener(event, () => {
        if (deck !== audio || (event === 'volumechange' && transition)) return;
        if (event === 'seeked' && sample?.deck === deck) sample.position = deck.currentTime;
        collect();
        if (event === 'pause' || event === 'ended') flush();
      });
    }
  }
  window.addEventListener('pagehide', () => { collect(); flush(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { collect(); flush(); } });
})();
