(() => {
  const panel=$('studio-dialog'), container=$('studio-content');
  const selected=new Set();
  let active,dragging,working=false;
  const status=element('p','settings-note','');status.setAttribute('role','status');
  const tintA=element('input','',''),tintB=element('input','','');
  tintA.type=tintB.type='color';tintA.value='#6b39bc';tintB.value='#25273e';
  const preview=element('canvas','studio-cover-preview','');preview.width=preview.height=240;
  preview.setAttribute('aria-label','Aperçu de la pochette');
  const coverArea=element('section','studio-cover','');
  function button(label,fn){
    const value=element('button','',label);value.type='button';value.onclick=fn;return value;
  }
  function label(text,input){
    const name=element('label','',text);name.append(input);return name;
  }
  function drawCover(){
    const ctx=preview.getContext('2d');
    if(!ctx||!active)return;
    const gradient=ctx.createLinearGradient(0,0,240,240);
    gradient.addColorStop(0,tintA.value);gradient.addColorStop(1,tintB.value);
    ctx.fillStyle=gradient;ctx.fillRect(0,0,240,240);
    ctx.fillStyle='#0808118f';ctx.fillRect(0,115,240,125);
    ctx.fillStyle='#fff';ctx.font='600 11px system-ui';ctx.fillText('SPICIFY',18,147);
    ctx.font='700 25px system-ui';ctx.fillText(active.name,18,184,204);
  }
  tintA.oninput=tintB.oninput=drawCover;
  coverArea.append(element('h3','','Créateur de pochette'),preview,label('Couleur 1 ',tintA),label('Couleur 2 ',tintB),
    button('Appliquer la pochette',async()=>{
      try{await window.spicifyPlaylistCover(active,preview.toDataURL('image/jpeg',.78));status.textContent='Pochette enregistrée.';}
      catch(error){status.textContent=error.message;}
    }));
  const items=element('ol','studio-tracks',''), actions=element('div','library-manager-controls','');
  const operations=element('div','studio-operations','');
  const sort=element('select','','');
  for(const [key,name] of [['','Ordre manuel'],['title','Titre'],['artist','Artiste'],['album','Album'],['duration','Durée'],['addedAt','Date d’ajout']])sort.add(new Option(name,key));
  const descending=element('input','','');descending.type='checkbox';
  actions.append(label('Trier ',sort),label('Décroissant ',descending),button('Appliquer le tri',()=>{
    if(!sort.value)return;
    const byId=new Map(tracks().map(track=>[track.id,track]));
    const direction=descending.checked?-1:1;
    const sorted=[...active.ids].sort((a,b)=>{
      const left=byId.get(a),right=byId.get(b);
      if(!left||!right)return left?-1:right?1:0;
      const key=sort.value;
      return direction*(key==='duration'?(left.duration||0)-(right.duration||0):String(left[key]||'').localeCompare(String(right[key]||''),uiLanguage,{numeric:true}));
    });
    commit(sorted,'Ordre enregistré.');
  }),button('Exporter',()=>{
    const byId=new Map(tracks().map(track=>[track.id,track]));
    const payload={format:'spicify-playlist',version:1,name:active.name,tracks:active.ids.map(id=>{
      const track=byId.get(id);
      return {id,title:track?.title,artist:track?.artist};
    })};
    window.spicifyBackup.saveJson('spicify-playlist.json',payload);
  }),button('Importer une playlist',()=>{panel.close();$('import-playlists').click();}),
  button('Ajouter des titres',()=>{panel.close();$('playlist-bulk').click();}));
  const picked=element('p','settings-note','');picked.setAttribute('role','status');
  function updateSelection(){
    picked.textContent=selected.size?selected.size+' titre(s) sélectionné(s)':'';
    for(const action of operations.querySelectorAll('button'))action.disabled=!selected.size||working;
  }
  operations.append(button('Sélection en haut',()=>moveSelection(true)),button('Sélection en bas',()=>moveSelection(false)),button('Retirer la sélection',()=>{
    if(selected.size&&confirm('Retirer les titres sélectionnés de cette playlist ?')){
      commit(active.ids.filter(id=>!selected.has(id)),'Sélection retirée.');
    }
  }));
  function moveSelection(first){
    const chosen=active.ids.filter(id=>selected.has(id)), others=active.ids.filter(id=>!selected.has(id));
    commit(first?[...chosen,...others]:[...others,...chosen],'Ordre enregistré.');
  }
  const duplicates=button('Repérer les doublons',()=>{
    selected.clear();
    const seen=new Map();
    const byId=new Map(tracks().map(track=>[track.id,track]));
    for(const id of active.ids){
      const track=byId.get(id);
      if(!track)continue;
      const key=normalize(track.title)+'|'+normalize(track.artist);
      const matches=seen.get(key)||[];
      if(matches.some(duration=>Math.abs(duration-(track.duration||0))<=2))selected.add(id);
      matches.push(track.duration||0);seen.set(key,matches);
    }
    status.textContent=selected.size?'Doublons possibles sélectionnés. Vérifie la sélection avant de la retirer.':'Aucun doublon similaire trouvé.';
    drawItems();
  });
  async function commit(ids,message){
    if(working)return;
    working=true;updateSelection();
    try{await savePlaylist(active,active.name,ids);for(const id of [...selected])if(!ids.includes(id))selected.delete(id);status.textContent=message;}
    catch(error){status.textContent=error.message;}
    finally{working=false;drawItems();}
  }
  function drawItems(){
    const byId=new Map(tracks().map(track=>[track.id,track]));
    items.replaceChildren(...active.ids.map(id=>{
      const track=byId.get(id), row=element('li','studio-track','');
      row.draggable=true;row.dataset.id=id;
      const check=element('input','','');check.type='checkbox';check.checked=selected.has(id);
      check.setAttribute('aria-label','Sélectionner '+(track?.title||'le titre indisponible'));
      check.onchange=()=>{if(check.checked)selected.add(id);else selected.delete(id);updateSelection();};
      row.append(element('span','studio-handle','⠿'),check,element('span','track-title',track?.title||'Titre indisponible'));
      row.ondragstart=event=>{dragging=id;event.dataTransfer.setData('text/plain',id);event.dataTransfer.effectAllowed='move';};
      row.ondragend=()=>{dragging=null;for(const item of items.children)item.classList.remove('drag-over');};
      row.ondragover=event=>{if(dragging&&dragging!==id){event.preventDefault();row.classList.add('drag-over');}};
      row.ondragleave=()=>row.classList.remove('drag-over');
      row.ondrop=event=>{
        event.preventDefault();row.classList.remove('drag-over');
        if(!dragging||dragging===id)return;
        const rect=row.getBoundingClientRect();
        const order=active.ids.filter(value=>value!==dragging);
        order.splice(order.indexOf(id)+(event.clientY>rect.y+rect.height/2?1:0),0,dragging);
        dragging=null;commit(order,'Ordre enregistré.');
      };
      return row;
    }));
    if(!items.childElementCount)items.append(element('li','empty','Aucun titre dans cette playlist.'));
    updateSelection();
  }
  const listSection=element('section','studio-list','');
  listSection.append(actions,duplicates,operations,picked,status,items);
  container.append(coverArea,listSection);
  $('playlist-studio').onclick=()=>{
    active=activePlaylist();
    if(!active)return;
    selected.clear();status.textContent='';sort.value='';descending.checked=false;
    drawCover();drawItems();panel.showModal();
  };
})();
