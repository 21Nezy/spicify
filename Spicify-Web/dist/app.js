const $ = id => document.getElementById(id);
let audio = $('audio');
let spareAudio = $('audio-spare');
let soundEngine;
const deckTrack = new WeakMap();
const deckVolume = new WeakMap();
const deckDirect = new WeakMap();
const directLinks = new Map();
const mediaNetwork={audioLinks:0,directSelections:0,fallbacks:0,downloads:{r2:0,server:0}};
function directAvailable(track){
  return Boolean(track.directAudio&&!track.local&&!window.spicifyDesktop&&!window.Capacitor?.isNativePlatform()&&!spicifyIOS);
}
async function directLink(track,signal,refresh=false){
  if(!directAvailable(track))return null;
  const cached=directLinks.get(track.id);
  if(!refresh&&cached?.expiresAt>Date.now()+30_000)return cached;
  directLinks.delete(track.id);
  try{
    const response=await fetch(track.url.replace(/\/stream$/,'/audio-link'),{
      cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(3500)])
    });
    if(!response.ok)return null;
    const ticket=await response.json();
    const url=new URL(ticket.url);
    if(url.protocol!=='https:'||!/^([a-f0-9]{32})\.r2\.cloudflarestorage\.com$/i.test(url.hostname)||
      url.port||url.username||url.password||!url.searchParams.has('X-Amz-Signature')||
      !Number.isFinite(ticket.expiresAt)||ticket.expiresAt<=Date.now())return null;
    mediaNetwork.audioLinks++;
    directLinks.set(track.id,ticket);
    if(directLinks.size>32)directLinks.delete(directLinks.keys().next().value);
    return ticket;
  }catch{return null;}
}
function playbackEncoding(track,download=false){
  if(track.local)return 'original';
  const network=navigator.connection;
  const networkProfile=settings.networkProfile;
  const key=download?'download':networkProfile==='mobile'||networkProfile!=='wifi'&&network?.type==='cellular'?'mobile':'wifi';
  const requested=settings.sourceQuality?.[key];
  if(['aac96','aac128','aac256'].includes(requested)&&!audio.canPlayType('audio/mp4; codecs="mp4a.40.2"'))return 'original';
  return ['aac96','aac128','aac256','mp3320'].includes(requested)?requested:'original';
}
function streamUrl(track,encoding){
  if(encoding==='original' || !track.url?.startsWith('/api/tracks/'))return track.url;
  const url=new URL(track.url,location.href);
  url.searchParams.set('quality',encoding);
  return url.href;
}
function assignDeckSource(deck,track,localUrl,encoding=playbackEncoding(track),ticket=null){
  deck.defaultPlaybackRate=1;
  if(deck.playbackRate!==1)deck.playbackRate=1;
  if("preservesPitch" in deck)deck.preservesPitch=true;
  else if("webkitPreservesPitch" in deck)deck.webkitPreservesPitch=true;
  setDeckTrack(deck,{...track,playbackEncoding:encoding});
  if(ticket){
    deck.crossOrigin='anonymous';
    deckDirect.set(deck,ticket);
    mediaNetwork.directSelections++;
  }else{
    deck.removeAttribute('crossorigin');
    deckDirect.delete(deck);
  }
  deck.src=localUrl || ticket?.url || streamUrl(track,encoding);
}
const pendingDownloads=new Map();
const audioDownloadRequests=new Map();
function fetchDownload(track){
  const encoding=playbackEncoding(track,true);
  const key=JSON.stringify([track.id,track.url,encoding]);
  const existing=audioDownloadRequests.get(key);
  if(existing)return existing;
  const pending=receiveDownload(track,encoding).finally(()=>audioDownloadRequests.delete(key));
  audioDownloadRequests.set(key,pending);
  return pending;
}
async function receiveDownload(track,encoding){
  const signal=AbortSignal.timeout(120000);
  const receive=variant=>fetch(streamUrl(track,variant),{signal,cache:'no-store'});
  const ticket=await directLink(track,signal);
  let response;
  let direct=false;
  if(ticket){
    try{
      response=await fetch(ticket.url,{signal,credentials:'omit',referrerPolicy:'no-referrer'});
      direct=response.ok&&response.status===200;
      if(!direct)await response.body?.cancel().catch(()=>{});
    }catch{}
    if(!direct)mediaNetwork.fallbacks++;
  }
  if(!direct)response=await receive(encoding);
  if(encoding!=='original'&&[400,404,406,415].includes(response.status)){
    await response.body?.cancel().catch(()=>{});
    response=await receive('original');
  }
  if(!response.ok||response.status===206)throw Error('Audio response unavailable');
  const file=await response.blob();
  if(!file.size||!(file.type.startsWith('audio/')||file.type==='application/octet-stream'||!file.type))throw Error('Invalid audio response');
  mediaNetwork.downloads[direct?'r2':'server']+=file.size;
  return {file,encoding:response.headers.get('X-Spicify-Quality')||'original'};
}
function audioDownloadName(track,file,encoding){
  const types={'audio/mpeg':'mp3','audio/mp3':'mp3','audio/mp4':'m4a','audio/aac':'aac','audio/wav':'wav','audio/wave':'wav','audio/x-wav':'wav','audio/flac':'flac','audio/x-flac':'flac','audio/ogg':'ogg','audio/opus':'opus','audio/webm':'webm','audio/aiff':'aiff','audio/x-aiff':'aiff','audio/x-ms-wma':'wma'};
  const originalExtension=/\.(mp3|m4a|aac|wav|flac|ogg|opus|webm|aif|aiff|wma)$/i.exec(track.filename||'')?.[1];
  const extension=encoding.startsWith('aac')?'m4a':encoding==='mp3320'?'mp3':types[file.type]||types[track.mime]||originalExtension;
  const title=[track.artist,track.title].filter(Boolean).join(' - ').replace(/[<>:"/\\|?*\p{Cc}]/gu,' ').trim().slice(0,140).replace(/[. ]+$/,'');
  return (title||'Spicify')+(extension?'.'+extension:'');
}
async function downloadAudioFile(track,button){
  if(!track||button.disabled)return;
  button.disabled=true;
  notice(t('Téléchargement en cours…'));
  try{
    const storedId=track.local?track.id:'offline-'+track.id;
    const saved=track.local||personal.some(item=>item.id===storedId)?await storage('readonly',store=>store.get(storedId)):null;
    const result=saved?.file?.size?{file:saved.file,encoding:saved.downloadEncoding||'original'}:track.local?null:await fetchDownload(track);
    if(!result)throw Error('Missing audio file');
    const url=URL.createObjectURL(result.file);
    const link=document.createElement('a');
    link.href=url;link.download=audioDownloadName(track,result.file,result.encoding);link.hidden=true;
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    notice(t('Fichier envoyé aux téléchargements de l’appareil.'));
  }catch{notice(t('Téléchargement impossible.'));}
  finally{button.disabled=false;}
}
function downloadTrack(track){
  const id='offline-'+track.id;
  if(pendingDownloads.has(id))return pendingDownloads.get(id);
  const job=(async()=>{
    const saved=personal.find(item=>item.id===id);
    if(saved?.size>0){
      const local=await storage('readonly',store=>store.get(id));
      if(local?.file?.size>0){notice(t('Disponible hors ligne.'));return;}
    }
    navigator.storage?.persist?.().catch(()=>{});
    notice(t('Téléchargement en cours…'));
    const {file,encoding:actual}=await fetchDownload(track);
    const copy={...track,id,local:true,mime:file.type.startsWith('audio/')?file.type:track.mime,size:file.size,downloadEncoding:actual,
      audioInfo:actual==='original'&&track.audioInfo?{...track.audioInfo,size:file.size}:undefined};
    await storage('readwrite',store=>store.put({...copy,file}));
    personal=[...personal.filter(item=>item.id!==id),copy];
    render();window.dispatchEvent(new Event('spicify:downloads-change'));notice(t('Disponible hors ligne.'));
  })().finally(()=>pendingDownloads.delete(id));
  pendingDownloads.set(id,job);return job;
}
function setDeckTrack(deck,track) {
  deckTrack.set(deck,track);
  soundEngine?.trackChanged(deck,track);
}
function setDeckVolume(deck,value) {
  const effective=value*(window.spicifySleepGain?.()??1);
  deckVolume.set(deck,effective);
  if (!soundEngine?.setVolume(deck,effective)) deck.volume=effective;
}
let transition = null;
let fadeAttempted = 0;
let catalogue = [], personal = [], current = null, objectUrl, playbackRequest = 0;
let noticeTimer;
let restoringProfile=false;
function notice(message) {
  const toast = $('notice');
  if (message && read('notifications',true) === false && !/impossible|indisponible|erreur|error|failed|unavailable/i.test(message)) return;
  clearTimeout(noticeTimer);
  if (toast.hidePopover) toast.hidePopover();
  else toast.classList.remove('toast-visible');
  toast.textContent = message;
  if (!message) return;
  if (toast.showPopover) toast.showPopover();
  else toast.classList.add('toast-visible');
  noticeTimer = setTimeout(() => {
    if (toast.hidePopover) toast.hidePopover();
    else toast.classList.remove('toast-visible');
    toast.textContent = '';
  }, 3200);
}
let combinedCatalogue, combinedPersonal, combinedTracks;
const tracks = () => {
  if (combinedCatalogue !== catalogue || combinedPersonal !== personal) {
    combinedCatalogue = catalogue; combinedPersonal = personal;
    combinedTracks = [...catalogue,...personal];
  }
  return combinedTracks;
};

const profileKey = 'ma-musique-active-profile';
let profileId = 'principal';
try { profileId = localStorage.getItem(profileKey) || 'principal'; } catch {}
const storagePrefix = profileId === 'principal' ? 'ma-musique-' : 'ma-musique-profile-' + profileId + '-';
window.spicifyConnectActive=Boolean((window.spicifyDesktop?window.spicifyDesktop.credential():read('connect-session',null))?.token);
const db = new Promise((resolve, reject) => {
  const request = indexedDB.open(profileId === 'principal' ? 'ma-musique' : 'ma-musique-' + profileId, 2);
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains('tracks')) request.result.createObjectStore('tracks', { keyPath: 'id' });
    if (!request.result.objectStoreNames.contains('lyrics')) request.result.createObjectStore('lyrics');
  };
  request.onsuccess = () => {
    const connection = request.result;
    connection.onversionchange = () => connection.close();
    resolve(connection);
  };
  request.onerror = () => reject(request.error);
});

