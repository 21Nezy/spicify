(() => {
  const local=(fr,en)=>uiLanguage==='en'?en:fr;
  const dialog=element('dialog','studio-design social-dialog','');
  const title=element('h2','',local('Notifications sociales','Social notifications'));
  title.id='social-notifications-title';dialog.setAttribute('aria-labelledby',title.id);
  const list=element('ul','studio-home-order',''),filters=element('div','studio-fields','');
  const status=element('p','studio-status','');status.setAttribute('role','status');
  const button=(label,action)=>{
    const node=element('button','',label);node.type='button';node.onclick=action;return node;
  };
  const types={
    friend:{label:local('Demandes d’amis','Friend requests'),open:handle=>window.spicifySocialProfile(handle)},
    playlist:{label:local('Invitations aux playlists','Playlist invitations'),open:()=>window.spicifyCollaborativePlaylists()},
    jam:{label:local('Invitations Jam','Jam invitations'),open:()=>window.spicifyOpenJam()}
  };
  let generation=0, items=[], key, preferences, seen;
  const refresh=async()=>{
    const opened=++generation;
    status.textContent=local('Chargement…','Loading…');
    try{
      const response=await window.spicifySocialRequest('notifications',{});
      if(generation!==opened||!dialog.open)return;
      key='social-notifications-'+response.handle;
      const settings=read(key,{});
      preferences=settings?.preferences||{};
      seen=new Set(Array.isArray(settings?.seen)?settings.seen:[]);
      items=response.notifications;
      status.textContent='';
      draw();
    }catch(error){if(generation===opened&&dialog.open)status.textContent=error.message;}
  };
  const persist=()=>save(key,{preferences,seen:[...seen].slice(-250)});
  function draw(){
    filters.replaceChildren();
    for(const [type,definition] of Object.entries(types)){
      const field=element('label','studio-field',definition.label),check=element('input','','');
      check.type='checkbox';check.checked=preferences[type]!==false;
      check.onchange=()=>{
        preferences[type]=check.checked;persist();drawList();
      };
      field.append(check);filters.append(field);
    }
    drawList();
  }
  function drawList(){
    list.replaceChildren();
    for(const item of items){
      if(!Object.hasOwn(types,item.type)||preferences[item.type]===false)continue;
      const type=types[item.type],id=item.type+':'+item.id;
      const row=element('li','social-card','');
      row.append(element('strong','',type.label+' · '+item.label),
        element('small','',seen.has(id)?local('Lue','Read'):local('Nouvelle','New')),
        button(local('Ouvrir','Open'),()=>{
          seen.add(id);persist();dialog.close();type.open(item.label);
        }));
      if(!seen.has(id))row.append(button(local('Marquer comme lue','Mark as read'),()=>{
        seen.add(id);persist();drawList();
      }));
      list.append(row);
    }
    if(!list.childElementCount)list.append(element('li','',local('Aucune notification.','No notifications.')));
  }
  const header=element('div','studio-title','');
  header.append(title,button(local('Actualiser','Refresh'),refresh),button(local('Fermer','Close'),()=>dialog.close()));
  dialog.append(header,filters,status,list);document.body.append(dialog);
  dialog.addEventListener('close',()=>{generation++;});
  window.spicifyOpenSocialNotifications=()=>{
    filters.replaceChildren();list.replaceChildren();
    if(!dialog.open)dialog.showModal();
    void refresh();
  };
})();
