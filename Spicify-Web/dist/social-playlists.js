(() => {
  const local=(fr,en)=>uiLanguage==='en'?en:fr;
  const dialog=element('dialog','studio-design social-dialog','');
  const title=element('h2','',local('Playlists collaboratives','Collaborative playlists'));
  title.id='collaboration-title';
  dialog.setAttribute('aria-labelledby',title.id);
  const status=element('p','studio-status','');status.setAttribute('role','status');
  const head=element('div','studio-title','');
  const body=element('div','','');
  const draft=element('div','','');
  let generation=0,busy=false;
  function button(label,action){
    const node=element('button','',label);node.type='button';node.onclick=action;return node;
  }
  const form=(label,placeholder,handler,max=80)=>{
    const node=element('form','studio-utility',''),input=element('input','','');
    input.required=true;input.maxLength=max;input.placeholder=placeholder;input.setAttribute('aria-label',placeholder);
    node.append(input,element('button','',label));
    node.onsubmit=event=>{event.preventDefault();handler(input.value.trim());};
    return node;
  };
  async function load(route,request,update){
    if(busy)return;
    const opened=generation;
    busy=true;body.inert=true;status.textContent='';
    let response;
    try{response=await window.spicifySocialRequest(route,request);}
    catch(error){if(opened===generation&&dialog.open)status.textContent=error.message;return;}
    finally{if(opened===generation){busy=false;body.inert=false;}}
    if(opened===generation&&dialog.open)update(response);
  }
  function list(){
    load('playlists',{},response=>{
      draft.replaceChildren();
      const create=form(local('Créer','Create'),local('Nom de la playlist','Playlist name'),
        name=>load('playlist-create',{name},result=>open(result.playlist.id)));
      const rows=element('ul','studio-home-order','');
      for(const entry of response.playlists){
        const row=element('li','social-card','');
        row.append(element('strong','',entry.name),element('small','',entry.invited?local('Invitation','Invitation'):String(entry.count)),
          button(local('Ouvrir','Open'),()=>open(entry.id)));rows.append(row);
      }
      if(!rows.childElementCount)rows.append(element('li','',local('Aucune playlist collaborative.','No collaborative playlists.')));
      body.replaceChildren(create,rows,draft);
    });
  }
  function open(id){
    load('playlist-open',{id},({playlist})=>{
      const {role,revision,invited}=playlist;
      function change(action,payload={}){
        load('playlist-change',{id,revision,action,...payload},()=>{
          if(['leave','delete'].includes(action))list();else open(id);
        });
      }
      const actions=element('div','studio-toolbar','');
      actions.append(button(local('Retour','Back'),list),button(local('Actualiser','Refresh'),()=>open(id)));
      if(!invited)actions.append(button(local('Partager le lien privé','Share private link'),()=>window.spicifyShare?.('playlist',id,playlist.name,dialog)));
      const roleNames={owner:local('Propriétaire','Owner'),admin:local('Admin','Admin'),
        editor:local('Édition','Editor'),reader:local('Lecture','Reader')};
      const heading=element('h3','',playlist.name+' · '+roleNames[role]);
      body.replaceChildren(actions,heading,draft);
      draft.replaceChildren();
      if(invited){
        draft.append(button(local('Accepter l’invitation','Accept invitation'),()=>change('accept')),
          button(local('Refuser','Decline'),()=>change('leave')));
        return;
      }
      if(role==='owner')actions.append(button(local('Supprimer','Delete'),()=>{
        if(confirm(local('Supprimer cette playlist collaborative ?','Delete this collaborative playlist?')))change('delete');
      }));
      else actions.append(button(local('Quitter la playlist','Leave playlist'),()=>change('leave')));
      if(playlist.canUndo)actions.append(button(local('Annuler la dernière modification des titres','Undo last track change'),()=>{
        if(confirm(local('Restaurer la liste de titres précédente ?','Restore the previous track list?')))change('undo');
      }));
      const edit=role!=='reader';
      const manage=role==='owner'||role==='admin';
      const mine=new Map(tracks().filter(track=>!track.local).map(track=>[track.id,track]));
      const songs=element('ol','studio-home-order','');
      for(const entry of playlist.tracks){
        const row=element('li','social-card','');
        row.append(element('strong','',entry.title+' · '+entry.artist));
        if(mine.has(entry.id))row.append(button(local('Écouter','Play'),()=>playTrack(mine.get(entry.id))));
        if(edit)for(const [action,caption] of [['up',local('Monter','Move up')],['down',local('Descendre','Move down')],['remove',local('Retirer','Remove')]]){
          const control=button(caption,()=>change(action,{track:entry.id}));
          control.setAttribute('aria-label',caption+' · '+entry.title);
          row.append(control);
        }
        songs.append(row);
      }
      draft.append(songs);
      if(edit){
        const picker=element('select','','');
        picker.setAttribute('aria-label',local('Résultats du catalogue','Catalogue results'));
        const search=element('input','','');search.type='search';search.maxLength=100;
        search.placeholder=local('Rechercher un morceau','Search for a track');search.setAttribute('aria-label',search.placeholder);
        const add=button(local('Ajouter','Add'),()=>{if(picker.value)change('add',{track:picker.value});});
        function choices(){
          const term=normalize(search.value.trim());
          const result=[];
          for(const track of mine.values()){
            if(normalize(track.title+' '+track.artist).includes(term))result.push(new Option(track.title+' · '+track.artist,track.id));
            if(result.length>=30)break;
          }
          picker.replaceChildren(...result);add.disabled=!result.length;
        }
        search.oninput=choices;choices();
        const controls=element('div','studio-toolbar','');controls.append(search,picker,add);draft.append(controls);
      }
      if(manage){
        const roles=()=> {
          const select=element('select','','');
          select.setAttribute('aria-label',local('Rôle','Role'));
          for(const item of role==='owner'?['reader','editor','admin']:['reader','editor'])select.add(new Option(roleNames[item],item));
          return select;
        };
        const inviteRole=roles();
        const invite=form(local('Inviter','Invite'),local('Pseudonyme de ton ami','Friend username'),
          handle=>change('invite',{handle,role:inviteRole.value}),36);
        invite.prepend(inviteRole);
        const rename=form(local('Renommer','Rename'),local('Nouveau nom','New name'),name=>change('rename',{name}));
        const members=element('ul','studio-home-order','');
        for(const entry of playlist.members){
          const row=element('li','social-card','');
          row.append(element('strong','','@'+entry.handle+' · '+roleNames[entry.role]+(entry.pending?local(' · En attente',' · Pending'):'')));
          if(role==='owner'||entry.role!=='admin'){
            const select=roles();
            select.value=entry.role;
            row.append(select,button(local('Modifier le rôle','Change role'),()=>change('role',{handle:entry.handle,role:select.value})),
              button(local('Retirer le membre','Remove member'),()=>change('remove-member',{handle:entry.handle})));
          }
          members.append(row);
        }
        draft.append(rename,invite,members);
      }
      if(playlist.history?.length){
        const section=element('details','studio-utility','');
        const history=element('ol','studio-home-order','');
        section.append(element('summary','',local('Historique des titres','Track history')),history);
        const labels={add:local('Ajout','Added'),remove:local('Retrait','Removed'),up:local('Déplacement','Moved'),
          down:local('Déplacement','Moved'),undo:local('Restauration','Restored')};
        const date=new Intl.DateTimeFormat(uiLanguage,{dateStyle:'short',timeStyle:'short'});
        for(const entry of playlist.history){
          const caption=[labels[entry.action],entry.track?.title,'@'+entry.actor,date.format(new Date(entry.at))].filter(Boolean).join(' · ');
          history.append(element('li','',caption));
        }
        draft.append(section);
      }
    });
  }
  head.append(title,button(local('Fermer','Close'),()=>dialog.close()));
  dialog.append(head,status,body);document.body.append(dialog);
  dialog.addEventListener('close',()=>{generation++;busy=false;body.inert=false;});
  window.spicifyCollaborativePlaylists=id=>{
    generation++;busy=false;body.inert=false;body.replaceChildren();if(!dialog.open)dialog.showModal();
    if(typeof id==='string')open(id);else list();
  };
})();