async function storage(mode, action, store = 'tracks') {
  const connection = await db;
  return new Promise((resolve, reject) => {
    const transaction = connection.transaction(store, mode);
    const request = action(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}


const views = { home: t('Accueil'), all: t('Tous les titres'), favorites: t('Favoris'), local: t('Sur cet appareil'), online: t('En ligne') };
let view = 'home';
let groupSelection = null;
let queue = [];
let lastPosition = read('position', null);
let pendingResume = null;
let lastSavedAt = 0;
let listeningCounts = new Map();
let deviceCounts = read('device-listens', {});
let selectedMix = null;
let playlistSort = 'default';
let displayedPlaylistId;
const activePlaylist = () => playlists.find(list => list.id === view);
function read(key, fallback) { try { return JSON.parse(localStorage.getItem(storagePrefix+key)) ?? fallback; } catch { return fallback; } }
function save(key, value) { try { localStorage.setItem(storagePrefix+key, JSON.stringify(value)); } catch {} }
let playlists = read('playlists', []), history = read('history', []);
const pinnedPlaylists = new Set(read('pinned-playlists', []));
let recentPlaylists = read('recent-playlists', []);
let playbackPlaylistId = null;
const settings = {volume:1, autoplay:true, accent:'#b59af5', accentEnabled:true, shuffle:false, repeat:false, theme:'dark', motion:true, sort:'default', crossfade:0, gapless:true, ...read('settings', {})};
settings.crossfade = Math.max(0, Math.min(12, Number(settings.crossfade) || 0));
function playlistCover(list) {
  return list.cover || tracks().find(track => track.id === list.ids[0])?.artwork || './spicify-black-192.png';
}
function renderPlaylists() {
  $('playlists').replaceChildren();
  $('playlist-empty').hidden = playlists.length > 0;
  for (const list of playlists) {
    const button = element('button','playlist-link',list.name);
    {
      const cover = new Image();
      cover.src = playlistCover(list);
      cover.alt = '';
      button.prepend(cover);
    }
    button.onclick = () => { view=list.id; $('search').value = ''; render(); };
    $('playlists').append(button);
  }
}

let favorites = new Set();
let favoriteDates = read('favorite-dates', {});
const collectionDateFormat = new Intl.DateTimeFormat(uiLanguage === 'en' ? 'en-GB' : 'fr-FR', {dateStyle:'medium'});
function collectionDates(ids, previous = {}, priorIds = []) {
  const prior = new Set(priorIds);
  const addedAt = new Date().toISOString();
  return Object.fromEntries(ids.filter(id => previous[id] || !prior.has(id)).map(id => [id, previous[id] || addedAt]));
}
function makeLocalPlaylist(name, ids) {
  return {id:'playlist-' + crypto.randomUUID(), name, ids, addedDates:collectionDates(ids)};
}
try { favorites = new Set(JSON.parse(localStorage.getItem(storagePrefix+'favorites') || '[]')); } catch {}
function toggleFavorite(track) {
  if (!track) return;
  const liked = favorites.has(track.id);
  if (liked) {
    favorites.delete(track.id);
    delete favoriteDates[track.id];
    favoriteOrder = favoriteOrder.filter(id => id !== track.id);
    save('favorites-order',favoriteOrder);
  }
  else {
    favorites.add(track.id);
    favoriteDates[track.id] = new Date().toISOString();
  }
  save('favorite-dates',favoriteDates);
  try { localStorage.setItem(storagePrefix+'favorites', JSON.stringify([...favorites])); } catch {}
  if (!track.local && window.privateApiReady && !window.spicifyConnectActive) Promise.all((liked?[track.id,...(track.duplicateIds||[])]:[track.id]).map(id=>api('/api/favorites/'+encodeURIComponent(id),{method:'PUT',body:JSON.stringify({liked:!liked})}))).catch(e=>notice(e.message));
  render();
  notice(liked ? t('Retiré des favoris') : t('Ajouté aux favoris'));
}
let favoriteOrder = read('favorites-order', []);
if (!Array.isArray(favoriteOrder)) favoriteOrder = [];
function configureFavoriteButton(button, track) {
  const liked = Boolean(track && favorites.has(track.id));
  const label = liked ? t('Retirer des favoris') : t('Ajouter aux favoris');
  button.textContent = liked ? '♥' : '♡';
  button.title = label;
  button.setAttribute('aria-label',track ? label + ' : ' + track.title : label);
  button.setAttribute('aria-pressed',String(liked));
  button.disabled = !track;
  button.onclick = track ? () => toggleFavorite(track) : null;
}
function updatePlayingFavorites(track) {
  const sidebar = $('now-favorite');
  sidebar.hidden = !track;
  configureFavoriteButton(sidebar,track);
  configureFavoriteButton($('playing-favorite'),track);
}
function favoriteIds() {
  return [...new Set([...favoriteOrder.filter(id => favorites.has(id)), ...favorites])];
}
const normalize = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');
function withoutCityOfAngelsCopy(rows) {
  const original = rows.find(track => track.id === '04a84eb6b05b00b8a0a90e4b');
  if (!original) return rows;
  return rows.filter(track => {
    if (track === original) return true;
    if (track.id === 'offline-' + original.id) return false;
    return normalize(track.title || '').trim() !== 'city of angels' ||
      normalize(track.artist || '').trim() !== '24kgoldn' ||
      Math.abs(Number(track.duration) - original.duration) > 3 ||
      !Number(track.duration);
  });
}
let searchLibrary, searchQuery, searchResults;
function smartSearchContext(library,query){
  const canonical=id=>String(id).replace(/^offline-/,'');
  const downloads=new Set(library.filter(track=>track.id.startsWith('offline-')).map(track=>canonical(track.id)));
  const analyzed=query.filters.some(item=>['bpm','key','mood'].includes(item.field))?read('intelligence-audio',{}):{};
  const size=new Map(library.map(track=>[track.id,track.size||null]));
  const recent=new Set(history);
  const month=query.filters.find(item=>item.field==='month')?.value;
  const heard=new Map();
  if(month)for(const [date,entries] of Object.entries(read('recap-days',{}))){
    if(!date.startsWith(month+'-'))continue;
    for(const [id,event] of Object.entries(entries||{})){
      const key=canonical(id),amount=Number(event?.plays)||0;
      if(amount>0)heard.set(key,(heard.get(key)||0)+amount);
    }
  }
  return {
    plays:id=>Math.max(0,Number(deviceCounts[id])||0,listeningCounts.get(id)||0,
      Number(deviceCounts[canonical(id)])||0,listeningCounts.get(canonical(id))||0,Number(recent.has(id)||recent.has(canonical(id)))),
    favorite:id=>favorites.has(id)||favorites.has(canonical(id)),
    downloaded:id=>downloads.has(canonical(id)),
    lyrics:id=>window.spicifyLyricsSearch?.lookup(canonical(id)),
    analysis:id=>{const record=analyzed[canonical(id)];return record?.size===size.get(id)?record:null;},
    periodPlays:(period,id)=>period===month?heard.get(canonical(id))||0:0
  };
}
function available() {
  const query = $('search').value.trim();
  if (query) {
    const library=tracks();
    const parsed=window.spicifySmartSearch.parse(query);
    if(searchLibrary!==library||searchQuery!==query||parsed.personal){
      searchLibrary=library;searchQuery=query;
      searchResults=withoutCityOfAngelsCopy(window.spicifySmartSearch.search(library,parsed,parsed.personal?smartSearchContext(library,parsed):{}));
    }
    return searchResults.slice();
  }
  if (view==='albums'&&groupSelection)return window.spicifyNavigation?.albumOrder(groupSelection.tracks)||groupSelection.tracks.slice();
  if (['albums','artists'].includes(view)) return groupSelection?.tracks.slice() || [];
  const playlist = activePlaylist();
  const mixIds = selectedMix && new Set(selectedMix.ids);
  const historyIds = view === 'history' && new Set(history);
  const playlistIds = playlist && new Set(playlist.ids);
  const rows = tracks().filter(track =>
    (!mixIds || mixIds.has(track.id)) &&
    (!historyIds || historyIds.has(track.id)) &&
    (!playlistIds || playlistIds.has(track.id)) &&
    (view !== 'favorites' || favorites.has(track.id)) &&
    (view !== 'local' || track.local) &&
    (view !== 'online' || !track.local)
  );
  return view === 'local' ? rows : withoutCityOfAngelsCopy(rows);
}
function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function renderHome() {
  const home = view === 'home' && !$('search').value.trim();
  const library = tracks();
  $('highlights').hidden = !home || (!library.length && !playlists.length);
  if (!home) return;
  renderHomePlaylists('home-pinned', [...pinnedPlaylists]);
  window.spicifyPinnedGroups?.(library);
  window.spicifyHomeWidgets?.(library);
  renderHomePlaylists('home-recent', recentPlaylists);
  const resume = $('resume-card');
  const track = library.find(item => item.id === lastPosition?.id);
  resume.replaceChildren();
  resume.hidden = !track;
  if (track) {
    const button = element('button', 'music-card resume-button', '');
    const image = new Image();
    image.src = track.artwork || './spicify-black-512.png';
    image.alt = '';
    const label = element('span', 'resume-label', '');
    const detail = element('span', 'track-meta', resumeDetail(track));
    detail.id = 'resume-detail';
    label.append(element('strong', '', t('▶ Reprendre')), element('span', 'track-title', track.title), detail);
    button.append(image, label);
    button.onclick = () => {
      if (current === track.id && !audio.ended) {
        if (audio.paused) $('play').click();
      } else playTrack(track, lastPosition.seconds);
    };
    resume.append(button);
  }
  const titles = withoutCityOfAngelsCopy(library.filter(track => !track.id.startsWith('offline-') || !catalogue.some(item => item.id === track.id.slice(8))));
  const count = track => (listeningCounts.get(track.id) || 0) + (deviceCounts[track.id] || 0);
  const mixes = [
    [t('Tes plus écoutés'), '♫', titles.filter(track => count(track) > 0).sort((a,b) => count(b) - count(a))],
    [t('Ajoutés récemment'), '✦', titles.filter(track => track.addedAt).sort((a,b) => String(b.addedAt).localeCompare(String(a.addedAt)))],
    [t('À redécouvrir'), '◈', [...titles].sort((a,b) => count(a) - count(b) || history.indexOf(b.id) - history.indexOf(a.id) || a.title.localeCompare(b.title, 'fr'))],
  ];
  $('cards').replaceChildren();
  for (const [index, [title, icon, list]] of mixes.entries()) {
    const ids = list.slice(0, 20).map(track => track.id);
    const card = element('button', 'music-card mix-card', '');
    const art = element('span', 'mix-art', icon);
    art.dataset.mix = index;
    art.setAttribute('aria-hidden', 'true');
    art.append(element('span','mix-art-name',title));
    card.append(art, element('strong', 'track-title', title), element('span', 'track-meta',
      ids.length ? ids.length + (ids.length === 1 ? ' titre' : ' titres') : index === 0 ? 'Écoute un titre pour commencer' : 'Aucun ajout daté'));
    const openMix = () => {
      selectedMix = {title, ids};
      view = 'mix';
      render();
      (ids.length ? $('play-mix') : $('collection-title')).focus();
    };
    card.onclick = openMix;
    const tile = element('div', 'mix-tile', '');
    tile.append(card);
    if (ids.length) {
      const play = element('button', 'mix-quick-play', '▶');
      play.setAttribute('aria-label', 'Lancer le mix ' + title);
      play.onclick = () => { openMix(); startMix(); };
      tile.append(play);
    }
    $('cards').append(tile);
  }
}

function renderHomePlaylists(id, ids) {
  const section = $(id);
  const cards = section.querySelector('.home-playlist-cards');
  cards.replaceChildren();
  for (const listId of ids) {
    const list = playlists.find(item => item.id === listId);
    if (!list) continue;
    const card = element('button','music-card home-playlist-card','');
    const cover = new Image();
    cover.src = playlistCover(list);
    cover.alt = '';
    card.append(cover, element('strong','track-title',list.name));
    card.onclick = () => {
      view = list.id;
      $('search').value = '';
      render();
      $('collection-title').focus();
    };
    cards.append(card);
  }
  section.hidden = !cards.childElementCount;
}

const workspace = document.querySelector('.workspace');
const compactView = matchMedia('(max-width:950px)');
const sidePanels = {
  library: {button:$('toggle-library'), panel:$('library-panel'), label:t('Bibliothèque')},
  now: {button:$('toggle-now'), panel:$('now-panel'), label:t('En cours')},
};
function updateSidePanels() {
  for (const [id,{button,panel,label}] of Object.entries(sidePanels)) {
    const collapsed = read('panel-' + id + '-collapsed', id === 'now' && compactView.matches);
    workspace.classList.toggle(id + '-collapsed',collapsed);
    panel.hidden = collapsed;
    button.setAttribute('aria-expanded',String(!collapsed));
    button.title = collapsed ? t('Afficher le panneau') : t('Réduire le panneau');
    button.textContent = (collapsed ? '＋ ' : '− ') + label;
  }
}
for (const [id,{button}] of Object.entries(sidePanels)) {
  button.onclick = () => {
    save('panel-' + id + '-collapsed',button.getAttribute('aria-expanded') === 'true');
    updateSidePanels();
  };
}
for (const [id,{panel}] of Object.entries(sidePanels)) {
  const grip = $('resize-' + id);
  const minimum = id === 'library' ? 150 : 185;
  const direction = id === 'library' ? 1 : -1;
  const property = '--' + id + '-size';
  const key = 'panel-' + id + '-width';
  const maximum = () => Math.floor(workspace.clientWidth * (id === 'now' && compactView.matches ? .6 : .35));
  const refresh = () => {
    grip.setAttribute('aria-valuemin', minimum);
    grip.setAttribute('aria-valuemax', maximum());
    grip.setAttribute('aria-valuenow', panel.offsetWidth);
  };
  const setWidth = width => {
    const pixels=Math.round(Math.max(minimum,Math.min(maximum(),width)));
    workspace.style.setProperty(property, pixels + 'px');
    return pixels;
  };
  const stored = read(key, 0);
  if (Number.isFinite(stored) && stored > 0) workspace.style.setProperty(property, stored + 'px');
  new ResizeObserver(refresh).observe(panel);
  const persist = width => {
    if(!window.spicifyStudioResize?.(id,width))save(key,width);
  };
  let drag;
  grip.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    drag = {id:event.pointerId, x:event.clientX, width:panel.offsetWidth,
      scale:workspace.getBoundingClientRect().width / workspace.offsetWidth};
    grip.setPointerCapture(event.pointerId);
    grip.classList.add('resizing');
  });
  grip.addEventListener('pointermove', event => {
    if (event.pointerId === drag?.id) setWidth(drag.width + direction * (event.clientX - drag.x) / drag.scale);
  });
  grip.addEventListener('lostpointercapture', () => {
    if (drag && panel.offsetWidth && workspace.style.getPropertyValue(property)) persist(panel.offsetWidth);
    drag = undefined;
    grip.classList.remove('resizing');
  });
  grip.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    persist(setWidth(panel.offsetWidth + direction * (event.key === 'ArrowLeft' ? -16 : 16)));
  });
}

