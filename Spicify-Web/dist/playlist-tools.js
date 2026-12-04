(() => {
  const panel = $('playlist-tools');
  const radio=element('button','','Lancer la radio');
  radio.type='button';radio.onclick=()=>{
    const list=activePlaylist();
    if(!list)return;
    const byId=new Map(tracks().map(track=>[track.id,track]));
    const seeds=list.ids.slice(0,30).map(id=>byId.get(id)).filter(Boolean);
    window.spicifyIntelligence?.radio(list.name,seeds);
  };
  panel.append(radio);
  const picker = $('playlist-picker');
  const fileInput = $('playlist-cover-file');
  const nameInput = $('playlist-name');
  const submit = $('playlist-picker-save');
  let dragging = null;
  let dropRow = null;
  let scrollFrame = 0;
  let savingOrder = false;
  let targetList;
  let selection = new Set();
  let busy = false;

  function canEdit(list) {
    return list && (list.id.startsWith('playlist-') || window.privateApiReady);
  }

  function showDrop(row, position) {
    if (dropRow) delete dropRow.dataset.dropPosition;
    dropRow = row;
    if (row) row.dataset.dropPosition = position;
  }

  function finishDrag() {
    const active = dragging;
    dragging = null;
    cancelAnimationFrame(scrollFrame);
    scrollFrame = 0;
    if (active) {
      delete active.row.dataset.trackWindowPin;
      active.row.classList.remove('playlist-dragging');
      active.preview?.remove();
      if (active.handle.hasPointerCapture(active.pointer)) active.handle.releasePointerCapture(active.pointer);
    }
    showDrop(null);
  }

  function dropPosition(row, y) {
    const {top,height} = row.getBoundingClientRect();
    return y < top + height / 2 ? 'before' : 'after';
  }

  function makeDragPreview(track) {
    const preview = element('div','playlist-drag-preview','');
    preview.setAttribute('aria-hidden','true');
    const cover = element('span','playlist-drag-cover','♪');
    if (track.artwork) {
      const image = new Image();
      image.alt = '';
      image.onerror = () => image.remove();
      image.src = track.artwork;
      cover.append(image);
    }
    const text = element('span','playlist-drag-copy','');
    text.append(element('strong','track-title',track.title),element('span','track-meta',track.artist || 'Artiste inconnu'));
    preview.append(cover,text);
    document.body.append(preview);
    return preview;
  }

  function positionDragPreview(preview, x, y) {
    const zoom = Number(getComputedStyle(document.documentElement).getPropertyValue('--interface-zoom')) || 1;
    const {width,height} = preview.getBoundingClientRect();
    const right = document.documentElement.clientWidth;
    const bottom = document.documentElement.clientHeight;
    const left = x + 20 + width <= right - 8 ? x + 20 : x - width - 14;
    preview.style.left = Math.max(8,Math.min(left,right - width - 8)) / zoom + 'px';
    preview.style.top = Math.max(8,Math.min(y - height / 2,bottom - height - 8)) / zoom + 'px';
  }

  function scrollDuringDrag() {
    if (!dragging?.preview) return;
    const {scroller, point, updateTarget} = dragging;
    const bounds = scroller.getBoundingClientRect();
    const edge = 48;
    if (point.clientX >= bounds.left && point.clientX < bounds.right &&
        point.clientY >= bounds.top && point.clientY < bounds.bottom) {
      const topDistance = point.clientY - bounds.top;
      const bottomDistance = bounds.bottom - point.clientY;
      if (topDistance < edge) scroller.scrollTop -= Math.ceil((edge - topDistance) / 3);
      else if (bottomDistance < edge) scroller.scrollTop += Math.ceil((edge - bottomDistance) / 3);
      updateTarget(point);
    }
    scrollFrame = requestAnimationFrame(scrollDuringDrag);
  }

  window.addEventListener('spicify:playlist-render', ({detail:list}) => {
    finishDrag();
    panel.hidden = !list;
    $('playlist-bulk').disabled = !canEdit(list);
    fileInput.disabled = !canEdit(list);
    $('playlist-cover-remove').hidden = !list?.cover;
    $('playlist-cover-remove').disabled = !canEdit(list);
    const image = $('playlist-cover');
    image.hidden = !list;
    const context = $('now-playlist');
    context.hidden = !list;
    if (list) {
      image.src = playlistCover(list);
      context.querySelector('img').src = image.src;
      context.querySelector('span').textContent = list.name;
      context.onclick = () => $('collection-title').focus();
    } else {
      image.removeAttribute('src');
    }
  });

  window.addEventListener('spicify:playlist-row', ({detail:{row,list,track,order,persistOrder}}) => {
    if (list && !canEdit(list)) return;
    const handle = element('button','playlist-grip','⠿');
    handle.type = 'button';
    const french=uiLanguage==='fr';
    handle.title = french?'Glisser ou utiliser Alt + ↑ / ↓':'Drag or use Alt + ↑ / ↓';
    handle.setAttribute('aria-label',(french?'Déplacer ':'Move ')+track.title);
    handle.setAttribute('aria-keyshortcuts','Alt+ArrowUp Alt+ArrowDown');
    row.dataset.reorderId = track.id;
    row.firstElementChild.replaceChildren(handle);
    handle.onpointerdown = event => {
      if (!event.isPrimary || event.button !== 0 || savingOrder || dragging) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      row.dataset.trackWindowPin = '';
      dragging = {row,handle,pointer:event.pointerId,scroller:row.closest('.collection'),point:event,updateTarget};
      dragging.startX = event.clientX;
      dragging.startY = event.clientY;
    };
    function targetAt(event) {
      const target = document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-reorder-id]');
      return target && target !== row && target.parentElement === $('tracks') ? target : null;
    }
    function updateTarget(event) {
      const target = targetAt(event);
      showDrop(target,target && dropPosition(target,event.clientY));
    }
    async function move(targetId,after,focus=false) {
      if(savingOrder||!order.includes(targetId))return;
      const ids = order.filter(id => id !== track.id);
      ids.splice(ids.indexOf(targetId) + Number(after),0,track.id);
      if (ids.every((id,index) => id === order[index])) return;
      savingOrder = true;
      try {
        await persistOrder(ids);
        if(focus)$('tracks').querySelector('[data-reorder-id="'+CSS.escape(track.id)+'"] .playlist-grip')?.focus();
      }catch(error){notice(error.message);}
      finally{savingOrder=false;}
    }
    handle.onkeydown = event => {
      if(!event.altKey||!['ArrowUp','ArrowDown'].includes(event.key))return;
      event.preventDefault();
      const below=event.key==='ArrowDown';
      const to=order[order.indexOf(track.id)+(below?1:-1)];
      if(to)move(to,below,true);
    };
    handle.onpointermove = event => {
      if (dragging?.pointer !== event.pointerId) return;
      if (!dragging.preview) {
        if (Math.hypot(event.clientX - dragging.startX,event.clientY - dragging.startY) < 5) return;
        dragging.preview = makeDragPreview(track);
        row.classList.add('playlist-dragging');
        scrollFrame = requestAnimationFrame(scrollDuringDrag);
      }
      dragging.point = event;
      positionDragPreview(dragging.preview,event.clientX,event.clientY);
      updateTarget(event);
    };
    handle.onpointerup = event => {
      if (dragging?.pointer !== event.pointerId) return;
      const target = dragging.preview && targetAt(event);
      finishDrag();
      if (!target) return;
      move(target.dataset.reorderId,dropPosition(target,event.clientY)==='after');
    };
    handle.onpointercancel = handle.onlostpointercapture = event => {
      if (dragging?.handle === handle && dragging.pointer === event.pointerId) finishDrag();
    };
  });

  async function saveCover(list, cover) {
    if (!list.id.startsWith('playlist-')) {
      await api('/api/playlists/' + encodeURIComponent(list.id) + '/cover',{method:'PUT',body:JSON.stringify({cover})});
    }
    list.cover = cover;
    save('playlists',playlists);
    renderPlaylists();
    render();
  }

  window.spicifyPlaylistCover = (list,cover) => saveCover(list,cover);
  fileInput.onchange = async () => {
    const list = activePlaylist();
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file || !canEdit(list)) return;
    let url;
    try {
      if (!file.type.startsWith('image/') || file.size > 15 * 1024 * 1024) throw Error('Choisis une image de moins de 15 Mo.');
      url = URL.createObjectURL(file);
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 192;
      const size = Math.min(image.naturalWidth,image.naturalHeight);
      const context = canvas.getContext('2d');
      context.fillStyle = '#171a20';
      context.fillRect(0,0,192,192);
      context.drawImage(image,(image.naturalWidth-size)/2,(image.naturalHeight-size)/2,size,size,0,0,192,192);
      let cover = canvas.toDataURL('image/jpeg',0.78);
      if (cover.length > 56000) cover = canvas.toDataURL('image/jpeg',0.55);
      await saveCover(list,cover);
    } catch(error) { notice(error.message || 'Image illisible.'); }
    finally { if (url) URL.revokeObjectURL(url); }
  };
  $('playlist-cover-remove').onclick = async () => {
    const list = activePlaylist();
    if (!canEdit(list)) return;
    try { await saveCover(list,null); } catch(error) { notice(error.message); }
  };

  function showSelection() {
    submit.disabled = busy || (targetList ? !selection.size : !nameInput.value.trim());
    $('playlist-picker-status').textContent = selection.size ? selection.size + (selection.size === 1 ? t(' titre sélectionné') : t(' titres sélectionnés')) : (targetList ? t('Aucun titre sélectionné') : t('Tu peux ajouter des titres plus tard.'));
  }
  function showCandidates() {
    const query = normalize($('playlist-picker-search').value.trim());
    const container = $('playlist-picker-list');
    container.replaceChildren();
    const source = !targetList || targetList.id.startsWith('playlist-') ? tracks() : catalogue;
    const included = new Set(targetList?.ids);
    for (const track of source) {
      if (included.has(track.id) || !normalize(track.title + ' ' + track.artist + ' ' + (track.album || '')).includes(query)) continue;
      const label = element('label','playlist-pick-row','');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = selection.has(track.id);
      box.onchange = () => { if (box.checked) selection.add(track.id); else selection.delete(track.id); showSelection(); };
      const cover = new Image();
      cover.src = track.artwork || './spicify-black-192.png';
      cover.alt = '';
      cover.loading = 'lazy';
      const text = element('span','playlist-pick-copy','');
      text.append(element('strong','track-title',track.title),element('small','track-meta',track.artist));
      label.append(cover,text,box);
      container.append(label);
    }
    if (!container.childElementCount) container.textContent = t('Aucun titre à ajouter.');
  }
  function openPicker(list, name = '', ids = []) {
    if (busy) return;
    targetList = list;
    selection = new Set(ids);
    $('playlist-picker-title').textContent = list ? t('Ajouter des titres') : t('Créer une playlist');
    $('playlist-name-label').hidden = Boolean(list);
    nameInput.value = name;
    $('playlist-search-label').textContent = list ? t('Titres disponibles') : t('Choisir des titres');
    submit.textContent = list ? t('Ajouter la sélection') : t('Créer la playlist');
    $('playlist-picker-search').value = '';
    showCandidates();
    showSelection();
    picker.showModal();
    (list ? $('playlist-picker-search') : nameInput).focus();
  }
  $('new-playlist').onclick = () => openPicker(null);
  window.addEventListener('spicify:create-playlist-for-track',event => openPicker(null,'',[event.detail]));
  $('save-mix').onclick = () => {
    if (selectedMix) openPicker(null,selectedMix.title,selectedMix.ids);
  };
  $('playlist-bulk').onclick = () => {
    const list = activePlaylist();
    if (canEdit(list)) openPicker(list);
  };
  nameInput.oninput = showSelection;
  nameInput.onkeydown = event => {
    if (event.key === 'Enter' && !submit.disabled) {
      event.preventDefault();
      submit.click();
    }
  };
  $('playlist-picker-search').oninput = showCandidates;
  submit.onclick = async () => {
    if (busy || submit.disabled) return;
    busy = submit.disabled = true;
    try {
      if (targetList) {
        await savePlaylist(targetList,targetList.name,[...new Set([...targetList.ids,...selection])]);
      } else {
        const name = nameInput.value.trim();
        const ids = [...selection];
        const serverIds = new Set(catalogue.map(track => track.id));
        if (ids.length > 500) throw new Error('Choisis 500 titres maximum.');
        const list = window.privateApiReady && !window.spicifyConnectActive && ids.every(id=>serverIds.has(id)) && !tracks().some(track=>track.local && selection.has(track.id))
          ? await api('/api/playlists',{method:'POST',body:JSON.stringify({name,ids})})
          : makeLocalPlaylist(name,ids);
        playlists.push(list);
        save('playlists',playlists);
        view = list.id;
        $('search').value = '';
        renderPlaylists();
        render();
      }
      picker.close();
      notice(targetList ? t('Titres ajoutés à ') + targetList.name : t('Playlist créée'));
    } catch(error) {
      $('playlist-picker-status').textContent = error.message;
      submit.disabled = false;
    } finally { busy = false; }
  };
})();
