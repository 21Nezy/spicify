(() => {
  const menu=$('account-menu');
  const dialog=element('dialog','studio-design social-dialog','');
  const local=(fr,en)=>uiLanguage==='en'?en:fr;
  const title=element('h2','',local('Communauté','Community'));
  title.id='social-title';
  dialog.setAttribute('aria-labelledby',title.id);
  const makeButton=(label,action)=>{
    const node=element('button','',label);
    node.type='button';node.onclick=action;return node;
  };
  const header=element('div','studio-title','');
  header.append(title,makeButton(local('Playlists collaboratives','Collaborative playlists'),()=>{
    dialog.close();window.spicifyCollaborativePlaylists?.();
  }),makeButton('Jam',()=>{
    dialog.close();window.spicifyOpenJam?.();
  }),makeButton(local('Fermer','Close'),()=>dialog.close()));
  const status=element('p','studio-status','');status.setAttribute('role','status');
  const body=element('div','','');
  const connect=makeButton('Spicify Connect',()=>{dialog.close();$('open-connect').click();});
  connect.hidden=true;
  const profile=element('form','studio-utility','');
  const identity=element('h3','','');
  const bio=element('textarea','','');
  bio.maxLength=240;bio.rows=2;
  const color=element('input','','');color.type='color';
  const discovery=element('input','','');discovery.type='checkbox';
  const shareActivity=element('input','','');shareActivity.type='checkbox';
  const privateSession=element('input','','');privateSession.type='checkbox';
  const blend=element('input','','');blend.type='checkbox';
  const field=(caption,control)=>{
    const node=element('label','studio-field',caption);
    node.append(control);return node;
  };
  const submit=element('button','',local('Enregistrer mon profil','Save my profile'));
  const imageValues={};
  const previews={};
  function previewImage(key,value){
    const image=previews[key];
    image.hidden=!value;
    if(value)image.src=value;
    else image.removeAttribute('src');
  }
  async function preparePicture(file,width,height,limit){
    if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>6*1024*1024)
      throw Error(local('Choisis une image JPEG, PNG ou WebP de 6 Mio maximum.','Choose a JPEG, PNG or WebP of up to 6 MiB.'));
    const bitmap=await createImageBitmap(file,{resizeWidth:640,resizeQuality:'medium'});
    try{
      if(bitmap.height>4096)throw Error(local('Image trop haute.','Image is too tall.'));
      const canvas=document.createElement('canvas');
      canvas.width=width;canvas.height=height;
      const ctx=canvas.getContext('2d');
      const scale=Math.max(width/bitmap.width,height/bitmap.height);
      ctx.fillStyle='#242438';ctx.fillRect(0,0,width,height);
      ctx.drawImage(bitmap,(width-bitmap.width*scale)/2,(height-bitmap.height*scale)/2,bitmap.width*scale,bitmap.height*scale);
      for(const quality of [.84,.65,.45,.26,.12]){
        const result=canvas.toDataURL('image/jpeg',quality);
        if(result.length<=limit)return result;
      }
      throw Error(local('Image trop grande.','Image is too large.'));
    }finally{bitmap.close();}
  }
  const pictures=element('div','social-pictures','');
  for(const [key,text,width,height,limit] of [
    ['avatar',local('Photo de profil','Profile photo'),144,144,18000],
    ['banner',local('Bannière','Banner'),448,144,42000]
  ]){
    const input=element('input','','');input.type='file';input.accept='image/jpeg,image/png,image/webp';
    const image=new Image();image.alt='';image.className='social-'+key;image.hidden=true;
    previews[key]=image;
    let request=0;
    input.onchange=async()=>{
      const file=input.files[0];input.value='';
      if(!file)return;
      const opened=generation,version=++request;
      try{
        const value=await preparePicture(file,width,height,limit);
        if(opened===generation&&request===version){imageValues[key]=value;previewImage(key,value);}
      }catch(error){if(opened===generation&&request===version)status.textContent=error.message;}
    };
    const clear=makeButton(local('Retirer','Remove')+' · '+text,()=>{
      request++;imageValues[key]=null;previewImage(key,null);
    });
    const group=element('div','','');group.append(image,field(text,input),clear);pictures.append(group);
  }
  profile.append(identity,pictures,field(local('Présentation','Bio'),bio),field(local('Couleur du profil','Profile color'),color),
    field(local('Autoriser la recherche par pseudonyme et les demandes d’amis','Allow lookup by username and friend requests'),discovery),
    field(local('Partager mes écoutes du catalogue avec mes amis','Share catalogue listening with my friends'),shareActivity),
    field(local('Session privée','Private session'),privateSession),
    field(local('Autoriser Blend à utiliser mes favoris et mon historique du catalogue avec mes amis','Allow Blend to use catalogue favorites and history with friends'),blend),submit);
  const search=element('form','studio-utility','');
  const handle=element('input','','');handle.type='search';handle.maxLength=36;handle.required=true;handle.autocomplete='off';
  search.append(field(local('Pseudonyme exact','Exact username'),handle),element('button','',local('Rechercher','Search')));
  const result=element('div','','');result.setAttribute('aria-live','polite');
  const list=element('ul','studio-home-order','');
  body.append(profile,search,result,element('h3','',local('Amis, demandes et blocages','Friends, requests and blocks')),
    makeButton(local('Actualiser','Refresh'),()=>run('me',{},response=>draw(response.relationships))),list);
  dialog.append(header,status,connect,body);
  document.body.append(dialog);
  let generation=0, busy=false;
  function lock(value){
    busy=value;
    body.inert=value;
    dialog.setAttribute('aria-busy',String(value));
  }
  async function run(route,request,update){
    if(busy)return;
    const opened=generation;
    lock(true);status.textContent='';
    try{
      const value=await window.spicifySocialRequest(route,request);
      if(generation===opened&&dialog.open)update(value);
    }catch(error){
      if(generation===opened&&dialog.open)status.textContent=error.message;
    }finally{
      if(generation===opened)lock(false);
    }
  }
  const actions={
    none:['request','block'],incoming:['accept','decline','block'],outgoing:['cancel','block'],
    friends:['remove','block'],blocked:['unblock']
  };
  const labels={
    request:local('Demander en ami','Send request'),accept:local('Accepter','Accept'),
    decline:local('Refuser','Decline'),cancel:local('Annuler la demande','Cancel request'),
    remove:local('Retirer des amis','Remove friend'),block:local('Bloquer','Block'),unblock:local('Débloquer','Unblock')
  };
  function showResult(response){
    const matches=element('ul','studio-home-order','');
    matches.append(card(response.profile,response.state,true));
    result.replaceChildren(matches);
    result.scrollIntoView({block:'nearest'});
  }
  function showBlend(person,data){
    const box=element('section','studio-utility','');
    const heading=element('h3','','Blend · '+person.name);
    const metric=data.score===null?local('Écoutes insuffisantes pour une comparaison.','Not enough listening data to compare.'):
      local('Goûts en commun','Shared taste')+' · '+data.score+' %';
    const evidence=local('Artistes, genres et titres en commun','Shared artists, genres and tracks')+
      ' · '+[data.artists,data.genres,data.titles].join(' / ');
    box.append(heading,element('p','',metric),element('p','studio-status',evidence));
    const songs=element('ol','studio-home-order','');
    for(const song of data.tracks)songs.append(element('li','',song.title+' · '+song.artist));
    if(data.tracks.length){
      box.append(songs,makeButton(local('Enregistrer cette playlist','Save this playlist'),()=>{
        const ids=data.tracks.map(song=>song.id);
        const playlist=makeLocalPlaylist(('Blend · '+person.name).slice(0,80),ids);
        playlists.push(playlist);save('playlists',playlists);renderPlaylists();
        status.textContent=local('Playlist enregistrée.','Playlist saved.');
      }));
    }
    result.replaceChildren(box);result.scrollIntoView({block:'nearest'});
  }
  function card(person,state,expanded=false){
    const row=element('li','social-card','');
    const description=element('div','','');
    for(const key of ['banner','avatar']){
      if(!person[key])continue;
      const image=new Image();
      image.className='social-'+key;image.alt='';image.src=person[key];description.append(image);
    }
    description.append(element('strong','',person.name),element('small','','@'+person.handle));
    if(person.bio)description.append(element('p','',person.bio));
    if(person.activity){
      description.append(element('p','',local('Écoute ','Playing ')+person.activity.title+' · '+person.activity.artist));
    }
    if(/^#[0-9a-f]{6}$/i.test(person.color||''))row.style.borderInlineStart='3px solid '+person.color;
    row.append(description);
    if(state==='friends'&&!expanded)row.append(makeButton(local('Voir le profil','View profile'),()=>
      run('find',{handle:person.handle},showResult)));
    if(state==='friends')row.append(makeButton('Blend',()=>run('blend',{handle:person.handle},response=>showBlend(person,response))));
    for(const action of actions[state]||[])row.append(makeButton(labels[action],()=>{
      if(action==='block'&&!confirm(local('Bloquer ce compte ?','Block this account?')))return;
      run('relationship',{handle:person.handle,action},response=>{
        result.replaceChildren();draw(response.relationships);
        status.textContent=local('Relation mise à jour.','Relationship updated.');
      });
    }));
    return row;
  }
  const draw=relationships=>{
    list.replaceChildren(...relationships.map(person=>card(person,person.state)));
    if(!list.childElementCount)list.append(element('li','',local('Aucune relation pour le moment.','No relationships yet.')));
  };
  profile.onsubmit=event=>{
    event.preventDefault();
    run('profile',{bio:bio.value,color:color.value,discoverable:discovery.checked,
      shareActivity:shareActivity.checked,privateSession:privateSession.checked,blend:blend.checked,...imageValues},response=>{
      bio.value=response.profile.bio;
      status.textContent=local('Profil enregistré.','Profile saved.');
    });
  };
  search.onsubmit=event=>{
    event.preventDefault();result.replaceChildren();
    run('find',{handle:handle.value.trim()},showResult);
  };
  const open=makeButton(local('Communauté','Community'),()=>{
    menu.open=false;body.hidden=true;connect.hidden=true;
    generation++;lock(false);result.replaceChildren();handle.value='';dialog.showModal();
    if(!window.spicifyConnectActive){
      status.textContent=local('Connecte-toi pour ouvrir ton espace social.','Sign in to open your social space.');
      connect.hidden=false;return;
    }
    run('me',{},response=>{
      const value=response.profile;
      identity.textContent=value.name+' · @'+value.handle;
      bio.value=value.bio;color.value=value.color;discovery.checked=value.discoverable;
      for(const key of ['avatar','banner']){delete imageValues[key];previewImage(key,value[key]);}
      shareActivity.checked=value.shareActivity;privateSession.checked=value.privateSession;
      blend.checked=value.blend;
      draw(response.relationships);body.hidden=false;
    });
  });
  $('open-studio').after(open);
  dialog.addEventListener('close',()=>{generation++;lock(false);});
})();