compactView.addEventListener('change',updateSidePanels);
$('close-now').onclick = () => {
  $('toggle-now').click();
  $('toggle-now').focus();
};
updateSidePanels();

$('playlist-pin').onclick = () => {
  const list = activePlaylist();
  if (!list) return;
  if (pinnedPlaylists.has(list.id)) pinnedPlaylists.delete(list.id);
  else pinnedPlaylists.add(list.id);
  save('pinned-playlists',[...pinnedPlaylists]);
  render();
};

function resumeDetail(track) {
  return track.artist + ' · ' + formatTime(lastPosition.seconds);
}

const trackWindow = createTrackWindow($('tracks'),document.querySelector('.collection'));
let visibleCollection;
const collectionSearch = $('collection-search');
const collectionSearchToggle = $('collection-search-toggle');
function setCollectionSearch(open) {
  collectionSearch.hidden = !open;
  collectionSearchToggle.setAttribute('aria-expanded',String(open));
  const label = t(open ? 'Fermer la recherche dans cette collection' : 'Rechercher dans cette collection');
  collectionSearchToggle.setAttribute('aria-label',label);
  collectionSearchToggle.title = label;
  if (!open) collectionSearch.value = '';
}
collectionSearchToggle.onclick = () => {
  setCollectionSearch(collectionSearch.hidden);
  if (!collectionSearch.hidden) collectionSearch.focus();
  render();
};
collectionSearch.oninput = render;
collectionSearch.onkeydown = event => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  setCollectionSearch(false);
  collectionSearchToggle.focus();
  render();
};
setCollectionSearch(false);
function render() {
  window.spicifyNavigation?.record();
  if (view !== 'mix') selectedMix = null;
  const searching = Boolean($('search').value.trim());
  const groupView = !searching && ['albums','artists'].includes(view);
  const groupList = groupView && !groupSelection;
  const rows = available();
  const list = searching ? null : activePlaylist();
  const pinned = pinnedPlaylists.has(list?.id);
  $('playlist-pin').textContent = pinned ? t('Désépingler de l’accueil') : t('Épingler à l’accueil');
  $('playlist-pin').setAttribute('aria-pressed',String(pinned));
  const manualCollection = list?.id || (!searching && view === 'favorites' ? 'favorites' : null);
  if (displayedPlaylistId !== manualCollection) {
    playlistSort = 'default';
    setCollectionSearch(false);
  }
  $('collection-search-tools').hidden = !manualCollection;
  $('collection-date-heading').hidden = !manualCollection;
  document.querySelector('.collection').classList.toggle('has-collection-dates',Boolean(manualCollection));
  const terms = normalize(collectionSearch.value.trim()).split(/\s+/).filter(Boolean);
  displayedPlaylistId = manualCollection;
  const sort = manualCollection ? playlistSort : settings.sort;
  $('sort').value = sort;
  const order = list?.ids || (view === 'favorites' ? favoriteIds() : []);
  const canReorder = Boolean(manualCollection && !terms.length && sort === 'default' && rows.length > 1);
  const persistOrder = list
    ? ids => savePlaylist(list,list.name,ids)
    : ids => { favoriteOrder = ids; save('favorites-order',ids); render(); };
  window.dispatchEvent(new CustomEvent('spicify:playlist-render', {detail:list}));
  $('playlist-reorder-hint').hidden = !manualCollection || Boolean(terms.length) || rows.length < 2;
  $('playlist-reorder-hint').textContent = canReorder
    ? (uiLanguage==='en'?'Drag ⠿ or use Alt + ↑ / ↓ on the handle.':'Fais glisser ⠿ ou utilise Alt + ↑ / ↓ sur la poignée.')
    : t('Choisis « Ordre de la collection » pour déplacer les titres.');
  $('rename-list').hidden = $('delete-list').hidden = !list;
  const orderedBy = ids => {
    const positions = new Map(ids.map((id,index)=>[id,index]));
    rows.sort((a,b)=>(positions.get(a.id)??-1)-(positions.get(b.id)??-1));
  };
  if (manualCollection) orderedBy(order);
  if (!searching && selectedMix) orderedBy(selectedMix.ids);
  else if (sort !== 'default') rows.sort((a,b) => sort === 'duration' ? (a.duration || 0)-(b.duration || 0) : String(a[sort] || '').localeCompare(String(b[sort] || ''), 'fr'));
  if(!searching && view==='history') orderedBy(history);
  renderHome();
  $('collection-title').textContent = searching ? t('Résultats de recherche') : groupView ? (groupSelection?.name || t(view === 'albums' ? 'Albums' : 'Artistes')) : selectedMix?.title || views[view] || list?.name || t('Historique');
  $('count').textContent = rows.length + (uiLanguage === 'en' ? (rows.length === 1 ? ' song' : ' songs') : (rows.length === 1 ? ' titre' : ' titres'));
  if(manualCollection){
    const durations=rows.map(track=>track.duration).filter(value=>Number.isFinite(value)&&value>0);
    const seconds=Math.round(durations.reduce((sum,value)=>sum+value,0));
    const hours=Math.floor(seconds/3600), minutes=Math.floor(seconds/60)%60;
    const text=[hours?hours+' h':'',minutes?minutes+' min':'',seconds%60||!hours&&!minutes?seconds%60+' s':''].filter(Boolean).join(' ');
    $('count').textContent+=' · '+(!durations.length&&rows.length?'—':(durations.length<rows.length?'≥ ':'')+text);
  }
  const filteredRows = terms.length ? rows.filter(track => {
    const text = normalize([track.title,track.artist,track.album].filter(Boolean).join(' '));
    return terms.every(term => text.includes(term));
  }) : rows;
  $('collection-search-count').textContent = terms.length ? filteredRows.length + ' / ' + rows.length : '';
  $('play-mix').hidden = searching || !selectedMix;
  $('save-mix').hidden = searching || !selectedMix?.ids.length;
  $('play-mix').disabled = !rows.length;
  $('play').disabled = !current && !rows.length;
  updatePlayingFavorites(tracks().find(track => track.id === current));
  window.dispatchEvent(new Event('spicify:mini-update'));
  for (const button of document.querySelectorAll('[data-view]')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }
  window.dispatchEvent(new CustomEvent('spicify:premium-render',{detail:{searching,groupView,groupList}}));
  const collection = searching ? 'query:'+$('search').value.trim() : selectedMix || view+':'+(groupSelection?.name||'')+':'+terms.join(' ');
  const resetScroll = visibleCollection!==collection;
  visibleCollection=collection;
  const showRows = !(groupList || ['home','intelligence'].includes(view)&&!searching);
  trackWindow.update(showRows ? filteredRows.length : 0,index=>makeTrackRow(filteredRows[index],index,list,manualCollection,canReorder,order,persistOrder),resetScroll);
  if (!filteredRows.length && !groupList) {
    const message = searching || terms.length ? t('Aucun résultat.') : {
      home: t('Aucun morceau dans le catalogue.'),
      all: t('Aucun morceau dans le catalogue.'),
      favorites: t('Touche le cœur à côté d’un titre pour le retrouver ici.'),
      local: t('Aucun morceau enregistré sur cet appareil.'),
      online: t('Aucun titre en ligne pour le moment.'),
    }[view] || t('Aucun titre dans cette collection.');
    $('tracks').append(element('li', 'empty', message));
  }
}

function makeTrackRow(track,index,list,manualCollection,canReorder,order,persistOrder) {
    const row = element('li', 'track-row', '');
    row.dataset.trackId=track.id;
    const number = element('span', 'track-number', String(index + 1));
  if(view==='albums'&&!$('search').value.trim()&&Number(track.trackNumber)>0){
    number.textContent=String(track.trackNumber);
    if(Number(track.discNumber)>0)number.title=(uiLanguage==='en'?'Disc ':'Disque ')+track.discNumber;
  }
    const play = element('button', 'track-main', '');
    const icon = element('span', 'track-icon', track.id === current ? '▶' : '♪');
    icon.setAttribute('aria-hidden', 'true');
    if (track.artwork) { const img = new Image(); img.src = track.artwork; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; icon.replaceChildren(img); }
    const copy = element('span', 'track-copy', '');
    copy.append(element('span', 'track-title', track.title), element('span', 'track-meta', track.artist));
    if(selectedMix?.radio?.[track.id])copy.append(element('span','track-meta radio-reason',selectedMix.radio[track.id]));
    play.append(icon, copy);
    play.onclick = () => playTrack(track);
    if (track.id === current) play.setAttribute('aria-current', 'true');
    const actions = element('span', 'track-actions', '');
    const like = element('button','favorite-button','');
    configureFavoriteButton(like,track);
    actions.append(like);

    const queued = element('button','','≡'); queued.title = t('Ajouter à la file d’attente'); queued.setAttribute('aria-label',queued.title); queued.onclick = () => { if(queue.includes(track.id)){notice('Ce titre est déjà dans la file.');return;} queue.push(track.id); notice(track.title + ' · ' + t('Ajouté à la file d’attente')); renderQueue(); }; actions.append(queued);
    const add = element('button','','＋');
    add.title = t('Ajouter à une playlist');
    add.setAttribute('aria-label',add.title);
    add.onclick = () => choosePlaylist(track);
    actions.append(add);
    if (list) {
      const remove = element('button','','−');
      remove.title = t('Retirer de la playlist');
      remove.onclick = async () => {
        try { await savePlaylist(list,list.name,list.ids.filter(id=>id!==track.id)); notice(t('Titre retiré de ') + list.name); }
        catch(error) { notice(error.message); }
      };
      actions.append(remove);
    }
    if(!track.local){
      const saved=personal.some(item=>item.id==='offline-'+track.id&&item.size>0);
      const dl=element('button','',saved?'✓':'↓');
      dl.title=t(saved?'Disponible hors ligne.':'Enregistrer hors ligne');dl.setAttribute('aria-label',dl.title);
      dl.disabled=saved;
      dl.onclick=async()=>{
        dl.disabled=true;
        try{await downloadTrack(track);}catch{notice(t('Téléchargement impossible.'));}
        finally{dl.disabled=false;}
      };
      actions.append(dl);
    }

    const saveFile=element('button','','↓');saveFile.type='button';
    saveFile.title=t('Télécharger le son');saveFile.setAttribute('aria-label',saveFile.title);
    saveFile.onclick=()=>downloadAudioFile(track,saveFile);actions.append(saveFile);

    if (track.local) {
      const remove = element('button', '', '×');
      remove.setAttribute('aria-label', 'Retirer ' + track.title);
      remove.onclick = () => removeTrack(track);
      actions.append(remove);
    }
    const album = element('span', 'track-source', track.album || '—');
    if (track.album) album.title = track.album;
    row.append(number, play, album);
    if (manualCollection) {
      const stamp = list ? list.addedDates?.[track.id] : favoriteDates[track.id];
      const known = Number.isFinite(Date.parse(stamp));
      const date = element(known ? 'time' : 'span', 'track-added', known ? collectionDateFormat.format(new Date(stamp)) : '—');
      if (known) date.dateTime = stamp;
      date.title = known ? date.textContent : t('Date inconnue');
      row.append(date);
    }
    row.append(actions);
    if (canReorder) {
      window.dispatchEvent(new CustomEvent('spicify:playlist-row', {detail:{row,list,track,order,persistOrder}}));
    }
    return row;
}

