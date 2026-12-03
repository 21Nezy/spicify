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
  const imageInput=element('input','','');
  imageInput.type='file';imageInput.accept='image/jpeg,image/png,image/webp';imageInput.multiple=true;
  const caption=element('input','','');caption.maxLength=80;
  const face=element('select','','');
  const fonts={system:'system-ui',serif:'Georgia',mono:'monospace'};
  for(const [id,title] of [['system','Sans serif'],['serif','Serif'],['mono','Monospace']])face.add(new Option(title,id));
  const frame=element('select','','');
  for(const [id,title] of [['full','Plein cadre'],['circle','Cercle'],['tiles','Collage']])frame.add(new Option(title,id));
  const filter=element('select','','');
  for(const [id,title] of [['none','Original'],['grayscale(1)','Noir et blanc'],['sepia(.75)','Sépia']])filter.add(new Option(title,id));
  const brush=preview.getContext('2d');
  const rotation=element('input','','');rotation.type='range';rotation.min=-180;rotation.max=180;rotation.step=1;rotation.value=0;
  const zoom=element('input','','');zoom.type='range';zoom.min=100;zoom.max=240;zoom.step=1;zoom.value=100;
  const panX=element('input','',''),panY=element('input','','');
  for(const pan of [panX,panY]){pan.type='range';pan.min=-100;pan.max=100;pan.step=1;pan.value=0;}
  let images=[],imageRequest=0;
  const coverStatus=element('p','studio-status','');coverStatus.setAttribute('role','status');
  function button(label,fn){
    const value=element('button','',label);value.type='button';value.onclick=fn;return value;
  }
  function label(text,input){
    const name=element('label','',text);name.append(input);return name;
  }
  function drawPhoto(ctx,image,x,y,size,circle){
    ctx.save();ctx.beginPath();
    if(circle)ctx.arc(x+size/2,y+size/2,size/2,0,Math.PI*2);
    else ctx.rect(x,y,size,size);
    ctx.clip();
    ctx.translate(x+size/2,y+size/2);
    ctx.rotate(Number(rotation.value)*Math.PI/180);
    const scale=size/Math.min(image.width,image.height)*Number(zoom.value)/100;
    const width=image.width*scale,height=image.height*scale;
    const offsetX=Number(panX.value)/100*Math.max(0,(width-size)/2);
    const offsetY=Number(panY.value)/100*Math.max(0,(height-size)/2);
    if('filter' in ctx)ctx.filter=filter.value;
    ctx.drawImage(image,offsetX-width/2,offsetY-height/2,width,height);
    ctx.restore();
  }
  function drawCover(){
    const ctx=brush;
    if(!ctx||!active)return;
    const gradient=ctx.createLinearGradient(0,0,240,240);
    gradient.addColorStop(0,tintA.value);gradient.addColorStop(1,tintB.value);
    ctx.fillStyle=gradient;ctx.fillRect(0,0,240,240);
    if(images.length){
      if(frame.value==='tiles'){
        for(let i=0;i<images.length;i++)drawPhoto(ctx,images[i],i%2*120,Math.floor(i/2)*120,120,false);
      }else if(frame.value==='circle')drawPhoto(ctx,images[0],28,10,184,true);
      else drawPhoto(ctx,images[0],0,0,240,false);
    }
    if(caption.value.trim()){
      const shade=ctx.createLinearGradient(0,145,0,240);
      shade.addColorStop(0,'#0000');shade.addColorStop(1,'#000d');
      ctx.fillStyle=shade;ctx.fillRect(0,145,240,95);
      ctx.fillStyle='#fff';ctx.font='700 25px '+(fonts[face.value]||fonts.system);
      ctx.fillText(caption.value.trim(),18,216,204);
    }
  }
  for(const item of [tintA,tintB,caption,face,frame,filter,rotation,zoom,panX,panY])item.addEventListener('input',drawCover);
  const raster=/^image\/(?:jpeg|png|webp)$/;
  imageInput.onchange=async()=>{
    const files=[...imageInput.files];imageInput.value='';
    if(!files.length)return;
    const id=++imageRequest;
    const decoded=[];
    try{
      if(files.length>4||files.some(file=>!raster.test(file.type)||file.size>10*1024*1024))
        throw Error('Choisis jusqu’à quatre images JPEG, PNG ou WebP de 10 Mio maximum chacune.');
      for(const file of files){
        const bitmap=await createImageBitmap(file,{resizeWidth:640,resizeQuality:'medium'});
        decoded.push(bitmap);
        if(bitmap.height>4096)throw Error('Image trop haute.');
        if(id!==imageRequest)return;
      }
      for(const image of images)image.close();
      images=decoded.splice(0);
      if(images.length>1)frame.value='tiles';
      drawCover();coverStatus.textContent='Images importées dans l’aperçu.';
    }catch(error){if(id===imageRequest)coverStatus.textContent=error.message||'Image illisible.';}
    finally{for(const image of decoded)image.close();}
  };
  function jpg(){
    drawCover();
    for(const quality of [.84,.7,.54,.36,.2]){
      const data=preview.toDataURL('image/jpeg',quality);
      if(data.length<=56000)return data;
    }
    throw Error('La pochette dépasse la taille maximale.');
  }
  const design=element('details','studio-utility','');design.append(element('summary','','Recadrage et style'));
  const fields=element('div','studio-fields','');
  fields.append(label('Zoom ',zoom),label('Rotation ',rotation),label('Horizontal ',panX),label('Vertical ',panY),
    label('Cadre ',frame),label('Police ',face));
  if(brush&&'filter' in brush)fields.append(label('Filtre ',filter));
  design.append(fields);
  coverArea.append(element('h3','','Créateur de pochette'),preview,label('Images ',imageInput),label('Texte ',caption),
    label('Couleur 1 ',tintA),label('Couleur 2 ',tintB),design,coverStatus,
    button('Télécharger la pochette',()=>{
      try{
        const link=element('a','','');link.href=jpg();link.download='spicify-pochette.jpg';link.click();
      }catch(error){coverStatus.textContent=error.message;}
    }),
    button('Appliquer la pochette',async()=>{
      try{await window.spicifyPlaylistCover(active,jpg());coverStatus.textContent='Pochette enregistrée.';}
      catch(error){coverStatus.textContent=error.message;}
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
    caption.value=active.name;coverStatus.textContent='';
    zoom.value=100;rotation.value=panX.value=panY.value=0;
    frame.value='full';face.value='system';filter.value='none';
    drawCover();drawItems();panel.showModal();
  };
  panel.addEventListener('close',()=>{
    imageRequest++;
    for(const image of images)image.close();
    images=[];
  });
})();
