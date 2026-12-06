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
  }),makeButton(local('Notifications','Notifications'),()=>{
    dialog.close();window.spicifyOpenSocialNotifications?.();
  }),makeButton(local('Récapitulatif partagé','Shared recap'),()=>{
    window.spicifyManageSharedRecap?.(null,dialog);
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
  const paused=element('input','','');paused.type='checkbox';
  const showStats=element('input','','');showStats.type='checkbox';
  const featured=element('div','studio-utility','');
  const playlistPicks=element('div','studio-utility','');
  const playlistOptions=element('div','studio-fields','');
  let featuredPlaylists=[],playlistTouched=false;
  const loadPlaylists=makeButton(local('Choisir mes playlists','Choose my playlists'),()=>{
    run('playlists',{},({playlists})=>{
      const own=playlists.filter(item=>item.role==='owner');
      const ids=new Set(own.map(item=>item.id));
      featuredPlaylists=featuredPlaylists.filter(id=>ids.has(id));
      playlistTouched=true;
      playlistOptions.replaceChildren(...own.map(item=>{
        const toggle=element('input','','');toggle.type='checkbox';toggle.checked=featuredPlaylists.includes(item.id);
        toggle.onchange=()=>{
          if(toggle.checked&&featuredPlaylists.length>=3){
            toggle.checked=false;status.textContent=local('Choisis jusqu’à trois playlists.','Choose up to three playlists.');return;
          }
          featuredPlaylists=toggle.checked?[...featuredPlaylists,item.id]:featuredPlaylists.filter(id=>id!==item.id);
        };
        return field(item.name,toggle);
      }));
      if(!own.length)playlistOptions.append(element('p','studio-status',local('Aucune playlist collaborative à mettre en avant.','No collaborative playlists to feature.')));
    });
  });
  playlistPicks.append(element('h3','',local('Playlists du profil','Profile playlists')),loadPlaylists,playlistOptions);
  const featuredSearch=element('input','','');featuredSearch.type='search';featuredSearch.maxLength=100;
  featuredSearch.placeholder=local('Rechercher dans le catalogue','Search catalogue');
  featuredSearch.setAttribute('aria-label',featuredSearch.placeholder);
  const featuredPicker=element('select','','');
  featuredPicker.setAttribute('aria-label',local('Titres du catalogue','Catalogue tracks'));
  const featuredList=element('ul','studio-home-order','');
  let featuredIds=[];
  function drawFeatured(){
    const catalogue=tracks().filter(item=>!item.local);
    const related=new Map(catalogue.map(item=>[item.id,item]));
    const query=normalize(featuredSearch.value.trim());
    const suggestions=[];
    for(const song of catalogue){
      if(!featuredIds.includes(song.id)&&normalize(song.title+' '+song.artist+' '+song.album).includes(query))
        suggestions.push(new Option(song.title+' · '+song.artist,song.id));
      if(suggestions.length===25)break;
    }
    featuredPicker.replaceChildren(...suggestions);
    featuredAdd.disabled=!suggestions.length||featuredIds.length>=3;
    featuredList.replaceChildren(...featuredIds.map(id=>{
      const song=related.get(id);
      const row=element('li','','');
      row.append(element('strong','',song?song.title+' · '+song.artist:local('Titre indisponible','Unavailable track')),
        makeButton(local('Retirer','Remove'),()=>{featuredIds=featuredIds.filter(item=>item!==id);drawFeatured();}));
      return row;
    }));
  }
  const featuredAdd=makeButton(local('Mettre en avant','Feature'),()=>{
    if(featuredPicker.value&&featuredIds.length<3&&!featuredIds.includes(featuredPicker.value)){
      featuredIds.push(featuredPicker.value);drawFeatured();
    }
  });
  featuredSearch.oninput=drawFeatured;
  const featuredToolbar=element('div','studio-toolbar','');
  featuredToolbar.append(featuredSearch,featuredPicker,featuredAdd);
  featured.append(element('h3','',local('Sélection du profil','Profile picks')),featuredToolbar,featuredList);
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
    field(local('Autoriser Blend à utiliser mes favoris et mon historique du catalogue avec mes amis','Allow Blend to use catalogue favorites and history with friends'),blend),
    field(local('Mettre les fonctions sociales en pause','Pause social features'),paused),
    field(local('Afficher mes compteurs d’écoute aux amis','Show listening counts to friends'),showStats),featured,playlistPicks,submit);
  const search=element('form','studio-utility','');
  const handle=element('input','','');handle.type='search';handle.maxLength=36;handle.required=true;handle.autocomplete='off';
  handle.setAttribute('aria-label',local('Pseudonyme exact','Exact username'));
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
  function reportPerson(person){
    const form=element('form','studio-utility','');
    const category=element('select','','');
    category.setAttribute('aria-label',local('Motif du signalement','Reason for report'));
    for(const [id,fr,en] of [['harassment','Harcèlement','Harassment'],['spam','Spam','Spam'],
      ['impersonation','Usurpation d’identité','Impersonation'],['other','Autre','Other']]){
      category.add(new Option(local(fr,en),id));
    }
    form.append(element('h3','','@'+person.handle),category,element('button','',local('Envoyer le signalement','Send report')),
      makeButton(local('Annuler','Cancel'),()=>result.replaceChildren()));
    form.onsubmit=event=>{
      event.preventDefault();
      run('report',{handle:person.handle,category:category.value},()=>{
        result.replaceChildren();status.textContent=local('Signalement transmis à la modération.','Report sent to moderation.');
      });
    };
    result.replaceChildren(form);category.focus();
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
    if(person.featured?.length){
      const picks=element('ul','','');
      for(const entry of person.featured)picks.append(element('li','',[entry.title,entry.artist,entry.album].filter(Boolean).join(' · ')));
      description.append(picks);
    }
    if(person.stats)description.append(element('p','studio-status',
      local('Favoris du catalogue','Catalogue favorites')+' · '+person.stats.favorites+' · '+
      local('Titres dans l’historique récent','Tracks in recent history')+' · '+person.stats.recent));
    if(person.playlists?.length){
      const picks=element('div','studio-toolbar','');
      for(const entry of person.playlists)picks.append(makeButton(entry.name,()=>{
        dialog.close();window.spicifyCollaborativePlaylists?.(entry.id);
      }));
      description.append(picks);
    }
    if(/^#[0-9a-f]{6}$/i.test(person.color||''))row.style.borderInlineStart='3px solid '+person.color;
    row.append(description);
    if(state==='friends'&&!expanded)row.append(makeButton(local('Voir le profil','View profile'),()=>
      run('find',{handle:person.handle},showResult)));
    if(state==='friends')row.append(makeButton('Blend',()=>run('blend',{handle:person.handle},response=>showBlend(person,response))));
    if(expanded){
      row.append(makeButton(local('Partager le profil','Share profile'),()=>window.spicifyShare?.('profile',person.handle,person.name,dialog)));
      row.append(makeButton(local('Signaler','Report'),()=>reportPerson(person)));
    }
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
      shareActivity:shareActivity.checked,privateSession:privateSession.checked,blend:blend.checked,paused:paused.checked,
      showStats:showStats.checked,featured:featuredIds,...(playlistTouched?{featuredPlaylists}:{}),...imageValues},response=>{
      bio.value=response.profile.bio;
      search.hidden=response.profile.paused;
      if(response.profile.paused){result.replaceChildren();draw([]);}
      status.textContent=local('Profil enregistré.','Profile saved.');
      window.dispatchEvent(new Event('spicify:desktop-profile-updated'));
    });
  };
  search.onsubmit=event=>{
    event.preventDefault();result.replaceChildren();
    run('find',{handle:handle.value.trim()},showResult);
  };
  function openCommunity(handleToOpen){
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
      paused.checked=value.paused;search.hidden=value.paused;
      showStats.checked=value.showStats;featuredIds=value.featured;featuredSearch.value='';drawFeatured();
      featuredPlaylists=value.featuredPlaylists||[];playlistTouched=false;playlistOptions.replaceChildren();
      draw(response.relationships);body.hidden=false;
      if(typeof handleToOpen==='string'){
        handle.value=handleToOpen;
        queueMicrotask(()=>search.requestSubmit());
      }
    });
  }
  window.spicifySocialProfile=openCommunity;
  const open=makeButton(local('Communauté','Community'),()=>openCommunity());
  open.classList.add('compact-profile-secondary');
  $('open-studio').after(open);
  dialog.addEventListener('close',()=>{generation++;lock(false);});
})();