function updateNow(track) {
  updateStageArtwork(track);
  $('playing').textContent = $('now-title').textContent = track?.title || t('Choisis un morceau');
  $('artist').textContent = track?.artist || '';
  const cover = document.querySelector('.now .cover');
  cover.src = track?.artwork || './spicify-black-512.png';
  $('now-artist').textContent = track?.artist || '';
  $('now-album').textContent = track?.album || '';
  $('now-album').hidden = !track?.album;
  $('now-title').hidden = $('now-artist').hidden = cover.hidden = !track;
  const add = $('now-add-playlist');
  add.hidden = !track;
  add.onclick = track ? () => choosePlaylist(track) : null;
  updatePlayingFavorites(track);
  window.dispatchEvent(new CustomEvent('spicify:lyrics-track', {detail:track}));
  window.dispatchEvent(new Event('spicify:mini-update'));
  if (!spicifyIOS || !track) updateMediaMetadata(track);
}

const mediaSession=navigator.mediaSession;
function updateMediaMetadata(track){
  if(!mediaSession)return;
  mediaSession.metadata=track&&'MediaMetadata' in window
    ? new MediaMetadata({title:track.title,artist:track.artist,album:track.album||'',artwork:[{src:new URL(track.artwork||'./spicify-black-512.png',location.href).href}]})
    : null;
}
function bindMediaActions(){
  if(!mediaSession)return;
  // Use Safari's native media element controls for direct playback while the page is suspended.
  const nativeTransport=iosDirectAudio();
  const mediaActions={
    play:nativeTransport?null:()=>{if(current)resumePlayback();else $('play').click();},
    pause:nativeTransport?null:pausePlayback,
    previoustrack:()=>$('prev').click(),
    nexttrack:()=>$('next').click(),
    seekbackward:spicifyIOS?null:({seekOffset})=>seekFromSystem(audio.currentTime-(seekOffset||10)),
    seekforward:spicifyIOS?null:({seekOffset})=>seekFromSystem(audio.currentTime+(seekOffset||10)),
    seekto:({seekTime})=>seekFromSystem(seekTime),
    stop:()=>{pausePlayback();seekFromSystem(0);},
  };
  for(const [action,handler] of Object.entries(mediaActions)){
    try{mediaSession.setActionHandler(action,handler);}catch{}
  }
}
bindMediaActions();
function seekFromSystem(seconds){
  if(!Number.isFinite(audio.duration)||!Number.isFinite(seconds))return;
  discardPreload();stopFade();fadeAttempted=-1;
  audio.currentTime=Math.max(0,Math.min(seconds,audio.duration));
}
function playbackIsActive(){
  const context=soundEngine?.context;
  return !audio.paused&&!audio.ended&&!audio.error&&audio.readyState>=2&&(!context||context.state==='running')&&
    (!spicifyIOS||navigator.audioSession?.state!=='interrupted');
}
function pausePlayback(){
  audioRecovery.demand(false);
  resumeAttempt?.abort();resumeAttempt=null;
  if(pendingResume===playbackRequest){activeLoad?.abort();playbackRequest++;pendingResume=null;window.spicifyPlayer?.feedback();}
  discardPreload();stopFade();audio.pause();spareAudio.pause();updateControls();
}
async function resumePlayback(){
  if(!current)return false;
  const track=tracks().find(item=>item.id===current);
  if(failedLoad||!audio.getAttribute('src')||audio.error){if(track)return playTrack(track,audio.currentTime||0,{original:Boolean(failedLoad?.options.original)});return false;}
  audioRecovery.demand(true);
  const deck=audio;
  const request=playbackRequest;
  if(resumeAttempt)return false;
  const attempt=resumeAttempt=new AbortController();
  const signal=attempt.signal;
  if(!activeLoad||activeLoad.signal.aborted)activeLoad=new AbortController();
  soundEngine?.prepare();
  try{await playWithDeadline(deck,signal);if(request===playbackRequest&&!signal.aborted)updateControls();return request===playbackRequest&&!signal.aborted&&!deck.paused;}
  catch(error){if(request===playbackRequest&&!signal.aborted)playbackFailure(track,deck,activeLoad.signal,{},error);return false;}
  finally{if(resumeAttempt===attempt)resumeAttempt=null;}
}
function updateMediaSession(duration){
  if(!mediaSession)return;
  try{
    if(!iosDirectAudio())mediaSession.playbackState=current?(playbackIsActive()?'playing':'paused'):'none';
    if(duration>0&&audio.playbackRate>0)mediaSession.setPositionState?.({
      duration,playbackRate:audio.playbackRate,position:Math.max(0,Math.min(duration,audio.currentTime||0)),
    });
    else mediaSession.setPositionState?.();
  }catch{}
}
function formatTime(seconds) {
  const whole = Number.isFinite(seconds) ? Math.floor(seconds) : 0;
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
}
function updateControls() {
  const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
  updateMediaSession(duration);
  $('seek').disabled = !duration;
  $('seek').max = duration || 1;
  if(!window.spicifyPlayer?.seeking('seek'))$('seek').value = audio.currentTime;
  if(!window.spicifyPlayer?.seeking('seek'))$('seek').style.setProperty('--seek-progress',(duration ? Math.min(100,audio.currentTime / duration * 100) : 0) + '%');
  if(!window.spicifyPlayer?.seeking('seek'))$('elapsed').textContent = formatTime(audio.currentTime);
  $('duration').textContent = formatTime(duration);
  if(!window.spicifyPlayer)$('play').textContent = audio.paused ? '▶' : 'Ⅱ';
  $('play').setAttribute('aria-label', audio.paused ? t('Lecture') : t('Pause'));
  $('stage-play').dataset.playing = String(!audio.paused);
  $('stage-play').setAttribute('aria-label', $('play').getAttribute('aria-label'));
  $('stage-play').disabled = $('play').disabled;
  window.dispatchEvent(new Event('spicify:mini-update'));
  $('stage-seek').disabled = $('seek').disabled;
  $('stage-seek').max = $('seek').max;
  if(!window.spicifyPlayer?.seeking('stage-seek')){
    $('stage-seek').value = audio.currentTime;
    $('stage-time').textContent = formatTime(audio.currentTime) + ' / ' + $('duration').textContent;
  }
}
for (const deck of [audio, spareAudio]) {
  for (const event of ['play','playing','waiting','stalled','pause','timeupdate','durationchange','emptied','ended','error']) {
    deck.addEventListener(event, () => { if (deck === audio) updateControls(); });
  }
}
for (const id of ['seek','stage-seek','lyrics-seek']) $(id).oninput = () => {
  if(window.spicifyPlayer)return;
  stopFade();
  audio.currentTime = Number($(id).value);
  fadeAttempted = -1;
};
$('play').onclick = () => {
  if((resumeAttempt||pendingResume===playbackRequest)&&(!audio.paused||document.querySelector('body > footer').dataset.playback==='loading')){pausePlayback();return;}
  if(failedLoad?.track.id===current){playTrack(failedLoad.track,failedLoad.position,failedLoad.options);return;}
  if (selectedMix && !selectedMix.ids.includes(current)) { playTrack(mixSelection()[0]); return; }
  const list = activePlaylist();
  if (list && !list.ids.includes(current)) {
    const visible = new Map(available().map(track => [track.id,track]));
    playTrack(list.ids.map(id => visible.get(id)).find(Boolean));
    return;
  }
  if (!current) { const saved = tracks().find(track => track.id === lastPosition?.id); playTrack(saved || available()[0], saved ? lastPosition.seconds : 0); return; }
  if(!audio.getAttribute('src')){
    const track=tracks().find(item=>item.id===current);
    if(track)playTrack(track);
    return;
  }
  if(audio.paused)resumePlayback();
  else pausePlayback();
};
for (const button of document.querySelectorAll('[data-view]')) button.onclick = () => {
  view = button.dataset.view;
  groupSelection = null;
  $('search').value = '';
  render();
};


let activeLoad, failedLoad, resumeAttempt;
async function playTrack(track, resumeAt = 0, options = {}) {
  if (!track) return;
  discardPreload();
  const list = $('search').value.trim() ? null : activePlaylist();
  const playlistId = options.playlistId ?? (list?.ids.includes(track.id) ? list.id : null);
  window.dispatchEvent(new Event('spicify:prepare-audio'));
  stopFade();
  const request = ++playbackRequest;
  resumeAttempt?.abort();resumeAttempt=null;
  activeLoad?.abort();
  const controller = activeLoad = new AbortController();
  const {signal} = controller;
  const deck = audio;
  failedLoad = null;
  window.spicifyPlayer?.feedback('loading',track);
  window.dispatchEvent(new Event('spicify:before-track-change'));
  // Assign the next stream directly on iOS so Now Playing keeps its media element.
  if(!(iosDirectAudio()&&!track.local&&track.url))clearDeck(deck);
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = null;
  current = track.id;
  pendingResume = request;
  audioRecovery.select(options.recovery,options.paused);
  try {
    const source = track.local ? (await storage('readonly', store => store.get(track.id)))?.file : null;
    const ticket=!options.forceProxy&&directAvailable(track)?await directLink(track,signal,options.refreshDirect):null;
    if (signal.aborted||request !== playbackRequest) return;
    if (track.local && !source) throw new Error('Fichier introuvable');
    objectUrl = source ? URL.createObjectURL(source) : null;
    notice('');
    assignDeckSource(deck,track,objectUrl, options.original||ticket?'original':playbackEncoding(track),ticket);
    if(spicifyIOS)updateMediaMetadata(track);
    requestAnimationFrame(()=>{
      if(signal.aborted||request!==playbackRequest)return;
      updateNow(track);render();
    });
    if (resumeAt > 0) deck.addEventListener('loadedmetadata', () => {
      if (resumeAt < deck.duration) deck.currentTime = resumeAt;
      pendingResume = null;
    }, {once:true,signal});
    deck.addEventListener('error',()=>{
      if(request===playbackRequest&&!failedLoad&&deck.error)playbackFailure(track,deck,signal,{...options,resumeAt},deck.error);
    },{once:true,signal});
    if(options.paused){deck.pause();if(!resumeAt)pendingResume=null;window.spicifyPlayer?.feedback();updateControls();return true;}
    await playWithDeadline(deck,signal);
    if (request !== playbackRequest) return;
    if(!resumeAt)pendingResume=null;
    updateControls();
    window.spicifyPlayer?.feedback();
    playbackPlaylistId = playlistId;
    if(!options.recovery)recordPlay(track);
    else window.dispatchEvent(new CustomEvent('spicify:play-start',{detail:{...track,recovered:true}}));
    rememberPosition();
    if (view === 'home') renderHome();
    return true;
  } catch (error) {
    if (signal.aborted || request !== playbackRequest || error.name === 'AbortError') return;
    if(!failedLoad)playbackFailure(track,deck,signal,{...options,resumeAt},error);
    return false;
  }
}
function playWithDeadline(deck,signal) {
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>finish(new DOMException('Délai de lecture','TimeoutError')),18000);
    const abort=()=>finish(new DOMException('Lecture remplacée','AbortError'));
    function finish(error){
      clearTimeout(timer);
      signal.removeEventListener('abort',abort);
      if(error)reject(error);else resolve();
    }
    if(signal.aborted){abort();return;}
    signal.addEventListener('abort',abort,{once:true});
    deck.play().then(()=>finish(),finish);
  });
}
function playbackFailure(track,deck,signal,options,error) {
  if(signal.aborted||!track)return;
  const ticket=deckDirect.get(deck);
  if(ticket&&error?.name!=='NotAllowedError'){
    const refresh=!options.refreshDirect&&ticket.expiresAt<Date.now()+30_000;
    if(!refresh)mediaNetwork.fallbacks++;
    playTrack(track,deck.currentTime||options.resumeAt||0,{...options,recovery:true,original:true,
      refreshDirect:refresh,forceProxy:!refresh,paused:options.paused||!audioRecovery.wantsPlayback()});
    return;
  }
  const media=deck.error;
  if(media?.code===3&&!options.original&&audioRecovery.recover('decode'))return;
  const variant=deckTrack.get(deck)?.playbackEncoding;
  if(!track.local&&variant&&variant!=='original'&&!options.original&&error?.name!=='NotAllowedError'){
    playTrack(track,deck.currentTime||0,{...options,original:true,recovery:true});
    return;
  }
  audioRecovery.failed(error,media?.code);
  const failure=failedLoad={track,options,position:deck.currentTime||0};
  pendingResume=null;
  deck.pause();
  window.spicifyPlayer?.failure(failure,signal,{
    code:media?.code||error?.code,name:error?.name,source:track.local?'fichier local':track.url,
    readiness:deck.readyState,network:deck.networkState,variant,
  });
}

