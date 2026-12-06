(() => {
  const panel=$('library-manager'), editor=$('library-edit'), body=$('library-manager-body'), login=$('library-login');
  const status=$('library-manager-status'), progress=$('library-progress'), drop=$('library-drop');
  const visibility=$('library-visibility'), filter=$('library-filter'), list=$('library-manager-list');
  const edit=$('library-edit-form');
  let rows=[], cloud=false, selected, page=0, shown=[], revision=0;
  const marked=new Set();
  const pageSize=48;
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
  let activeSection='overview',groupKey='artist';
  const tabs=[['overview','Vue d’ensemble'],['import','Importation'],['catalogue','Catalogue'],['artist','Artistes'],['album','Albums'],['genre','Genres'],['duplicates','Doublons'],['storage','Stockage'],['cloud','État du serveur'],['trash','Corbeille'],['settings','Paramètres'],['social','Modération']];
  const groupTypes=new Set(['artist','album','genre']);
  function activate(key){
    activeSection=key;
    const section=groupTypes.has(key)?'groups':['trash','duplicates'].includes(key)?'catalogue':key;
    for(const item of body.querySelectorAll('[data-library-section]'))item.hidden=item.dataset.librarySection!==section;
    for(const option of $('library-tabs').children)option.setAttribute('aria-pressed',String(option.dataset.section===key));
    if(section==='groups'){groupKey=key;drawGroups();}
    if(section==='social')void drawReports();
    if(section==='cloud')void drawCloud();
    if(section==='catalogue'){
      page=0;
      visibility.value=key==='trash'?'archived':'active';
      $('library-missing').value=key==='duplicates'?'similar':'';
      $('library-list-heading').textContent=key==='trash'?'Corbeille':key==='duplicates'?'Correspondances à vérifier':'Catalogue';
      drawRows();
    }
  }
  for(const [key,label] of tabs){
    const option=button(label,()=>activate(key));option.dataset.section=key;$('library-tabs').append(option);
  }
  const moderation=element('section','','');
  moderation.hidden=true;moderation.dataset.librarySection='social';
  const reportList=element('ul','studio-home-order',''),reportStatus=element('p','studio-status','');
  const operations=element('ul','studio-home-order',''),operationStatus=element('p','studio-status','');
  reportStatus.setAttribute('role','status');
  operationStatus.setAttribute('role','status');
  moderation.append(element('h3','','Signalements de profils'),button('Actualiser',()=>drawReports()),reportStatus,reportList,
    element('h3','','Invitations et sessions Jam'),button('Afficher les invitations et sessions',()=>drawOperations()),
    operationStatus,operations);
  body.append(moderation);
  const cloudPage=element('section','library-cloud','');
  cloudPage.hidden=true;cloudPage.dataset.librarySection='cloud';
  const cloudMetrics=element('dl','library-cloud-metrics','');
  const cloudStatus=element('p','','');cloudStatus.setAttribute('role','status');
  const checkStatus=element('p','','');checkStatus.setAttribute('role','status');
  const findings=element('ul','','');
  const orphanKind=element('select','','');
  orphanKind.setAttribute('aria-label','Type d’objet à vérifier');
  orphanKind.add(new Option('Fichiers audio','audio'));orphanKind.add(new Option('Pochettes','covers'));
  const orphanStatus=element('p','',''),orphanList=element('ul','','');
  orphanStatus.setAttribute('role','status');
  let orphanCursor=null;
  const orphanButton=button('Chercher les objets sans référence',()=>checkOrphans());
  const orphanNext=button('Vérifier la page suivante',()=>checkOrphans(orphanCursor));
  orphanNext.hidden=true;
  orphanKind.onchange=()=>{orphanCursor=null;orphanNext.hidden=true;orphanList.replaceChildren();orphanStatus.textContent='';};
  const orphanPanel=element('section','','');
  orphanPanel.append(element('h3','','Objets R2 sans référence'),orphanKind,orphanButton,orphanNext,orphanStatus,orphanList);
  const checkButton=button('Vérifier 20 fichiers du catalogue',()=>checkCloud(0));
  const continueButton=button('Vérifier le lot suivant',()=>checkCloud(nextOffset));
  const exportButton=button('Exporter les diagnostics',()=>{if(report)useBackup().saveJson('spicify-diagnostics.json',report);});
  let report,nextOffset=null,diagnosticRequest=0;
  continueButton.hidden=exportButton.disabled=true;
  cloudPage.append(element('h3','','État du serveur'),button('Actualiser',()=>drawCloud()),exportButton,cloudStatus,cloudMetrics,
    element('h3','','Intégrité des fichiers'),checkButton,continueButton,checkStatus,findings,orphanPanel);
  body.append(cloudPage);
  async function drawCloud(){
    const request=++diagnosticRequest;
    checkButton.hidden=!cloud;
    orphanPanel.hidden=!cloud;
    cloudStatus.textContent='Mesure en cours…';
    try{
      const state=await admin('/diagnostics');
      if(request!==diagnosticRequest)return;
      report=state;
      cloudStatus.textContent='';
      exportButton.disabled=false;
      const value=entry=>entry==null?'Indisponible':String(entry);
      const backend=name=>{
        const status=state.backends?.[name];
        return status?(status.lastOK?'Dernière opération réussie':'Dernière opération en erreur')+
          ' · '+Number(status.ok||0)+' réussies, '+Number(status.failed||0)+' erreurs':'Aucune mesure';
      };
      const pairs=[
        ['Version déployée',[state.release,state.version?.slice(0,12)].filter(Boolean).join(' · ')||null],['Temps depuis le démarrage',state.uptimeSeconds+' s'],
        ['Mémoire résidente',bytes(state.memoryBytes)],['Temps CPU cumulé',state.cpuMilliseconds+' ms'],
        ['Requêtes API observées',state.requests],['Latence API p95',state.latencyMs==null?null:state.latencyMs+' ms · '+state.samples+' mesures'],
        ['Titres du catalogue',state.catalogueTracks],['Comptes',state.accounts],['Sessions non expirées',state.sessions],
        ['Importations actives',state.activeImports],['PostgreSQL',backend('postgresql')],
        ['R2 · lectures',backend('r2-get')],['R2 · écritures',backend('r2-put')],['R2 · vérifications',backend('r2-head')],
        ['Erreurs récentes',state.errors?.length]
      ];
      cloudMetrics.replaceChildren(...pairs.flatMap(([label,entry])=>[element('dt','',label),element('dd','',value(entry))]));
    }catch(error){if(request===diagnosticRequest)cloudStatus.textContent=error.message;}
  }
  async function checkCloud(offset){
    if(!Number.isSafeInteger(offset))return;
    checkButton.disabled=continueButton.disabled=true;
    checkStatus.textContent='Vérification en cours…';
    try{
      const result=await admin('/integrity?offset='+offset);
      const labels={missing:'fichier absent','size-mismatch':'taille différente','invalid-reference':'référence invalide',unavailable:'vérification indisponible'};
      nextOffset=result.next;
      continueButton.hidden=nextOffset===null;
      checkStatus.textContent=result.checked+' titre(s) vérifié(s) sur ce lot · '+Math.min(result.total,result.offset+result.checked)+' / '+result.total;
      findings.replaceChildren(...result.issues.map(issue=>element('li','',
        (rows.find(row=>row.id===issue.id)?.title||issue.id)+' · '+issue.kind+' · '+labels[issue.reason])));
      if(!result.issues.length)findings.append(element('li','','Aucun problème détecté dans ce lot.'));
    }catch(error){checkStatus.textContent=error.message;}
    finally{checkButton.disabled=continueButton.disabled=false;}
  }
  async function checkOrphans(cursor){
    orphanButton.disabled=orphanNext.disabled=orphanKind.disabled=true;
    orphanStatus.textContent='Vérification en cours…';
    try{
      const query=new URLSearchParams({kind:orphanKind.value});
      if(cursor)query.set('continuation',cursor);
      const result=await admin('/orphans?'+query);
      orphanCursor=result.next;orphanNext.hidden=!orphanCursor;
      orphanStatus.textContent=result.checked+' objet(s) vérifié(s) sur cette page.';
      orphanList.replaceChildren(...result.suspects.map(item=>element('li','',item.key+' · '+bytes(item.size))));
      if(!result.suspects.length)orphanList.append(element('li','','Aucun objet sans référence repéré sur cette page.'));
    }catch(error){orphanStatus.textContent=error.message;}
    finally{orphanButton.disabled=orphanNext.disabled=orphanKind.disabled=false;}
  }
  let reportRequest=0;
  let operationRequest=0;
  async function drawOperations(){
    const request=++operationRequest;
    operationStatus.textContent='Chargement…';
    operations.replaceChildren();
    try{
      const {requests,playlists,jams}=await admin('/social-operations');
      if(request!==operationRequest)return;
      operationStatus.textContent='';
      const entries=[
        ...requests.map(({sender,recipient,a,b})=>({label:'Demande de @'+sender+' vers @'+recipient,data:{type:'friend',a,b}})),
        ...playlists.map(({name,handle,id})=>({label:name+' · invitation de @'+handle,data:{type:'playlist',id,handle}})),
        ...jams.map(({host,count,id})=>({label:'Jam de @'+host+' · '+count+' participant(s)',data:{type:'jam',id}}))
      ];
      for(const entry of entries){
        const row=element('li','social-card','');
        const caption=entry.data.type==='jam'?'Fermer le Jam':'Annuler l’invitation';
        const action=button(caption,async()=>{
          if(!confirm(caption+' ?'))return;
          action.disabled=true;
          try{await admin('/social-operations',{method:'POST',body:JSON.stringify(entry.data)});await drawOperations();}
          catch(error){operationStatus.textContent=error.message;action.disabled=false;}
        });
        row.append(element('strong','',entry.label),action);
        operations.append(row);
      }
      if(!entries.length)operations.append(element('li','','Aucune invitation ou session en cours.'));
    }catch(error){if(request===operationRequest)operationStatus.textContent=error.message;}
  }
  async function drawReports(){
    const request=++reportRequest;
    reportList.replaceChildren();
    reportStatus.textContent='Chargement…';
    try{
      const {reports}=await admin('/social-reports');
      if(request!==reportRequest)return;
      reportStatus.textContent='';
      const reasons={harassment:'Harcèlement',spam:'Spam',impersonation:'Usurpation d’identité',other:'Autre'};
      for(const report of reports){
        const row=element('li','social-card','');
        row.append(element('strong','','@'+report.handle),element('small','',reasons[report.category]||'Autre'));
        if(report.status==='pending'){
          for(const [decision,label] of [['resolved','Marquer traité'],['dismissed','Classer']]){
            row.append(button(label,async()=>{
              for(const control of row.querySelectorAll('button'))control.disabled=true;
              try{await admin('/social-reports',{method:'POST',body:JSON.stringify({id:report.id,decision})});await drawReports();}
              catch(error){reportStatus.textContent=error.message;for(const control of row.querySelectorAll('button'))control.disabled=false;}
            }));
          }
        }else row.append(element('small','',report.status==='resolved'?'Traité':'Classé'));
        const restricted=report.restriction==='restricted';
        const restrict=button(restricted?'Rétablir l’accès social':'Suspendre l’accès social',async()=>{
          if(!confirm((restricted?'Rétablir':'Suspendre')+' l’accès social de @'+report.handle+' ?'))return;
          restrict.disabled=true;
          try{await admin('/social-restriction',{method:'POST',body:JSON.stringify({id:report.id,enabled:!restricted})});await drawReports();}
          catch(error){reportStatus.textContent=error.message;restrict.disabled=false;}
        });
        row.append(restrict);
        reportList.append(row);
      }
      if(!reports.length)reportList.append(element('li','','Aucun signalement.'));
    }catch(error){if(request===reportRequest)reportStatus.textContent=error.message;}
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
  if(new URLSearchParams(location.search).get('admin')==='library')void open();
  login.onsubmit=async event=>{
    event.preventDefault();
    const input=$('library-password');
    const password=input.value;input.value='';
    try{await admin('/login',{method:'POST',body:JSON.stringify({password})});window.dispatchEvent(new Event('spicify:admin-session'));await open();}
    catch(error){status.textContent=error.message;}
  };
  $('library-logout').onclick=async()=>{
    try{await admin('/logout',{method:'POST'});window.dispatchEvent(new Event('spicify:admin-session'));await open();}
    catch(error){status.textContent=error.message;}
  };
  async function refresh(reloadCatalogue=false){
    const data=await admin('/tracks');
    rows=data.tracks;revision++;
    const present=new Set(rows.filter(row=>!row.deleting).map(row=>row.id));
    for(const id of marked)if(!present.has(id))marked.delete(id);
    cloud=data.cloud;
    body.hidden=false;login.hidden=true;$('library-logout').hidden=!cloud;
    $('library-publication-setting').hidden=!cloud;
    status.textContent='';
    $('library-bulk').hidden=!cloud;
    const formats=[...new Set(rows.map(track=>track.mime).filter(Boolean))].sort();
    const format=$('library-format');
    const choice=format.value;
    format.replaceChildren(new Option('Tous les formats',''),...formats.map(type=>new Option(type,type)));
    if(formats.includes(choice))format.value=choice;
    showOverview(data);
    if(groupTypes.has(activeSection))drawGroups();
    else if(activeSection!=='catalogue'&&activeSection!=='trash'&&activeSection!=='duplicates')activate(activeSection);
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
  function showOverview(data){
    const overview=$('library-overview'),report=$('library-storage-details');
    const published=rows.filter(row=>row.published&&!row.archived).length;
    const archived=rows.filter(row=>row.archived).length;
    overview.replaceChildren();
    for(const [label,value] of [['Titres indexés',rows.length],['Publiés',published],['Privés',rows.length-published-archived],['En corbeille',archived]]){
      const metric=element('section','library-metric','');
      metric.append(element('strong','',String(value)),element('span','',label));overview.append(metric);
    }
    const stats=data.storage||{};
    report.replaceChildren(
      element('p','','Fichiers audio gérés : '+(stats.audio||0)+' · Pochettes : '+(stats.covers||0)),
      element('p','','Espace restant selon le quota : '+bytes(Math.max(0,data.quota-data.used))),
      element('p','','Espace occupé par la corbeille : '+bytes(stats.archivedBytes||0))
    );
    for(const [type,size] of Object.entries(stats.formats||{}))report.append(element('p','',type+' · '+bytes(size)));
  }
  function drawGroups(){
    const container=$('library-groups'),groups=new Map();
    for(const row of rows){
      if(row.archived)continue;
      const name=row[groupKey];
      if(!name)continue;
      groups.set(name,(groups.get(name)||0)+1);
    }
    const heading=element('h3','',tabs.find(([key])=>key===groupKey)[1]);
    const links=[...groups].sort(([a],[b])=>a.localeCompare(b,uiLanguage)).slice(0,200).map(([name,count])=>
      button(name+' · '+count,()=>{activate('catalogue');filter.value=name;drawRows();}));
    container.replaceChildren(heading,...links);
    if(!links.length)container.append(element('p','','Aucune métadonnée disponible.'));
  }
  let similarityRevision=-1,similar=new Set(),searchIndex=new Map();
  function indexRows(){
    if(similarityRevision===revision)return;
    similarityRevision=revision;similar=new Set();searchIndex=new Map();
    const groups=new Map();
    for(const row of rows){
      searchIndex.set(row.id,normalize([row.title,row.artist,row.album,row.genre,row.year,row.isrc,...(row.guestArtists||[])].filter(Boolean).join(' ')));
      if(row.archived||!row.title||!row.artist||!row.duration)continue;
      const key=normalize(row.title)+'|'+normalize(row.artist);
      const group=groups.get(key)||[];
      for(const previous of group)if(Math.abs(previous.duration-row.duration)<=2){similar.add(previous.id);similar.add(row.id);}
      group.push(row);groups.set(key,group);
    }
  }
  function drawRows(){
    indexRows();
    const terms=normalize(filter.value.trim()).split(/\s+/).filter(Boolean);
    const mode=visibility.value;
    const matches=rows.filter(row=>{
      if(mode==='archived'?!row.archived:row.archived)return false;
      if(mode==='private'&&row.published||mode==='published'&&!row.published)return false;
      const format=$('library-format').value;
      if(format&&row.mime!==format)return false;
      const missing=$('library-missing').value;
      if(missing==='cover'&&row.artwork||missing==='album'&&row.album||missing==='year'&&row.year||missing==='similar'&&!similar.has(row.id))return false;
      return terms.every(term=>searchIndex.get(row.id).includes(term));
    });
    const sort=$('library-sort').value;
    matches.sort((a,b)=>sort==='size'?(b.size||0)-(a.size||0):sort==='added'?String(b.addedAt||'').localeCompare(String(a.addedAt||'')):String(a[sort]||'').localeCompare(String(b[sort]||''),uiLanguage));
    const maxPage=Math.max(0,Math.ceil(matches.length/pageSize)-1);
    page=Math.min(page,maxPage);
    shown=matches.slice(page*pageSize,(page+1)*pageSize);
    $('library-page-prev').disabled=page===0;
    $('library-page-next').disabled=page===maxPage;
    $('library-page-status').textContent='Page '+(page+1)+' / '+(maxPage+1)+' · '+matches.length+' titre(s)';
    const output=shown.map(track=>{
      const row=element('div','managed-track','');
      if(cloud&&!track.deleting){
        const select=element('input','','');select.type='checkbox';select.checked=marked.has(track.id);
        select.setAttribute('aria-label','Sélectionner '+track.title);
        select.onchange=()=>{
          if(select.checked&&marked.size>=100){select.checked=false;notice('Sélection limitée à 100 titres.');return;}
          if(select.checked)marked.add(track.id);else marked.delete(track.id);
          syncSelection();
        };
        row.append(select);
      }
      if(track.artwork){const img=element('img','','');img.src=track.artwork;img.alt='';img.loading='lazy';row.append(img);}
      const copy=element('div','managed-copy','');
      copy.append(element('strong','track-title',track.title),element('span','track-meta',[track.artist,track.album,track.genre,track.year,track.archivedAt&&new Date(track.archivedAt).toLocaleDateString(uiLanguage)].filter(Boolean).join(' · ')));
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
    syncSelection();
  }
  function syncSelection(){
    $('library-selection-count').textContent=marked.size+' sélectionné(s)';
    const action=$('library-bulk-action').value;
    $('library-bulk-field').hidden=$('library-bulk-value').hidden=action!=='metadata';
    $('library-bulk-apply').disabled=!marked.size||!action;
  }
  const rerender=()=>{page=0;drawRows();};
  filter.oninput=rerender;visibility.onchange=rerender;
  for(const id of ['library-sort','library-format','library-missing'])$(id).onchange=rerender;
  $('library-page-prev').onclick=()=>{page--;drawRows();};
  $('library-page-next').onclick=()=>{page++;drawRows();};
  $('library-bulk-action').onchange=syncSelection;
  $('library-pick-page').onclick=()=>{for(const row of shown)if(!row.deleting&&marked.size<100)marked.add(row.id);drawRows();};
  $('library-clear-selection').onclick=()=>{marked.clear();drawRows();};
  $('library-bulk-apply').onclick=async()=>{
    const chooser=$('library-bulk-action');
    const action=chooser.value;
    const ids=[...marked];
    if(!action||!ids.length)return;
    const fields=action==='metadata'?{[$('library-bulk-field').value]:$('library-bulk-value').value}:undefined;
    const preview=chooser.selectedOptions[0].textContent+(fields?' · nouvelle valeur : '+Object.values(fields)[0]:'');
    if(!confirm(preview+' · '+ids.length+' titre(s). Confirmer ?'))return;
    $('library-bulk-apply').disabled=true;
    try{
      const result=await admin('/bulk',{method:'PATCH',body:JSON.stringify({ids,action,fields})});
      marked.clear();await refresh(true);status.textContent=result.updated+' titre(s) modifié(s).';
    }catch(error){showError(error);}
    finally{syncSelection();}
  };
  async function mutate(id,fields){
    try{await admin('/tracks/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(fields)}); await refresh(true);}
    catch(error){showError(error);}
  }
  let deleting;
  function remove(track){
    deleting=track;
    $('library-delete-instruction').textContent='Pour effacer définitivement le fichier cloud, recopie « '+track.title+' ».';
    $('library-delete-answer').value='';
    $('library-delete-result').textContent='';
    $('library-delete-confirm').showModal();
  }
  $('library-delete-form').onsubmit=async event=>{
    event.preventDefault();
    const track=deleting,submit=event.submitter;
    if(!track||$('library-delete-answer').value.trim()!==track.title){
      $('library-delete-result').textContent='Le titre saisi ne correspond pas.';return;
    }
    submit.disabled=true;
    try{
      await admin('/tracks/'+encodeURIComponent(track.id),{method:'DELETE'});
      $('library-delete-confirm').close();
      await refresh(true);
    }catch(error){await refresh().catch(()=>{});$('library-delete-result').textContent=error.message;showError(error);}
    finally{submit.disabled=false;}
  };
  async function editTrack(track){
    selected=track;
    for(const key of ['title','artist','album','genre','year','albumArtist','trackNumber','discNumber'])edit.elements[key].value=track[key]??'';
    edit.elements.guestArtists.value=(track.guestArtists||[]).join('; ');
    edit.elements.lyrics.value='';
    edit.elements.lyrics.disabled=true;
    try{
      const details=await admin('/tracks/'+encodeURIComponent(track.id));
      if(selected!==track)return;
      edit.elements.lyrics.value=details.lyrics||'';
      edit.elements.lyrics.disabled=false;
    }catch(error){showError(error);}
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
      const {lyrics,...tags}=fields;
      const data={fields:tags,lyrics};
      const cover=$('library-cover-upload').files[0];
      if(cover)data.cover=await readPicture(cover);
      else if($('library-remove-cover').checked)data.cover=null;
      await admin('/tracks/'+encodeURIComponent(selected.id),{method:'PATCH',body:JSON.stringify(data)});
      editor.close();await refresh(true);
    }catch(error){$('library-edit-feedback').textContent=error.message;}
    finally{if(submit)submit.disabled=false;}
  };
  const pauseButton=$('library-pause'),cancelButton=$('library-cancel'),retryButton=$('library-retry');
  let batch;
  const bytes=value=>new Intl.NumberFormat(uiLanguage,{maximumFractionDigits:1}).format(value>=1048576?value/1048576:value/1024)+(value>=1048576?' Mio':' Kio');
  function transfer(item,autoPublish,report){
    return new Promise((resolve,reject)=>{
      const xhr=item.xhr=new XMLHttpRequest();
      xhr.open('POST','/api/admin/library/upload');
      xhr.setRequestHeader('x-spicify-local','1');xhr.setRequestHeader('x-spicify-library','1');
      xhr.setRequestHeader('x-spicify-filename',encodeURIComponent(item.file.name));
      xhr.setRequestHeader('x-spicify-auto-publish',autoPublish?'1':'0');
      xhr.setRequestHeader('Content-Type','application/octet-stream');
      xhr.timeout=240000;
      const start=performance.now();
      xhr.upload.onprogress=event=>{
        if(!event.lengthComputable)return;
        const seconds=Math.max(.15,(performance.now()-start)/1000);
        const speed=event.loaded/seconds;
        const remaining=speed>0?Math.ceil((event.total-event.loaded)/speed):0;
        report(Math.min(.97,event.loaded/event.total*.97),bytes(speed)+'/s · ~'+remaining+' s');
      };
      xhr.upload.onload=()=>{item.phase='committing';report(.98,'Vérification et publication');syncUploadButtons();};
      xhr.onabort=()=>reject(Object.assign(Error('Import annulé.'),{cancelled:true}));
      xhr.onerror=xhr.ontimeout=()=>reject(Error('Transfert interrompu. Consulte le catalogue avant de relancer.'));
      xhr.onload=()=>{
        let data;
        try{data=JSON.parse(xhr.responseText);}catch{}
        if(xhr.status>=200&&xhr.status<300&&data?.id)resolve(data);
        else reject(Error(data?.error||'Import impossible.'));
      };
      xhr.send(item.file);
    });
  }
  function syncUploadButtons(){
    const items=batch?.items||[];
    const busy=batch&&!batch.done&&!batch.finishing;
    pauseButton.disabled=!busy||!items.some(item=>item.phase==='waiting');
    pauseButton.textContent=batch?.paused?'Reprendre la file':'Suspendre la file';
    cancelButton.disabled=!busy||!items.some(item=>['waiting','sending'].includes(item.phase));
    retryButton.disabled=!batch?.done||!items.some(item=>['failed','cancelled'].includes(item.phase));
    $('library-logout').disabled=Boolean(batch&&!batch.done);
  }
  function reportItem(item,amount,label){
    progress.value+=amount-item.amount;item.amount=amount;item.state.textContent=label;
  }
  async function finishBatch(current){
    current.finishing=true;syncUploadButtons();
    const imported=current.items.filter(item=>item.phase==='done');
    const countPublished=imported.filter(item=>item.published).length;
    const summary=imported.length+' / '+current.items.length+' importés'+(cloud?' · '+countPublished+' publiés':'');
    try{await refresh(true);status.textContent=summary;}
    catch(error){status.textContent=summary+' · Actualisation indisponible : '+error.message;}
    finally{
      current.done=true;current.finishing=false;
      publication.disabled=$('library-files').disabled=$('library-folder').disabled=false;
      $('library-files').value=$('library-folder').value='';
      syncUploadButtons();
    }
  }
  async function uploadItem(current,item){
    item.phase='sending';current.active++;
    try{
      const track=await transfer(item,current.autoPublish,(amount,label)=>reportItem(item,amount,label));
      item.phase='done';item.published=cloud&&track.published===true;
      reportItem(item,1,item.published?'Importé et publié':cloud?'Importé en privé':'Importé');
      if(item.published)updatePublicCatalogueTrack(track);
    }catch(error){
      if(item.phase!=='done'){
        item.phase=error.cancelled?'cancelled':'failed';reportItem(item,1,error.message);
      }
    }finally{
      item.xhr=null;current.active--;pump(current);
    }
  }
  function pump(current){
    if(current!==batch||current.done||current.finishing)return;
    const waiting=current.items.filter(item=>item.phase==='waiting');
    if(!current.paused){
      for(const item of waiting.slice(0,Math.max(0,3-current.active)))void uploadItem(current,item);
    }
    if(!current.active&&!current.items.some(item=>item.phase==='waiting'))void finishBatch(current);
    syncUploadButtons();
  }
  function importFiles(input){
    if(batch&&!batch.done)return;
    const files=[...input].filter(file=>/\.(?:mp3|flac|wav|aiff?|m4a|mp4|aac|wma|ogg|oga|opus)$/i.test(file.name));
    if(!files.length){status.textContent='Aucun fichier audio pris en charge.';return;}
    if(files.length>1000){status.textContent='Choisis au maximum 1 000 fichiers par lot.';return;}
    const items=files.map(file=>{
      const line=element('li','library-upload-item','');
      const state=element('span','','En attente');
      line.append(element('strong','',file.name),element('small','',bytes(file.size)),state);
      return {file,line,state,amount:0,phase:'waiting'};
    });
    batch={items,autoPublish:publication.checked,active:0,paused:false};
    publication.disabled=$('library-files').disabled=$('library-folder').disabled=true;
    progress.hidden=false;progress.max=items.length;progress.value=0;
    $('library-import-results').replaceChildren(...items.map(item=>item.line));
    activate('import');pump(batch);
  }
  pauseButton.onclick=()=>{if(batch&&!batch.done){batch.paused=!batch.paused;pump(batch);}};
  cancelButton.onclick=()=>{
    if(!batch||batch.done)return;
    batch.paused=true;
    for(const item of batch.items){
      if(item.phase==='waiting'){item.phase='cancelled';reportItem(item,1,'Import annulé.');}
    }
    for(const item of batch.items)if(item.phase==='sending')item.xhr?.abort();
    pump(batch);
  };
  retryButton.onclick=()=>{
    if(batch?.done)importFiles(batch.items.filter(item=>['failed','cancelled'].includes(item.phase)).map(item=>item.file));
  };
  $('library-folder-label').hidden=!('webkitdirectory' in $('library-folder'));
  for(const id of ['library-files','library-folder'])$(id).onchange=event=>importFiles(event.currentTarget.files);
  drop.ondragover=event=>{event.preventDefault();drop.classList.add('is-dragging');};
  drop.ondragleave=()=>drop.classList.remove('is-dragging');
  drop.ondrop=event=>{event.preventDefault();drop.classList.remove('is-dragging');importFiles(event.dataTransfer.files);};
  panel.addEventListener('cancel',event=>{
    if(batch&&!batch.done&&!confirm('Fermer la fenêtre ? La file d’import continuera.'))event.preventDefault();
  });

  const useBackup=()=>window.spicifyBackup;
  $('personal-backup').onclick=()=>useBackup().download().catch(showError);
  $('personal-restore').onchange=async event=>{
    const file=event.target.files[0];event.target.value='';
    if(!file||!confirm('Fusionner cette sauvegarde avec tes données actuelles ?'))return;
    try{await useBackup().restore(file);status.textContent='Sauvegarde restaurée.';}
    catch(error){showError(error);}
  };
  const selectedOnly=element('input','','');selectedOnly.type='checkbox';
  const selectScope=element('label','','');
  selectScope.append(selectedOnly,document.createTextNode(' Limiter aux titres sélectionnés dans le catalogue'));
  $('metadata-restore').closest('label').after(selectScope);
  async function metadataDigest(items){
    const buffer=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(items)));
    return Array.from(new Uint8Array(buffer),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  $('metadata-backup').onclick=async()=>{
    try{
      const items=await admin('/metadata');
      useBackup().saveJson('spicify-metadonnees.json',{format:'spicify-metadata',version:2,createdAt:new Date().toISOString(),
        checksum:await metadataDigest(items),items});
    }
    catch(error){showError(error);}
  };
  $('metadata-restore').onchange=async event=>{
    const file=event.target.files[0];event.target.value='';
    if(!file)return;
    try{
      const data=await useBackup().readJson(file);
      if(data.format!=='spicify-metadata'||![1,2].includes(data.version)||!Array.isArray(data.items))throw Error('Sauvegarde de métadonnées invalide.');
      if(data.version===2&&await metadataDigest(data.items)!==data.checksum)throw Error('Le contenu de la sauvegarde ne correspond pas à sa somme de contrôle.');
      const items=selectedOnly.checked?data.items.filter(item=>marked.has(item?.id)):data.items;
      if(!items.length){status.textContent='Aucun titre à restaurer dans cette sélection.';return;}
      const request={method:'POST',body:JSON.stringify(items)};
      const preview=await admin('/metadata/preview',request);
      const description=preview.willRestore+' titre(s) à restaurer · '+preview.existing+' déjà renseigné(s) · '+
        preview.missing+' absent(s) · '+preview.invalid+' invalide(s).';
      status.textContent=description;
      if(!preview.willRestore||!confirm(description+' Appliquer cette fusion ?'))return;
      const result=await admin('/metadata',request);
      await refresh(true);status.textContent=result.restored+' titre(s) restauré(s).';
    }catch(error){showError(error);}
  };
})();
