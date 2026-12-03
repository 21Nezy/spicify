(() => {
  const panel=$('library-manager'), editor=$('library-edit'), body=$('library-manager-body'), login=$('library-login');
  const status=$('library-manager-status'), progress=$('library-progress'), drop=$('library-drop');
  const visibility=$('library-visibility'), filter=$('library-filter'), list=$('library-manager-list');
  const edit=$('library-edit-form');
  let rows=[], cloud=false, selected, running=false;
  const publication=$('library-auto-publish');
  publication.checked=read('library-auto-publish',true)!==false;
  publication.onchange=()=>save('library-auto-publish',publication.checked);
  async function admin(path,options={}){
    const headers={'x-spicify-local':'1','x-spicify-library':'1',...(options.body?{'Content-Type':'application/json'}:{})};
    const response=await fetch('/api/admin/library'+path,{...options,headers});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw Error(result.error||'Le gestionnaire est indisponible.');
    return result;
  }
  async function open(){
    if(!panel.open)panel.showModal();
    body.hidden=login.hidden=true;
    status.textContent='Connexion au gestionnaire…';
    try{
      const data=await admin('/session');
      cloud=data.cloud;
      if(data.authorized)await refresh();
      else{status.textContent='Identifie-toi pour gérer le catalogue.';login.hidden=false;$('library-password').focus();}
    }catch(error){status.textContent=error.message;}
  }
  $('manage-library').onclick=open;
  login.onsubmit=async event=>{
    event.preventDefault();
    const input=$('library-password');
    const password=input.value;input.value='';
    try{await admin('/login',{method:'POST',body:JSON.stringify({password})});await open();}
    catch(error){status.textContent=error.message;}
  };
  $('library-logout').onclick=async()=>{
    try{await admin('/logout',{method:'POST'});await open();}
    catch(error){status.textContent=error.message;}
  };
  async function refresh(reloadCatalogue=false){
    const data=await admin('/tracks');
    rows=data.tracks;
    cloud=data.cloud;
    body.hidden=false;login.hidden=true;$('library-logout').hidden=!cloud;
    $('library-publication-setting').hidden=!cloud;
    status.textContent='';
    const bytes=n=>(n/1e9).toLocaleString(uiLanguage,{maximumFractionDigits:2})+' Go';
    $('library-quota').textContent=bytes(data.used)+' / '+bytes(data.quota)+' importés. '+(cloud?
      'Budget interne Spicify. Le tableau R2 indique aussi les opérations et les frais éventuels.':'Stockage local sur ce PC.');
    drawRows();
    if(reloadCatalogue){
      if(window.privateApiReady)await loadPrivateLibrary();
      else await refreshPublicCatalogue();
    }
  }
  function showError(error){status.textContent=error.message;}
  function button(text,run){
    const node=element('button','',text);node.type='button';node.onclick=run;return node;
  }
  function drawRows(){
    const terms=normalize(filter.value.trim()).split(/\s+/).filter(Boolean);
    const mode=visibility.value;
    const matches=rows.filter(row=>{
      if(mode==='archived'?!row.archived:row.archived)return false;
      if(mode==='private'&&row.published||mode==='published'&&!row.published)return false;
      const key=normalize([row.title,row.artist,row.album,row.genre,row.year].filter(Boolean).join(' '));
      return terms.every(term=>key.includes(term));
    });
    const output=matches.slice(0,200).map(track=>{
      const row=element('div','managed-track','');
      if(track.artwork){const img=element('img','','');img.src=track.artwork;img.alt='';img.loading='lazy';row.append(img);}
      const copy=element('div','managed-copy','');
      copy.append(element('strong','track-title',track.title),element('span','track-meta',[track.artist,track.album,track.genre,track.year].filter(Boolean).join(' · ')));
      row.append(copy);
      const actions=element('div','library-manager-controls','');
      if(!track.deleting)actions.append(button('Modifier',()=>editTrack(track)));
      if(cloud&&!track.archived)actions.append(button(track.published?'Rendre privé':'Publier',()=>{
        if(!track.published&&!confirm('Publier ce titre dans le catalogue accessible aux visiteurs ?'))return;
        mutate(track.id,{published:!track.published});
      }));
      if(!track.deleting)actions.append(button(track.archived?'Restaurer':'Retirer',()=>{
        if(!track.archived&&!confirm('Retirer « '+track.title+' » du catalogue ? Tu pourras le restaurer depuis les archives.'))return;
        mutate(track.id,{archived:!track.archived});
      }));
      if(cloud&&track.managed&&track.archived)actions.append(button(track.deleting?'Reprendre la suppression':'Supprimer définitivement',()=>remove(track)));
      row.append(actions);return row;
    });
    list.replaceChildren(...output);
    if(!output.length)list.append(element('p','empty','Aucun titre dans cette vue.'));
    if(matches.length>200)list.append(element('p','empty','Affichage des 200 premiers titres. Affine ta recherche pour voir les autres.'));
  }
  filter.oninput=drawRows;visibility.onchange=drawRows;
  async function mutate(id,fields){
    try{await admin('/tracks/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(fields)}); await refresh(true);}
    catch(error){showError(error);}
  }
  async function remove(track){
    if(!confirm('Supprimer définitivement « '+track.title+' » et ses fichiers du stockage cloud ?'))return;
    try{await admin('/tracks/'+encodeURIComponent(track.id),{method:'DELETE'});await refresh(true);}
    catch(error){await refresh().catch(()=>{});showError(error);}
  }
  function editTrack(track){
    selected=track;
    for(const key of ['title','artist','album','genre','year'])edit.elements[key].value=track[key]??'';
    $('library-cover-upload').value='';$('library-remove-cover').checked=false;
    $('library-edit-feedback').textContent='';
    editor.showModal();
  }
  function readPicture(file){
    return new Promise((resolve,reject)=>{
      if(file.size>1024*1024){reject(Error('Pochette trop volumineuse. Maximum 1 Mio.'));return;}
      const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Image illisible.'));
      reader.readAsDataURL(file);
    });
  }
  edit.onsubmit=async event=>{
    event.preventDefault();
    const submit=event.submitter;
    if(submit)submit.disabled=true;
    try{
      const fields=Object.fromEntries(new FormData(edit));
      const data={fields};
      const cover=$('library-cover-upload').files[0];
      if(cover)data.cover=await readPicture(cover);
      else if($('library-remove-cover').checked)data.cover=null;
      await admin('/tracks/'+encodeURIComponent(selected.id),{method:'PATCH',body:JSON.stringify(data)});
      editor.close();await refresh(true);
    }catch(error){$('library-edit-feedback').textContent=error.message;}
    finally{if(submit)submit.disabled=false;}
  };
  function transfer(file,autoPublish,report){
    return new Promise((resolve,reject)=>{
      const xhr=new XMLHttpRequest();
      xhr.open('POST','/api/admin/library/upload');
      xhr.setRequestHeader('x-spicify-local','1');xhr.setRequestHeader('x-spicify-library','1');
      xhr.setRequestHeader('x-spicify-filename',encodeURIComponent(file.name));
      xhr.setRequestHeader('x-spicify-auto-publish',autoPublish?'1':'0');
      xhr.setRequestHeader('Content-Type','application/octet-stream');
      xhr.timeout=240000;
      xhr.upload.onprogress=event=>{if(event.lengthComputable)report(event.loaded/event.total);};
      xhr.onerror=xhr.ontimeout=()=>reject(Error('Transfert interrompu.'));
      xhr.onload=()=>{
        let data;
        try{data=JSON.parse(xhr.responseText);}catch{}
        if(xhr.status>=200&&xhr.status<300)resolve(data);
        else reject(Error(data?.error||'Import impossible.'));
      };
      xhr.send(file);
    });
  }
  async function importFiles(files){
    if(running||!files.length)return;
    running=true;progress.hidden=false;progress.max=files.length;progress.value=0;
    const messages=$('library-import-results');
    const items=files.map(file=>({file,line:element('li','',file.name+' · En attente'),amount:0}));
    messages.replaceChildren(...items.map(item=>item.line));
    const autoPublish=publication.checked;
    publication.disabled=$('library-files').disabled=true;
    let next=0,added=0,published=0;
    async function worker(){
      while(next<items.length){
        const item=items[next++];
        const report=amount=>{
          progress.value+=amount-item.amount;
          item.amount=amount;
        };
        try{
          const track=await transfer(item.file,autoPublish,report);
          const isPublished=cloud&&track.published===true;
          added++;
          if(isPublished){
            published++;
            updatePublicCatalogueTrack(track);
          }
          item.line.textContent=item.file.name+' · '+(isPublished?'Importé et publié':cloud?'Importé en privé':'Importé');
        }catch(error){item.line.textContent=item.file.name+' · '+error.message;}
        report(1);
      }
    }
    try{
      await Promise.all(Array.from({length:Math.min(items.length,3)},worker));
      const summary=added+' / '+items.length+' importés'+(cloud?' · '+published+' publiés':'');
      try{await refresh(true);status.textContent=summary;}
      catch(error){status.textContent=summary+' · Actualisation indisponible : '+error.message;}
    }finally{
      running=false;progress.hidden=true;publication.disabled=$('library-files').disabled=false;
      $('library-files').value='';
    }
  }
  $('library-files').onchange=event=>importFiles([...event.currentTarget.files]);
  drop.ondragover=event=>{event.preventDefault();drop.classList.add('is-dragging');};
  drop.ondragleave=()=>drop.classList.remove('is-dragging');
  drop.ondrop=event=>{event.preventDefault();drop.classList.remove('is-dragging');importFiles([...event.dataTransfer.files]);};

  const useBackup=()=>window.spicifyBackup;
  $('personal-backup').onclick=()=>useBackup().download().catch(showError);
  $('personal-restore').onchange=async event=>{
    const file=event.target.files[0];event.target.value='';
    if(!file||!confirm('Fusionner cette sauvegarde avec tes données actuelles ?'))return;
    try{await useBackup().restore(file);status.textContent='Sauvegarde restaurée.';}
    catch(error){showError(error);}
  };
  $('metadata-backup').onclick=async()=>{
    try{useBackup().saveJson('spicify-metadonnees.json',{format:'spicify-metadata',version:1,items:await admin('/metadata')});}
    catch(error){showError(error);}
  };
  $('metadata-restore').onchange=async event=>{
    const file=event.target.files[0];event.target.value='';
    if(!file||!confirm('Restaurer les métadonnées manquantes de cette sauvegarde ?'))return;
    try{
      const data=await useBackup().readJson(file);
      if(data.format!=='spicify-metadata'||data.version!==1)throw Error('Sauvegarde de métadonnées invalide.');
      const result=await admin('/metadata',{method:'POST',body:JSON.stringify(data.items)});
      await refresh(true);status.textContent=result.restored+' titre(s) restauré(s).';
    }catch(error){showError(error);}
  };
})();