function recordPlay(track) {
  if (playbackPlaylistId) {
    recentPlaylists = [playbackPlaylistId,...recentPlaylists.filter(id=>id!==playbackPlaylistId)].slice(0,8);
    save('recent-playlists',recentPlaylists);
  }
  window.dispatchEvent(new CustomEvent('spicify:play-start', {detail:track}));
  history = [track.id,...history.filter(id=>id!==track.id)].slice(0,200);
  save('history',history);
  if (!track.local && window.privateApiReady && !window.spicifyConnectActive) {
    listeningCounts.set(track.id,(listeningCounts.get(track.id) || 0) + 1);
    api('/api/history/'+encodeURIComponent(track.id),{method:'POST'}).catch(e=>notice(e.message));
  } else {
    deviceCounts[track.id] = (deviceCounts[track.id] || 0) + 1;
    save('device-listens',deviceCounts);
  }
}

async function removeTrack(track) {
  if (transition?.target.track.id === track.id || current === track.id) stopFade();
  try {
    await storage('readwrite', store => store.delete(track.id));
    personal = personal.filter(item => item.id !== track.id);
    if (current === track.id) {
      window.dispatchEvent(new Event('spicify:before-track-change'));
      playbackRequest++;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = null;
      current = null;
      updateNow(null);
    }
    render();
  } catch { notice('Impossible de retirer ce morceau.'); }
}

$('files').addEventListener('change', async event => {
  const picker = event.target;
  const files = [...picker.files];
  picker.value = '';
  picker.disabled = true;
  let added = 0, failed = 0;
  try {
    if (files.length) notice('Import des morceaux…');
    await navigator.storage?.persist?.().catch(() => false);
    for (const file of files) {
      if (!file.type.startsWith('audio/') && !/\.(mp3|m4a|wav|aac|ogg|flac)$/i.test(file.name)) { failed++; continue; }
      const name = file.name.replace(/\.[^.]+$/, '');
      const separator = name.lastIndexOf(' - ');
      const track = {
        id: 'local-' + file.name + '-' + file.size + '-' + file.lastModified,
        filename: file.name,
        title: separator > 0 ? name.slice(0, separator) : name,
        artist: separator > 0 ? name.slice(separator + 3) : 'Artiste inconnu',
        addedAt: new Date().toISOString().replace('T',' ').slice(0,19),
        local: true,
      };
      if (personal.some(item => item.id === track.id)) continue;
      try {
        await storage('readwrite', store => store.put({ ...track, file }));
        personal = [...personal,track];
        added++;
      } catch { failed++; }
    }
    notice(added + ' morceau(x) ajouté(s).' + (failed ? ' ' + failed + ' fichier(s) non importé(s). Vérifie le format et l’espace libre.' : ''));
    if(added)window.spicifyDesktop?.notify('import',{title:'Importation terminée',body:added+' morceau(x) ajouté(s).'});
    render();
  } finally { picker.disabled = false; }
});

function mixSelection() {
  const byId = new Map(available().filter(track => navigator.onLine || track.local).map(track => [track.id,track]));
  return selectedMix.ids.map(id => byId.get(id)).filter(Boolean);
}
function startMix() {
  const first = mixSelection()[0];
  if (first) playTrack(first);
}
$('play-mix').onclick = startMix;
function nextTarget(direction, automatic) {
  if (selectedMix?.surprise) {
    const list = mixSelection();
    const position = list.findIndex(track => track.id === current);
    const track = list[position < 0 ? 0 : position + direction];
    if (track) return {track};
    if (list.length && settings.repeat === 'all') return {track:list[direction > 0 ? 0 : list.length - 1]};
    return;
  }
  if (direction > 0) {
    for (const id of queue) {
      const track = tracks().find(item => item.id === id);
      if (track && (navigator.onLine || track.local)) return {track, queued:true};
    }
  }
  if(selectedMix?.radio){
    const list=mixSelection();
    const index=list.findIndex(track=>track.id===current);
    const next=list[index<0?0:index+direction];
    if(next)return {track:next};
    if(settings.repeat==='all'&&list.length)return {track:list[direction>0?0:list.length-1]};
    return;
  }
  const pool = navigator.onLine ? tracks() : personal;
  if(automatic&&direction>0&&settings.intelligentDj&&!selectedMix){const choice=window.spicifyIntelligence?.djNext(pool,current);if(choice)return {track:choice};}
  const sourcePlaylist=automatic&&playlists.find(list=>list.id===playbackPlaylistId&&list.ids.includes(current));
  const playlist=sourcePlaylist||activePlaylist();
  const byId=sourcePlaylist?new Map(pool.map(track=>[track.id,track])):null;
  const selection=sourcePlaylist?sourcePlaylist.ids.map(id=>byId.get(id)).filter(Boolean):available().filter(track=>navigator.onLine||track.local);
  if (!sourcePlaylist&&playlist&&playlistSort==='default'){
    const order=new Map(playlist.ids.map((id,index)=>[id,index]));
    selection.sort((a,b)=>order.get(a.id)-order.get(b.id));
  }
  const list = selectedMix ? mixSelection() : selection.some(track => track.id === current) || !current ? selection : pool;
  if (!list.length) return;
  const position = list.findIndex(track => track.id === current);
  if (automatic && position === list.length - 1 && settings.repeat !== 'all' && !settings.shuffle) return;
  if(settings.shuffle && direction===1 && list.length>1){const others=list.filter(t=>t.id!==current);return {track:others[Math.floor(Math.random()*others.length)]};}
  return {track:list[position < 0 ? 0 : (position + direction + list.length) % list.length]};
}
function consumeQueued(target) {
  if (!target.queued) return;
  const index = queue.indexOf(target.track.id);
  if (index >= 0) queue.splice(index,1);
  renderQueue();
}
function clearDeck(deck) {
  setDeckTrack(deck,null);
  deck.pause();
  deck.removeAttribute('src');
  deck.removeAttribute('crossorigin');
  deckDirect.delete(deck);
  deck.load();
}
let preparedNext, nextDecision;
function discardPreload() {
  if (!preparedNext) return;
  const {deck,url,controller} = preparedNext;
  preparedNext=null;
  controller.abort();
  clearDeck(deck);
  if(url) URL.revokeObjectURL(url);
}
function stableNextTarget(){
  const key=JSON.stringify([playbackRequest,queue,view,groupSelection?.id||groupSelection?.name,selectedMix?.title,
    $('search').value,playbackPlaylistId,playlistSort,settings.sort,settings.shuffle,settings.repeat,settings.intelligentDj]);
  const library=tracks();
  if(nextDecision?.key!==key||nextDecision.library!==library)nextDecision={key,library,target:nextTarget(1,true)};
  const target=nextDecision.target;
  const availableTrack=target&&library.find(track=>track.id===target.track.id);
  if(target&&availableTrack&&availableTrack.url===target.track.url&&(navigator.onLine||availableTrack.local))return target;
  if(target)nextDecision=null;
  return target?null:target;
}
function transitionDuration(target){
  if(!target||audioDirectMode()||window.spicifySleepAtTrackEnd?.()||window.spicifySleepFading?.())return 0;
  if(settings.albumNoCrossfade&&settings.crossfade){
    const from=deckTrack.get(audio),to=target.track;
    if(from?.album&&from.album===to.album&&
       (from.albumId&&to.albumId?from.albumId===to.albumId:(from.albumArtist||from.artist)===(to.albumArtist||to.artist)))return 0;
  }
  return Math.max(0,Math.min(12,Number(settings.crossfade)||0));
}
function mayPreload(track){
  if(document.hidden)return false;
  if(track.local)return true;
  const network=navigator.connection;
  if(!navigator.onLine||settings.networkProfile==='mobile'||network?.saveData||network?.type==='cellular'||
    ['slow-2g','2g','3g'].includes(network?.effectiveType)||
    (typeof network?.downlink==='number'&&network.downlink>0&&network.downlink<1.5))return false;
  const now=audio.currentTime;
  for(let i=0;i<audio.buffered.length;i++){
    if(audio.buffered.start(i)<=now&&audio.buffered.end(i)>=Math.min(now+3,audio.duration)-.15)return true;
  }
  return false;
}
async function prepareNextTrack() {
  if(window.spicifyJamFollowing?.()||audioDirectMode()||transition||audio.loop||!settings.autoplay||audio.paused||audio.seeking||!Number.isFinite(audio.duration))return;
  if(audio.duration-audio.currentTime>Math.max(12,(Number(settings.crossfade)||0)+4)){discardPreload();return;}
  if(!settings.gapless&&!settings.crossfade){discardPreload();return;}
  const target=stableNextTarget();
  if(!target||target.track.id===current||(!settings.gapless&&!transitionDuration(target))||!mayPreload(target.track)){discardPreload();return;}
  const encoding=directAvailable(target.track)?'original':playbackEncoding(target.track);
  if(preparedNext?.target.track.id===target.track.id&&preparedNext.encoding===encoding)return;
  discardPreload();
  const deck=spareAudio;
  const prepared={target,deck,encoding,url:null,controller:new AbortController()};
  preparedNext=prepared;
  const track=target.track;
  try {
    const file=track.local ? (await storage('readonly',store=>store.get(track.id)))?.file : null;
    const ticket=directAvailable(track)?await directLink(track,prepared.controller.signal):null;
    if (preparedNext!==prepared) return;
    if(track.local&&!file){discardPreload();return;}
    prepared.url=file?URL.createObjectURL(file):null;
    setDeckVolume(deck,settings.volume);
    deck.preload=ticket?'metadata':'auto';
    assignDeckSource(deck,track,prepared.url,prepared.encoding,ticket);
    deck.load();
  } catch { if(preparedNext===prepared) discardPreload(); }
}
async function playPreparedNext() {
  const expected=stableNextTarget();
  const prepared=preparedNext;
  if(transition){if(transition.started)finishFade(transition);return;}
  if(audioDirectMode()||!prepared||!expected||
     prepared.target.track.id!==expected.track.id||prepared.deck.readyState<(deckDirect.has(prepared.deck)?1:2)){step(1,true);return;}
  if(!settings.gapless&&!transitionDuration(expected)){step(1,true);return;}
  preparedNext=null;
  const list=playlists.find(list=>list.id===playbackPlaylistId)||activePlaylist();
  const fade={target:expected,incoming:prepared.deck,url:prepared.url,timer:null,
    playlistId:list?.ids.includes(expected.track.id)?list.id:null};
  transition=fade;
  fade.controller=new AbortController();
  try { await playWithDeadline(fade.incoming,fade.controller.signal); finishFade(fade); }
  catch { if(transition===fade) step(1,true); }
}
function stopFade() {
  if (!transition) return;
  const fade = transition;
  transition = null;
  fade.controller?.abort();
  clearInterval(fade.timer);
  clearDeck(fade.incoming);
  if (fade.url) URL.revokeObjectURL(fade.url);
  setDeckVolume(audio,settings.volume);
}
function finishFade(fade) {
  if (transition !== fade) return;
  window.dispatchEvent(new Event('spicify:before-track-change'));
  transition = null;
  clearInterval(fade.timer);
  const outgoing = audio;
  audio = fade.incoming;
  spareAudio = outgoing;
  playbackRequest++;
  activeLoad?.abort();
  failedLoad=null;
  window.spicifyPlayer?.feedback();
  current = fade.target.track.id;
  pendingResume=null;
  activeLoad=new AbortController();
  audioRecovery.select();
  audioRecovery.event(audio,'playing');
  const signal=activeLoad.signal;
  audio.addEventListener('error',()=>playbackFailure(fade.target.track,audio,signal,{},audio.error),{once:true,signal});
  setDeckVolume(audio,settings.volume);
  audio.loop = outgoing.loop;
  clearDeck(outgoing);
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = fade.url;
  consumeQueued(fade.target);
  updateNow(fade.target.track);
  updateControls();
  playbackPlaylistId = fade.playlistId;
  recordPlay(fade.target.track);
  rememberPosition();
  render();
}
async function tickFade() {
  if(window.spicifyJamFollowing?.()||audioDirectMode()||!settings.crossfade||!settings.autoplay||audio.loop||audio.paused||audio.seeking||
     transition||fadeAttempted===playbackRequest||!Number.isFinite(audio.duration))return;
  const left=audio.duration-audio.currentTime;
  if(left<=.1||left>Math.min(settings.crossfade,audio.duration/2))return;
  const target=stableNextTarget();
  const fadeLength=transitionDuration(target);
  if(!target||target.track.id===current||!fadeLength)return;
  const encoding=directAvailable(target.track)?'original':playbackEncoding(target.track);
  const prepared=preparedNext?.target.track.id===target.track.id&&preparedNext.encoding===encoding?preparedNext:null;
  if(!prepared&&(preparedNext||!mayPreload(target.track)))return;
  if(prepared&&prepared.deck.readyState<(deckDirect.has(prepared.deck)?1:2))return;
  preparedNext=null;
  fadeAttempted=playbackRequest;
  const list=playlists.find(list=>list.id===playbackPlaylistId)||activePlaylist();
  const playlistId = list?.ids.includes(target.track.id) ? list.id : null;
  const fade = {target, playlistId, incoming:spareAudio, url:prepared?.url||null, timer:null, started:false};
  transition = fade;
  fade.controller=new AbortController();
  try {
    const track = target.track;
    if(!prepared){
      const file=track.local?(await storage('readonly',store=>store.get(track.id)))?.file:null;
      if(transition!==fade)return;
      if(track.local&&!file)throw Error('Fichier introuvable');
      fade.url=file?URL.createObjectURL(file):null;
      const ticket=directAvailable(track)?await directLink(track,fade.controller.signal):null;
      if(transition!==fade)return;
      assignDeckSource(fade.incoming,track,fade.url,encoding,ticket);
    }
    setDeckVolume(fade.incoming,0);
    fade.incoming.loop = false;
    await playWithDeadline(fade.incoming,fade.controller.signal);
    if (transition !== fade) return;
    fade.started = true;
    const start = audio.currentTime;
    const length = Math.max(0.05, Math.min(fadeLength, audio.duration - start));
    fade.timer = setInterval(() => {
      if (audio.paused && !audio.ended) { stopFade(); return; }
      if (fade.incoming.ended || fade.incoming.error) { stopFade(); return; }
      const progress = Math.max(0, Math.min(1, (audio.currentTime - start) / length));
      const phase=progress*Math.PI/2;
      const out=Math.cos(phase),incoming=Math.sin(phase);
      const headroom=Math.max(1,out+incoming);
      setDeckVolume(audio,settings.volume*out/headroom);
      setDeckVolume(fade.incoming,settings.volume*incoming/headroom);
      if (progress === 1) finishFade(fade);
    }, 40);
  } catch {
    if(transition===fade){
      const ended=audio.ended;
      stopFade();
      if(ended&&audioRecovery.wantsPlayback())step(1,true);
    }
  }
}
function step(direction, automatic = false) {
  const target = automatic&&direction===1 ? stableNextTarget() : nextTarget(direction,automatic);
  if (!target) return;
  if(direction>0&&!automatic&&target.track.id!==current)window.dispatchEvent(new Event('spicify:skip-track'));
  consumeQueued(target);
  const list=automatic&&playlists.find(item=>item.id===playbackPlaylistId&&item.ids.includes(target.track.id));
  return playTrack(target.track,0,{playlistId:list?.id});
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)discardPreload();});
window.addEventListener('offline',()=>{if(preparedNext&&!preparedNext.target.track.local)discardPreload();});
navigator.connection?.addEventListener?.('change',()=>{if(preparedNext&&!mayPreload(preparedNext.target.track))discardPreload();});
$('prev').onclick = () => step(-1);
$('next').onclick = () => step(1);
for (const deck of [audio, spareAudio]) {
  deck.addEventListener('timeupdate', () => { if (deck === audio) { prepareNextTrack(); tickFade(); } });
  deck.addEventListener('ended', () => {
    if (deck !== audio || !deck.ended || !audioRecovery.wantsPlayback()) return;
    if (transition?.started) finishFade(transition);
    else if(!transition&&settings.autoplay&&!window.spicifyJamFollowing?.())playPreparedNext();
  });
}
$('search').oninput = render;
$('search').onkeydown = event => {
  if (event.key === 'Escape' && event.currentTarget.value) {
    event.currentTarget.value = '';
    render();
  }
};
let installPrompt;
function showInstallPanel(open) {
  $('guide').hidden = !open;
  document.querySelector('.workspace').classList.toggle('install-open', open);
  $('install').setAttribute('aria-expanded', String(open));
  if (open) $('close-guide').focus();
  else if (!$('install').hidden) $('install').focus();
}
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  $('confirm-install').hidden = false;
});
function hideInstallOptions() {
  $('install').hidden = true;
  $('settings-install').hidden = true;
  showInstallPanel(false);
}
window.addEventListener('appinstalled', hideInstallOptions);
if (new URLSearchParams(location.search).has('desktop') ||
    matchMedia('(display-mode: standalone)').matches || navigator.standalone) hideInstallOptions();
$('install').onclick = () => showInstallPanel($('guide').hidden);
$('close-guide').onclick = () => showInstallPanel(false);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('guide').hidden) showInstallPanel(false);
});
$('confirm-install').onclick = async () => {
  if (!installPrompt) return;
  const prompt = installPrompt;
  installPrompt = null;
  $('confirm-install').hidden = true;
  try { await prompt.prompt(); } catch {}
};
if (!window.spicifyDesktop && 'serviceWorker' in navigator) {
  const status=$('offline-install-status');
  status.hidden=false;
  status.textContent=t('Préparation de l’ouverture hors ligne…');
  navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{
    status.textContent=t('Spicify peut s’ouvrir hors ligne sur cet appareil.');
  }).catch(()=>{status.textContent=t('Le mode hors ligne est indisponible.');});
}

const localLibraryReady=db.then(connection => new Promise((resolve, reject) => {
  const request = connection.transaction('tracks').objectStore('tracks').openCursor();
  const saved = [];
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor) { resolve(saved); return; }
    const { file, ...track } = cursor.value;
    saved.push(track);
    cursor.continue();
  };
  request.onerror = () => reject(request.error);
})).then(saved => {
  const items = new Map(saved.map(track => [track.id, track]));
  for (const track of personal) items.set(track.id, track);
  personal = [...items.values()];
  render();
}).catch(() => notice('Le stockage des morceaux est indisponible sur cet appareil.'));
render();


function applySettings(){if(!transition)setDeckVolume(audio,settings.volume);audio.loop=(settings.repeat === 'one' || settings.repeat === true)&&!window.spicifySleepAtTrackEnd?.();if(!settings.autoplay || audio.loop){discardPreload();stopFade();}document.documentElement.dataset.theme=settings.theme;document.documentElement.dataset.motion=String(settings.motion);document.documentElement.style.setProperty('--accent',settings.accentEnabled ? settings.accent : 'var(--neutral-accent)');$('volume').value=$('settings-volume').value=settings.volume;$('autoplay').checked=settings.autoplay;$('accent').value=[...$('accent').options].some(option=>option.value===settings.accent)?settings.accent:'custom';$('accent').disabled=!settings.accentEnabled;$('accent-enabled').checked=settings.accentEnabled;for(const k of ['shuffle','repeat'])$(k).setAttribute('aria-pressed',String(settings[k]));$('repeat').title=settings.repeat==='all'?'Répéter la collection':audio.loop?'Répéter le titre':'Sans répétition';if(!window.spicifyPlayer)$('repeat').textContent=audio.loop?'↻¹':settings.repeat==='all'?'↻∞':'↻';window.spicifyPlayer?.controls();save('settings',settings);}
$('shuffle').onclick=()=>{settings.shuffle=!settings.shuffle;applySettings();};
$('repeat').onclick=()=>{settings.repeat=audio.loop?'all':settings.repeat==='all'?false:'one';applySettings();};
for(const k of ['volume','settings-volume'])$(k).oninput=()=>{settings.volume=Number($(k).value);applySettings();};
$('autoplay').onchange=()=>{settings.autoplay=$('autoplay').checked;applySettings();};$('accent-enabled').onchange=()=>{settings.accentEnabled=$('accent-enabled').checked;applySettings();};$('accent').onchange=()=>{settings.accent=$('accent').value;applySettings();};
$('settings').onclick=async()=>{$('settings-dialog').showModal();try{const e=await navigator.storage.estimate();$('storage-info').textContent='Stockage utilisé : '+Math.round(e.usage/1048576)+' Mo';}catch{$('storage-info').textContent='Estimation indisponible.';}};
$('close-settings').onclick=()=>$('settings-dialog').close();$('settings-install').onclick=()=>{$('settings-dialog').close();showInstallPanel(true);};
for (const dialog of [$('settings-dialog'),$('recap')]) {
  const outside = event => {
    const {left,top,right,bottom} = dialog.getBoundingClientRect();
    return event.target === dialog &&
      (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom);
  };
  let backdropPointer = null;
  dialog.addEventListener('pointerdown', event => {
    backdropPointer = event.button === 0 && outside(event) ? event.pointerId : null;
  });
  dialog.addEventListener('pointerup', event => {
    const close = event.pointerId === backdropPointer && outside(event);
    backdropPointer = null;
    if (close) dialog.close();
  });
  for (const event of ['pointercancel','close']) {
    dialog.addEventListener(event,() => { backdropPointer = null; });
  }
}
$('clear-history').onclick=async()=>{
  if (!confirm('Effacer l’historique et le récap d’écoute ?')) return;
  try {
    if (window.privateApiReady && !window.spicifyConnectActive) await api('/api/history',{method:'DELETE'});
    history=[];listeningCounts.clear();deviceCounts={};
    save('history',history);save('device-listens',deviceCounts);
    window.dispatchEvent(new Event('spicify:clear-history'));
    render();
  } catch (error) { notice(error.message); }
};
applySettings();renderPlaylists();


// Connexion privée et synchronisation avec le serveur personnel.
const api = async (url, options={}) => {
  const response = await fetch(url, {credentials:'same-origin', ...options, headers:{'Content-Type':'application/json','X-Spicify-Local':'1','X-Spicify-Profile':profileId, ...(options.headers||{})}});
  if (response.status === 401) throw new Error('Session expirée. Reconnecte-toi.');
  if (!response.ok) { let detail='Erreur serveur'; try { detail=(await response.json()).error || detail; } catch {} throw new Error(detail); }
  return response.status === 204 ? null : response.json();
};
function resolveCatalogueCopies(items){
  const verifiedCopies = {
    '8fd2750393f5fdea66c6d4f4':'e4df31edeaf31af778960271',
    'ec2bb1791d38a36618ee8da2':'58d4c94faa0c43dc239df18f',
    '8bc629fcfc3a0c0d5481a52a':'1e9fb9188b87ec4f64c8e471',
    '20617504729f2cae9ddd7033':'3f332a42816f2e92ef646eee',
  };
  const hidden=new Set();
  for(const item of items){
    const alias=verifiedCopies[item.id];
    if(!alias)continue;
    item.duplicateIds=[...new Set([...(item.duplicateIds||[]),alias])];
    hidden.add(alias);
  }
  if(hidden.size&&items===catalogue){catalogue=items.filter(track=>!hidden.has(track.id));items=catalogue;}
  const aliases=new Map(items.flatMap(track=>(track.duplicateIds||[]).map(id=>[id,track.id])));
  if(!aliases.size)return;
  const canonical=id=>aliases.get(id)||id;
  const unique=ids=>[...new Set(ids.map(canonical))];
  favorites=new Set(unique([...favorites]));favoriteOrder=unique(favoriteOrder);history=unique(history);
  const remapDates = dates => {
    const merged = {...dates};
    for (const [id,original] of aliases) {
      if (merged[id] && (!merged[original] || merged[id] < merged[original])) merged[original] = merged[id];
      delete merged[id];
    }
    return merged;
  };
  favoriteDates = remapDates(favoriteDates);
  for (const playlist of playlists) {
    playlist.ids = unique(playlist.ids);
    if (playlist.addedDates) playlist.addedDates = remapDates(playlist.addedDates);
  }
  if(lastPosition&&aliases.has(lastPosition.id))lastPosition={...lastPosition,id:canonical(lastPosition.id)};
}
async function loadPrivateLibrary() {
  const [serverTracks, state] = await Promise.all([api('/api/tracks'),api('/api/profile-state')]);
  catalogue = serverTracks;
  window.spicifyCatalogueReady=true;
  if(window.spicifyConnectActive){resolveCatalogueCopies(catalogue);renderPlaylists();render();return;}
  const {favorites:serverFavorites,playlists:serverPlaylists,history:serverHistory}=state;
  listeningCounts = new Map();
  for (const {track_id} of serverHistory) listeningCounts.set(track_id,(listeningCounts.get(track_id) || 0) + 1);
  favorites = new Set([...serverFavorites, ...[...favorites].filter(id=>id.startsWith('local-') || id.startsWith('offline-'))]);
  favoriteDates = Object.fromEntries([...favorites].map(id => [id,state.favoriteDates?.[id] || favoriteDates[id]]).filter(([,date]) => date));
  save('favorite-dates',favoriteDates);
  const previousLists = new Map(playlists.map(item => [item.id,item]));
  playlists = [...serverPlaylists.map(list => {
    const previousDates = previousLists.get(list.id)?.addedDates;
    list.addedDates = Object.fromEntries(list.ids.map(id => [id,list.addedDates?.[id] || previousDates?.[id]]).filter(([,date]) => date));
    return list;
  }), ...playlists.filter(item=>item.id.startsWith('playlist-'))];
  history = [...new Set([...serverHistory.map(item=>item.track_id), ...history.filter(id=>id.startsWith('local-') || id.startsWith('offline-'))])];
  resolveCatalogueCopies(catalogue);
  save('playlists',playlists); save('history',history); save('favorites',[...favorites]);
  renderPlaylists(); render();
}
function switchProfile(id) {
  try {
    localStorage.setItem(profileKey,id);
    location.reload();
  } catch { notice('Le navigateur ne peut pas mémoriser le profil.'); }
}
let publicCatalogueTag=null, catalogueRevision=0;
function applyPublicCatalogue(rows){
  catalogue=rows;
  resolveCatalogueCopies(catalogue);
  if(window.spicifyDesktop)save('desktop-catalogue',catalogue);
  window.dispatchEvent(new Event('spicify:catalogue-updated'));
  renderPlaylists();render();
}
function updatePublicCatalogueTrack(track){
  catalogueRevision++;
  publicCatalogueTag=null;
  const rows=[...catalogue.filter(item=>item.id!==track.id),track];
  rows.sort((a,b)=>a.artist.localeCompare(b.artist)||a.album.localeCompare(b.album)||a.title.localeCompare(b.title));
  applyPublicCatalogue(rows);
}
async function refreshPublicCatalogue(){
  const revision=++catalogueRevision;
  const response=await fetch('/api/tracks',{
    signal:AbortSignal.timeout(15000),
    headers:publicCatalogueTag?{'If-None-Match':publicCatalogueTag,'Cache-Control':'max-age=0'}:{}
  });
  if(response.status===304)return;
  if(!response.ok)throw Error('Catalogue indisponible.');
  const tag=response.headers.get('etag');
  if(tag&&tag===publicCatalogueTag)return;
  const rows=await response.json();
  if(revision!==catalogueRevision)return;
  publicCatalogueTag=tag;
  applyPublicCatalogue(rows);
}
function watchPublicCatalogue(){
  let pending=false;
  async function check(){
    if(pending||document.hidden||!navigator.onLine)return;
    pending=true;
    try{await refreshPublicCatalogue();}catch{}finally{pending=false;}
  }
  document.addEventListener('visibilitychange',check);
  window.addEventListener('online',check);
  setInterval(check,30000);
}
function refreshAfterScan(wasScanning) {
  if(!wasScanning)return;
  const heading=$('catalogue-progress');
  heading.textContent=uiLanguage==='en'?'Scanning your library…':'Analyse de la bibliothèque…';
  heading.hidden=false;
  let attempts=0;
  async function check() {
    try {
      const health=await api('/api/health');
      if(health.scanning&&++attempts<30){setTimeout(check,2000);return;}
      if(document.body.classList.contains('public-catalogue'))await refreshPublicCatalogue();
      else await loadPrivateLibrary();
    }catch(error){notice(error.message);}
    heading.hidden=true;
  }
  setTimeout(check,1200);
}
async function checkPrivateSession() {
  const selector = $('profile-select');
  const startup = $('login-error');
  delete startup.dataset.state;
  $('reconnect-entry').hidden=true;
  $('offline-entry').hidden=true;
  if(!navigator.onLine&&(window.spicifyDesktop||read('offline-allowed',false))){
    await localLibraryReady;
    if(personal.length){openOfflineLibrary();return;}
  }
  startup.textContent = uiLanguage==='en'?'Opening the library…':'Ouverture de la bibliothèque…';
  const slow = setTimeout(()=>{
    startup.textContent = uiLanguage==='en'?'Opening is taking a little longer…':'L’ouverture prend un peu plus de temps…';
  },4000);
  try {
    const health = await api('/api/health',{signal:AbortSignal.timeout(15000)});
    if (health.publicCatalogue || window.spicifyDesktop) {
      await refreshPublicCatalogue();
      window.spicifyCatalogueReady=true;
      if(window.spicifyDesktop)save('desktop-catalogue',catalogue);
      document.body.classList.add('public-catalogue','authenticated');
      save('offline-allowed',true);
      renderPlaylists();
      render();
      refreshAfterScan(health.scanning);
      if(health.libraryCloud)watchPublicCatalogue();
      window.dispatchEvent(new Event('spicify:desktop-catalogue'));
      return;
    }
    const profiles = await api('/api/profiles');
    if (!profiles.some(profile=>profile.id===profileId)) {
      switchProfile('principal');
      return;
    }
    selector.replaceChildren(...profiles.map(profile=>new Option(profile.name,profile.id)));
    selector.value = profileId;
    selector.onchange = () => switchProfile(selector.value);
    window.privateApiReady = true;
    try { await loadPrivateLibrary(); } catch(error) { window.privateApiReady=false; throw error; }
    document.body.classList.add('authenticated');
    save('offline-allowed',true);
    refreshAfterScan(health.scanning);
  } catch (error) {
    startup.dataset.state='error';
    startup.textContent = navigator.onLine?
      (uiLanguage==='en'?'The library did not respond. Try again in a moment.':'La bibliothèque ne répond pas. Réessaie dans un instant.'):
      (uiLanguage==='en'?'This device is offline. Check your connection.':'Cet appareil est hors ligne. Vérifie sa connexion.');
    $('reconnect-entry').hidden=false;
    if(window.spicifyDesktop){
      catalogue=read('desktop-catalogue',[]);
      startup.textContent='Connexion au catalogue indisponible.';
      $('reconnect-entry').hidden=false;
      $('offline-entry').hidden=false;
    }else if(read('offline-allowed',false))$('offline-entry').hidden=false;
  } finally { clearTimeout(slow); }
}
$('new-profile').onclick=async()=>{
  if (!window.privateApiReady) { notice('Démarre le serveur local pour créer un profil.'); return; }
  const name=prompt('Nom du nouveau profil')?.trim();
  if (!name) return;
  try {
    const profile=await api('/api/profiles',{method:'POST',body:JSON.stringify({name})});
    switchProfile(profile.id);
  } catch(error) { alert(error.message); }
};
$('reconnect-entry').onclick=()=>checkPrivateSession();
checkPrivateSession();
function openOfflineLibrary(){
  if(!window.spicifyDesktop)catalogue=[];
  view='local'; $('search').value='';groupSelection=null;
  document.body.classList.add('authenticated');
  window.dispatchEvent(new Event('spicify:offline-library'));
  renderPlaylists();render();
  window.dispatchEvent(new Event('spicify:desktop-catalogue'));
}
$('offline-entry').onclick=openOfflineLibrary;

const refreshLibraryButton=document.getElementById('refresh-library'); if(refreshLibraryButton) refreshLibraryButton.onclick=async()=>{refreshLibraryButton.disabled=true;try{await api('/api/library/scan',{method:'POST'});await loadPrivateLibrary();notice('Bibliothèque actualisée.');}catch(e){notice(e.message);}finally{refreshLibraryButton.disabled=false;}};

function choosePlaylist(track) {
  const dialog = $('playlist-destination');
  const choices = $('playlist-destination-list');
  const status = $('playlist-destination-status');
  const create = $('playlist-destination-new');
  $('playlist-destination-track').textContent = track.title;
  choices.replaceChildren();
  status.textContent = '';
  create.disabled = false;
  const compatible = playlists.filter(list => list.id.startsWith('playlist-') || (!track.local && window.privateApiReady));
  for (const list of compatible) {
    const button = element('button','playlist-choice','');
    button.type = 'button';
    const image = element('img','','');
    image.src = playlistCover(list);
    image.alt = '';
    button.append(image,element('span','',list.name));
    const included = list.ids.includes(track.id);
    button.disabled = included;
    if (included) button.append(element('small','',t('Déjà ajouté')));
    button.onclick = async () => {
      const buttons = [...choices.querySelectorAll('button')].filter(item=>!item.disabled);
      for (const item of [...buttons,create]) item.disabled = true;
      status.textContent = '';
      try {
        await savePlaylist(list,list.name,[...list.ids,track.id]);
        dialog.close();
        notice(t('Ajouté à ') + list.name);
      } catch (error) {
        status.textContent = error.message;
        for (const item of [...buttons,create]) item.disabled = false;
      }
    };
    choices.append(button);
  }
  create.onclick = () => {
    dialog.close();
    window.dispatchEvent(new CustomEvent('spicify:create-playlist-for-track',{detail:track.id}));
  };
  dialog.showModal();
}
async function savePlaylist(list, name, ids) {
  let addedDates = collectionDates(ids,list.addedDates,list.ids);
  if (!list.id.startsWith('playlist-')) {
    if (!window.privateApiReady) throw new Error('Démarre le serveur local pour modifier cette playlist.');
    if (ids.length > 500) throw new Error('Une playlist peut contenir jusqu’à 500 titres.');
    const updated = await api('/api/playlists/' + encodeURIComponent(list.id), {method:'PUT',body:JSON.stringify({name,ids})});
    if (updated.addedDates) addedDates = {...addedDates,...updated.addedDates};
  }
  Object.assign(list,{name,ids,addedDates});
  save('playlists',playlists);
  renderPlaylists();
  render();
}
$('surprise').onclick = () => {
  const library = (navigator.onLine ? tracks() : personal);
  const candidates = library.filter(track => track.id !== current);
  if (!candidates.length && !library.length) { notice('Ajoute des morceaux pour lancer une surprise.'); return; }
  const recency = track => { const index = history.indexOf(track.id); return index < 0 ? Infinity : index; };
  candidates.sort((a,b) => recency(a) === recency(b) ? 0 : recency(a) > recency(b) ? -1 : 1);
  const pool = candidates.slice(0,12);
  const first = pool[Math.floor(Math.random() * pool.length)] || library[0];
  const artist = normalize(first.artist);
  const album = normalize(first.album || '');
  const affinity = track => {
    const sameArtist = artist && artist !== 'artiste inconnu' && normalize(track.artist) === artist;
    if (sameArtist && album && normalize(track.album || '') === album) return 2;
    return sameArtist ? 1 : 0;
  };
  const following = library.filter(track => track.id !== first.id);
  following.sort((a,b) => affinity(b) - affinity(a) || candidates.indexOf(a) - candidates.indexOf(b));
  const ids = [first.id,...following.slice(0,19).map(track=>track.id)];
  selectedMix = {title:'Surprise',ids,surprise:true};
  view='mix';
  $('search').value='';
  render();
  playTrack(first);
};
$('rename-list').onclick = async () => {
  const list = activePlaylist();
  const name = prompt(t('Nom de la playlist'),list.name)?.trim();
  if (!name) return;
  try { await savePlaylist(list,name.slice(0,80),list.ids); } catch(error) { notice(error.message); }
};
$('delete-list').onclick = async () => {
  const list = activePlaylist();
  if (!confirm('Supprimer la playlist « ' + list.name + ' » ?')) return;
  try {
    if (window.privateApiReady && !list.id.startsWith('playlist-')) await api('/api/playlists/' + encodeURIComponent(list.id),{method:'DELETE'});
    playlists = playlists.filter(item=>item.id!==list.id);
    save('playlists',playlists);view='all';renderPlaylists();render();
  } catch(error) { notice(error.message); }
};
function renderQueue() {
  if(preparedNext&&stableNextTarget()?.track.id!==preparedNext.target.track.id)discardPreload();
  $('queue-items').replaceChildren();
  if (!queue.length) $('queue-items').append(element('li','queue-item',t('La file est vide.')));
  for(const [index,id] of queue.entries()) {
    const row=element('li','queue-item',tracks().find(track=>track.id===id)?.title || t('Titre indisponible'));
    const button = element('button','','×');
    button.setAttribute('aria-label',t('Retirer de la file'));
    button.onclick = () => { queue.splice(index,1); renderQueue(); notice(t('Titre retiré de la file d’attente')); };
    row.append(' ',button);
    $('queue-items').append(row);
  }
  window.dispatchEvent(new Event('spicify:queue-update'));
}
$('queue-open').onclick=()=>{renderQueue();$('queue-dialog').showModal();};
$('queue-close').onclick=()=>$('queue-dialog').close();
const taskbarBridge = new URLSearchParams(location.search).has('desktop') && window.chrome?.webview;
if (taskbarBridge) {
  function currentTaskbarTrack() { return tracks().find(track => track.id === current); }
  let previousState;
  function publishTaskbarState() {
    const track = currentTaskbarTrack();
    const state = 'taskbar:' + (track ? 1 : 0) + (audio.paused ? 0 : 1) +
      (track && favorites.has(track.id) ? 1 : 0);
    if (state !== previousState) {
      previousState = state;
      taskbarBridge.postMessage(state);
    }
  }
  window.addEventListener('spicify:mini-update',publishTaskbarState);
  taskbarBridge.addEventListener('message',event => {
    switch (event.data) {
      case 'taskbar-prev': $('prev').click(); break;
      case 'taskbar-play': $('play').click(); break;
      case 'taskbar-next': $('next').click(); break;
      case 'taskbar-favorite': {
        const track = currentTaskbarTrack();
        if (track) toggleFavorite(track);
        break;
      }
    }
  });
  publishTaskbarState();
}
const stage = $('player-stage');
let paletteRequest = 0;
const artworkColors = new Map();
function artworkColor(src) {
  if (!src) return Promise.resolve(null);
  if (artworkColors.has(src)) return artworkColors.get(src);
  const color = new Promise(resolve => {
    const image = new Image();
    image.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 12;
    const context = canvas.getContext('2d');
    if (!context) { resolve(null); return; }
    try {
      context.drawImage(image, 0, 0, 12, 12);
      const pixels = context.getImageData(0, 0, 12, 12).data;
      const sums = [0,0,0];
      let total = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        const colors = [pixels[index],pixels[index+1],pixels[index+2]];
        const weight = (Math.max(...colors) - Math.min(...colors) + 32) * pixels[index+3];
        colors.forEach((value, channel) => { sums[channel] += value * weight; });
        total += weight;
      }
      resolve(total ? 'rgb(' + sums.map(sum => Math.round(sum / total * 0.62)).join(' ') + ')' : null);
    } catch { resolve(null); }
    };
    image.onerror = () => resolve(null);
    image.src = src;
  });
  if (artworkColors.size >= 100) artworkColors.delete(artworkColors.keys().next().value);
  artworkColors.set(src,color);
  return color;
}
function updateStageArtwork(track) {
  const request = ++paletteRequest;
  const cover = $('stage-cover');
  cover.src = track?.artwork || './spicify-black-512.png';
  $('stage-title').textContent = track?.title || t('Choisis un morceau');
  $('stage-artist').textContent = track?.artist || '';
  $('lyrics-cover').src = cover.src;
  const backdrop = $('stage-backdrop');
  backdrop.hidden = !track?.artwork;
  if (track?.artwork) backdrop.src = cover.src;
  else backdrop.removeAttribute('src');
  artworkColor(track?.artwork).then(color => {
    if (request !== paletteRequest) return;
    if (color) document.documentElement.style.setProperty('--album-color',color);
    else document.documentElement.style.removeProperty('--album-color');
  });
}
$('crossfade').value = settings.crossfade;
$('crossfade-value').textContent = settings.crossfade ? settings.crossfade + ' s' : t('Désactivé');
$('crossfade').oninput = () => {
  discardPreload();
  stopFade();
  settings.crossfade = Number($('crossfade').value);
  $('crossfade-value').textContent = settings.crossfade ? settings.crossfade + ' s' : t('Désactivé');
  fadeAttempted = -1;
  save('settings',settings);
};
$('fullscreen').onclick = async () => {
  stage.showModal();
  updateControls();
  $('stage-play').disabled = $('play').disabled;
  try { await stage.requestFullscreen?.(); } catch {}
};
$('stage-close').onclick = () => stage.close();
stage.addEventListener('close', () => {
  if (document.fullscreenElement === stage) document.exitFullscreen().catch(() => {});
});
document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement === stage) stage.dataset.native = 'true';
  else if (stage.dataset.native) { delete stage.dataset.native; if (stage.open) stage.close(); }
});
for (const name of ['prev','play','next']) $('stage-' + name).onclick = () => $(name).click();
document.addEventListener('keydown',event=>{
  if (!document.body.classList.contains('authenticated') || event.altKey || event.ctrlKey || event.metaKey || document.querySelector('dialog[open]') || event.target.closest('input,select,textarea,button,a,[contenteditable]')) return;
  if (event.code==='Space'){event.preventDefault();$('play').click();}
  if (event.code==='ArrowRight'){event.preventDefault();step(1);}
  if (event.code==='ArrowLeft'){event.preventDefault();step(-1);}
});
function rememberPosition() {
  if (restoringProfile || !current || pendingResume === playbackRequest || !audio.readyState || !Number.isFinite(audio.currentTime) || audio.ended) return;
  const previous = lastPosition?.id;
  lastPosition={id:current,seconds:audio.currentTime};save('position',lastPosition);
  lastSavedAt=Date.now();
  if (view !== 'home') return;
  if (previous !== current) { renderHome(); return; }
  const detail = $('resume-detail');
  const track = tracks().find(item => item.id === current);
  if (detail && track) detail.textContent = resumeDetail(track);
}
for (const deck of [audio, spareAudio]) {
  deck.addEventListener('play',()=>{
    if(deck===audio&&iosDirectAudio()&&!deck.paused&&!failedLoad)audioRecovery.demand(true);
  });
  deck.addEventListener('playing',()=>{
    if(deck===audio&&spicifyIOS&&!deck.paused){
      // WebKit can recreate its Now Playing session after a pause or a source change.
      bindMediaActions();
      updateMediaMetadata(deckTrack.get(deck));
      updateControls();
    }
  });
  deck.addEventListener('timeupdate',()=>{if (deck === audio && !audio.paused && Date.now()-lastSavedAt >= 5000) rememberPosition();});
  deck.addEventListener('pause',()=>{
    if (deck !== audio) return;
    if(iosDirectAudio()&&deck.paused&&!deck.ended&&!failedLoad&&pendingResume!==playbackRequest&&navigator.audioSession?.state!=='interrupted'){
      audioRecovery.demand(false);
      updateControls();
    }
    if (!deck.ended) stopFade();
    rememberPosition();
    if(view==='home')renderHome();
  });
}
window.addEventListener('pagehide',rememberPosition);
$('sort').value=settings.sort;
$('sort').onchange=()=>{
  if (activePlaylist() || view === 'favorites') playlistSort=$('sort').value;
  else { settings.sort=$('sort').value;applySettings(); }
  render();
};
$('theme').value=settings.theme;$('motion').checked=settings.motion;
$('theme').onchange=()=>{settings.theme=$('theme').value;applySettings();};
$('motion').onchange=()=>{settings.motion=$('motion').checked;applySettings();};
$('backup').onclick=async()=>{try{const result=await api('/api/backup',{method:'POST'});alert('Sauvegarde créée dans server/data/backups/' + result.name);}catch(error){alert(error.message);}};
for (const [id,label,action] of [
  ['duplicates','Rechercher les doublons exacts',async()=>{
    const groups=await api('/api/library/duplicates');
    const labels=groups.map(ids=>ids.map(id=>catalogue.find(track=>track.id===id)?.title || id).join(' / '));
    alert(labels.length ? labels.join('\n') : 'Aucun doublon exact trouvé.');
  }],
]) {
  const button=element('button','',label);
  button.id=id;
  button.onclick=async()=>{try{await action();}catch(error){alert(error.message);}};
  $('backup').parentElement.append(' ',button);
}

audioRecovery.observe();
window.addEventListener('spicify:audio-state',updateControls);
