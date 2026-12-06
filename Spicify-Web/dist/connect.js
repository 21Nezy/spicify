(() => {
  const panel=$('connect-dialog'), status=$('connect-status'), form=$('connect-auth'), main=$('connect-main');
  main.prepend(main.querySelector('.connect-devices-card'),main.querySelector('.connect-playback-card'));
  const pendingButton=$('connect-pending'), panelPending=$('connect-panel-pending'), selector=$('connect-queue-track');
  const locale=(fr,en)=>uiLanguage==='en'?en:fr;
  const localHost=/^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  const apple=/iPhone|iPad|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
  const deviceType=apple?'iphone':/Windows/.test(navigator.userAgent)?'windows':/Android/.test(navigator.userAgent)?'android':'web';
  const sharedKeys=['theme','accent','accentEnabled','dynamicColors','motion','autoplay','sort','shuffle','repeat','crossfade'];
  const studioSchema=window.spicifyStudioPreferences;
  const studioEnabled=()=>read('connect-studio-enabled',false)===true;
  function localStudio(){
    return Object.fromEntries(studioSchema.keys.flatMap(key=>{
      if(localStorage.getItem(storagePrefix+key)===null)return [];
      const value=studioSchema.validate(key,read(key,null));
      return value===undefined?[]:[[key,{value}]];
    }));
  }
  function applyStudio(preferences){
    if(!studioEnabled())return;
    const changed=[];
    for(const key of studioSchema.keys){
      if(!Object.hasOwn(preferences,key))continue;
      const value=studioSchema.validate(key,preferences[key]?.value);
      if(value===undefined||JSON.stringify(value)===JSON.stringify(studioSchema.validate(key,read(key,null))))continue;
      save(key,value);
      changed.push(key);
    }
    if(changed.length)window.dispatchEvent(new CustomEvent('spicify:studio-sync',{detail:changed}));
  }
  const nameDefaults={iphone:'iPhone / iPad',windows:'PC Windows',android:'Android',web:'Navigateur'};
  const desktop=window.spicifyDesktop;
  let temporarySession=false;
  const saveSession=value=>desktop?desktop.saveCredential(value):save('connect-session',value);
  let session=desktop?desktop.credential():read('connect-session',null), checkpoint=read('connect-checkpoint',null);
  const original=()=>read('connect-local-before',null);
  let hydratedActive=false;
  let snapshot=null, revision=-1, running=false, timer, remoteShadow=[], online=false, pending=null;
  let baseline=session&&checkpoint?.deviceId===session.deviceId?checkpoint.state:null;
  let revisionCache=baseline?checkpoint.revision:-1;
  let firstMerge=false,firstPreferences=false,batch=null,lease,leasePending=false;
  let lastMessage='';
  const seen=new Set(),acks=new Map();
  const stable=object=>JSON.stringify(object);
  const own=(object,key)=>Object.hasOwn(object||{},key);
  const metadataKey=ref=>ref&&[ref.title,ref.artist,ref.album].map(value=>String(value||'').normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ')).join('\u001f');
  const get=ref=>ref&&metadataKey(ref)+'\u001f'+Math.round(ref.duration||0);
  function trackRef(track){
    return track?{id:track.id,title:String(track.title||'').slice(0,160),artist:String(track.artist||'').slice(0,160),album:String(track.album||'').slice(0,160),duration:Number(track.duration)||0}:null;
  }
  function findTrack(ref,library=tracks()){
    if(!ref)return null;
    return library.find(track=>track.id===ref.id)||uniqueMatch(ref,library);
  }
  function uniqueMatch(ref,library){
    const matches=library.filter(track=>metadataKey(trackRef(track))===metadataKey(ref)&&(!ref.duration||!track.duration||Math.abs(track.duration-ref.duration)<3));
    return matches.length===1?matches[0]:null;
  }
  const stateBlank=()=>({favorites:{},playlists:{},history:[],preferences:{}});
  function capture(){
    const library=tracks(),byId=new Map(library.map(track=>[track.id,track]));
    const ref=id=>trackRef(byId.get(id));
    const dated=(track,date)=>date?{...track,addedAt:date}:track;
    return {
      favorites:Object.fromEntries([...favorites].map(ref).filter(Boolean).map(track=>[get(track),dated(track,favoriteDates[track.id])])),
      playlists:Object.fromEntries(playlists.slice(0,300).map(list=>{
        const local=list.ids.map(ref).filter(Boolean).map(track=>dated(track,list.addedDates?.[track.id]));
        const remote=(list.connectMissing||[]).filter(item=>!local.some(track=>get(track)===get(item)));
        return [list.connectId||list.id,{name:list.name,tracks:[...local,...remote].slice(0,500),cover:list.cover||null}];
      })),
      history:history.map(ref).filter(Boolean).slice(0,200),
      preferences:{...Object.fromEntries(sharedKeys.map(key=>[key,settings[key]])),...(studioEnabled()?localStudio():{})},
    };
  }
  function difference(old,next){
    const diff={};
    const fav=Object.keys(next.favorites).filter(key=>!own(old.favorites,key)).map(key=>({track:next.favorites[key]}));
    for(const key of Object.keys(old.favorites))if(!own(next.favorites,key)&&findTrack(old.favorites[key]))fav.push({track:old.favorites[key],remove:true});
    if(fav.length)diff.favorites=fav;
    const lists=[];
    for(const [id,value] of Object.entries(next.playlists)){
      const previous=old.playlists[id];
      if(stable(previous)!==stable(value))lists.push({id,value,previous});
    }
    for(const id of Object.keys(old.playlists))if(!own(next.playlists,id))lists.push({id,value:null});
    if(lists.length)diff.playlists=lists;
    const before=old.history.map(get),after=next.history.map(get);
    if(stable(before)!==stable(after)){
      const removals=old.history.filter(ref=>!after.includes(get(ref))&&findTrack(ref)).map(track=>({track,remove:true}));
      const newFirst=[];
      for(let index=0;index<next.history.length;index++){
        const key=after[index];
        if(before[index]===key&&before.includes(key))break;
        newFirst.push({track:next.history[index]});
      }
      if(newFirst.length||removals.length)diff.history=[...removals,...newFirst].slice(0,200);
    }
    const prefs=Object.fromEntries(Object.entries(next.preferences).filter(([key,value])=>stable(old.preferences[key])!==stable(value)));
    if(Object.keys(prefs).length)diff.preferences=prefs;
    return diff;
  }
  function applyDiff(base,diff){
    for(const op of diff.favorites||[]){const key=get(op.track);if(op.remove)delete base.favorites[key];else base.favorites[key]=op.track;}
    for(const op of diff.playlists||[]){if(op.value===null)delete base.playlists[op.id];else base.playlists[op.id]=op.value;}
    for(const op of [...(diff.history||[])].reverse()){
      base.history=base.history.filter(item=>get(item)!==get(op.track));if(!op.remove)base.history.unshift(op.track);
    }
    Object.assign(base.preferences,diff.preferences);return base;
  }
  function fromServer(state){
    return {favorites:Object.fromEntries(Object.values(state.favorites).map(ref=>[get(ref),ref])),
      playlists:{...state.playlists},
      history:Object.values(state.history).sort((a,b)=>b.sequence-a.sequence).map(item=>item.track),
      preferences:{...state.preferences}};
  }
  function project(model){
    const library=tracks();
    const matchedFavorites=Object.values(model.favorites).map(ref=>[findTrack(ref,library)?.id,ref.addedAt]).filter(([id])=>id);
    favorites=new Set(matchedFavorites.map(([id])=>id));
    favoriteDates=Object.fromEntries(matchedFavorites.map(([id,date])=>[id,date||favoriteDates[id]]).filter(([,date])=>date));
    const previous=activePlaylist();
    playlists=Object.entries(model.playlists).map(([id,list])=>{
      const ids=[],missing=[],addedDates=Object.create(null);
      const existing=playlists.find(entry=>(entry.connectId||entry.id)===id);
      for(const ref of list.tracks){
        const track=findTrack(ref,library);
        if(track){
          ids.push(track.id);
          const date=ref.addedAt||existing?.addedDates?.[track.id];
          if(date)addedDates[track.id]=date;
        }else missing.push(ref);
      }
      return {id:'playlist-connect-'+id,connectId:id,name:list.name,ids:[...new Set(ids)],cover:list.cover,addedDates,connectMissing:missing};
    });
    if(previous){
      const selection=playlists.find(list=>list.connectId===(previous.connectId||previous.id));
      view=selection?.id||'home';
    }
    history=[...new Set(model.history.map(ref=>findTrack(ref,library)?.id).filter(Boolean))].slice(0,200);
    for(const key of sharedKeys)if(own(model.preferences,key))settings[key]=model.preferences[key];
    applyStudio(model.preferences);
  }
  function persistModel(){
    save('favorites',[...favorites]);save('favorite-dates',favoriteDates);save('playlists',playlists);save('history',history);
    applySettings();$('theme').value=settings.theme;$('motion').checked=settings.motion;
    renderPlaylists();render();
  }
  const connectionUrl=value=>{
    if(!value)return '';
    const candidate=new URL(value);
    if(candidate.protocol!=='https:'||!/^[-a-z0-9]+\.onrender\.com$/i.test(candidate.hostname)||
      candidate.port||candidate.username||candidate.password||candidate.pathname!=='/'||candidate.search||candidate.hash)
      throw Error('Saisis l’adresse HTTPS de ton site Render, sans chemin.');
    return candidate.origin;
  };
  async function request(route,body,credentials=session){
    const origin=credentials?.origin||'';
    const headers={'Content-Type':'application/json'};
    if(credentials?.token)headers.Authorization='Bearer '+credentials.token;
    const response=await fetch(origin+'/api/connect/'+route,{method:'POST',headers,body:JSON.stringify(body),credentials:'omit',
      redirect:'error',signal:AbortSignal.timeout(12000)});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw Object.assign(Error(result.error||'Spicify Connect est indisponible.'),{status:response.status});
    return result;
  }
  window.spicifyAudioAnalysisCloud=()=>{
    const credentials=session;
    if(!credentials)return null;
    return async entry=>{
      if(credentials!==session)return null;
      const result=await request('audio-analysis',entry,credentials);
      return credentials===session?result:null;
    };
  };
  function localCopy(){
    return {favorites:[...favorites],playlists,history,settings:{...settings},position:lastPosition,queue:[...queue],studio:localStudio()};
  }
  function restoreLocal(message){
    const restore=original();
    if(restore){
      for(const key of ['favorites','playlists','history','settings','position'])save(key,restore[key]);
      save('connect-restore-queue',restore.queue||[]);
      if(restore.studio)for(const key of studioSchema.keys){
        if(own(restore.studio,key))save(key,restore.studio[key].value);
        else localStorage.removeItem(storagePrefix+key);
      }
    }
    temporarySession=false;
    saveSession(null);save('connect-checkpoint',null);save('connect-local-before',null);
    if(message)save('connect-flash',message);
    session=null;window.spicifyConnectActive=false;restoringProfile=true;
    location.reload();
  }
  const restoredQueue=read('connect-restore-queue',null);
  if(Array.isArray(restoredQueue)){queue=restoredQueue;save('connect-restore-queue',null);renderQueue();}
  $('connect-host-label').hidden=!localHost;
  $('connect-device-name').value=nameDefaults[deviceType];
  $('connect-host').value=read('connect-origin','');
  window.spicifySocialRequest=(route,body)=>{
    if(!['me','profile','find','relationship','blend','notifications','report','playlists','playlist-create','playlist-open','playlist-change','jams','jam-create','jam-open','jam-change','recap-manage','recap-open'].includes(route)||!session)
      return Promise.reject(Error(locale('Connecte-toi pour ouvrir ton espace social.','Sign in to open your social space.')));
    const active=session;
    return request('social/'+route,body,active).then(result=>{
      if(session!==active)throw Error(locale('Le compte actif a changé.','The active account changed.'));
      return result;
    });
  };
  const menu=$('account-menu');
  const studioSync=element('input','','');
  studioSync.type='checkbox';
  studioSync.id='connect-studio-sync';
  studioSync.checked=studioEnabled();
  const studioSyncLabel=element('label','studio-field','');
  studioSyncLabel.append(studioSync,locale('Synchroniser le Studio avec mon compte','Sync Studio with my account'));
  const studioSyncHint=element('p','studio-status',locale(
    'Sur un compte déjà configuré, les réglages enregistrés en ligne sont récupérés à la prochaine synchronisation.',
    'On an existing account, saved cloud settings are loaded on the next sync.'));
  $('connect-account').append(studioSyncLabel,studioSyncHint);
  let fetchStudio=false;
  studioSync.onchange=()=>{
    const previous=original();
    if(studioSync.checked&&previous&&!own(previous,'studio'))save('connect-local-before',{...previous,studio:localStudio()});
    save('connect-studio-enabled',studioSync.checked);
    fetchStudio=studioSync.checked;
    if(session)schedule(0);
  };
  function openAccount(section){
    menu.open=false;
    $('open-connect').click();
    if(!session)return;
    $('connect-account').open=true;
    if(section==='security')$('connect-totp').open=true;
    if(section==='devices')$('connect-devices-heading').focus();
  }
  $('account-menu-account').onclick=()=>openAccount('account');
  $('account-menu-security').onclick=()=>openAccount('security');
  $('account-menu-devices').onclick=()=>openAccount('devices');
  for(const [action,target] of [['recap','open-recap'],['settings','settings'],['logout','connect-logout'],['admin','manage-library']]){
   $('account-menu-'+action).onclick=()=>{menu.open=false;$(target)?.click();};
  }
  menu.ontoggle=()=>{
    if(!menu.open)return;
    $('account-menu-admin').hidden=true;
    window.spicifyLibraryAuthorized?.().then(authorized=>{if(menu.open)$('account-menu-admin').hidden=!authorized;});
  };
  document.addEventListener('pointerdown',event=>{if(menu.open&&!menu.contains(event.target))menu.open=false;});
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&menu.open){menu.open=false;$('account-menu-trigger').focus();}
  });
  const accountEntry=element('button','','Ouvrir mon compte');
  accountEntry.type='button';
  accountEntry.onclick=()=>{$('settings-dialog').close();openAccount('account');};
  const attachAccountEntry=()=>{
    const account=[...document.querySelectorAll('.settings-category')].find(section=>section.querySelector('#profile-select'));
    account?.append(accountEntry);
  };
  attachAccountEntry();

  function authMode(register){
    const fields=$('connect-register-fields');
    fields.hidden=fields.disabled=!register;
    $('connect-name-caption').textContent=uiLanguage==='en'?(register?'Username':'Username or email'):(register?'Identifiant':'Identifiant ou e-mail');
    $('connect-password').autocomplete=register?'new-password':'current-password';
    $('connect-tab-login').setAttribute('aria-pressed',String(!register));
    $('connect-tab-register').setAttribute('aria-pressed',String(register));
    form.querySelector('[value=login]').hidden=register;
    form.querySelector('[value=register]').hidden=!register;
    $('connect-password-strength').hidden=!register;
    $('connect-forgot').hidden=register||Boolean(session);
    $('connect-login-factor').hidden=true;
    $('connect-login-code').disabled=true;$('connect-login-code').value='';
    status.textContent='';
  }
  $('connect-tab-login').onclick=()=>authMode(false);
  $('connect-tab-register').onclick=()=>authMode(true);
  $('connect-password').addEventListener('input',()=>{
    const input=$('connect-password').value;
    $('connect-password-strength').textContent=input.length<12?'Utilise au moins 12 caractères.':input.length<16?'Longueur minimale atteinte.':'Mot de passe long.';
  });

  function accountForm(id,submit){
    const target=$(id);
    target.onsubmit=async event=>{
      event.preventDefault();
      const button=event.submitter;
      const message=target.querySelector('[role=status]');
      if(button)button.disabled=true;
      message.textContent='Envoi en cours…';
      try{const result=await submit(Object.fromEntries(new FormData(target)),button?.value);if(result!==undefined){message.textContent=result;target.reset();}}
      catch(error){message.textContent=error.message;}
      finally{if(button)button.disabled=false;}
    };
  }
  async function loadAccount(){
    const summary=$('connect-account-summary');
    summary.textContent='Chargement…';
    $('connect-account-sessions').replaceChildren();
    try{
      const data=await request('account',{});
      const {username,displayName,email,createdAt}=data.profile;
      $('account-menu-name').textContent=displayName||username;
      updateSecurity(data.profile);
      $('connect-login-audit').replaceChildren(...(data.loginAudit||[]).map(entry=>element('li','',
        new Date(entry.at).toLocaleString(uiLanguage)+' · '+entry.name+' · '+entry.type)));
      if(!data.loginAudit?.length)$('connect-login-audit').append(element('li','','Aucune connexion enregistrée.'));
      const date=createdAt?new Intl.DateTimeFormat(uiLanguage,{dateStyle:'medium'}).format(new Date(createdAt)):'';
      summary.textContent=['@'+username,email?'E-mail vérifié : '+email:'Adresse e-mail à vérifier',date?'Compte créé le '+date:''].filter(Boolean).join(' · ');
      const input=$('connect-account-profile').elements.namedItem('displayName');
      input.defaultValue=displayName;
      input.value=displayName;
      for(const device of data.sessions){
        const row=element('li','',device.name+' · '+device.type+(device.current?' · Cet appareil':''));
        const activity=element('small','',' · '+new Date(device.lastSeen).toLocaleString(uiLanguage));
        row.append(activity);
        const rename=element('button','','Renommer');
        rename.type='button';
        rename.onclick=async()=>{
          const name=prompt('Nom de l’appareil',device.name)?.trim();
          if(!name)return;
          try{await request('device',{action:'rename',target:device.id,name});await loadAccount();}
          catch(error){summary.textContent=error.message;}
        };
        row.append(' ',rename);
        if(!device.current){
          const remove=element('button','','Déconnecter');
          remove.type='button';
          remove.onclick=async()=>{
            try{await request('device',{action:'disconnect',target:device.id});await loadAccount();}
            catch(error){summary.textContent=error.message;}
          };
          row.append(' ',remove);
        }
        $('connect-account-sessions').append(row);
      }
    }catch(error){summary.textContent=error.message;}
  }
  function updateSecurity(profile){
    $('connect-totp-state').textContent=profile.mfaEnabled
      ? 'Activée · '+profile.recoveryRemaining+' code(s) de récupération restant(s).'
      : profile.mfaAvailable?'Désactivée.':'Configuration serveur requise pour activer la double authentification.';
    $('connect-totp-start').hidden=!profile.mfaAvailable||profile.mfaEnabled;
    $('connect-totp-disable').hidden=!profile.mfaAvailable||!profile.mfaEnabled;
    for(const id of ['connect-account-password','connect-account-security','connect-account-delete','connect-enroll-form','connect-totp-disable']){
      const target=$(id);
      let label=target.querySelector('.account-factor');
      if(!label){
        label=element('label','account-factor','Code de sécurité ou de récupération');
        const field=element('input','','');field.name='securityCode';field.maxLength=24;field.autocomplete='one-time-code';
        label.append(field);target.insertBefore(label,target.querySelector('button'));
      }
      label.hidden=!profile.mfaEnabled;
      const field=label.querySelector('input');field.disabled=!profile.mfaEnabled;field.required=profile.mfaEnabled;
    }
  }
  function clearTotpSetup(){
    $('connect-totp-confirm').hidden=true;
    $('connect-totp-confirm').reset();
    $('connect-totp-qr').removeAttribute('src');$('connect-totp-secret').textContent='';
  }
  accountForm('connect-totp-start',async values=>{
    const setup=await request('account-totp-start',values);
    $('connect-totp-qr').src=setup.qr;
    $('connect-totp-secret').textContent=setup.secret;
    $('connect-totp-confirm').hidden=false;
    $('connect-totp-confirm').elements.namedItem('activationCode').focus();
    return 'Ajoute Spicify dans ton application d’authentification.';
  });
  accountForm('connect-totp-confirm',async values=>{
    const result=await request('account-totp-confirm',values);
    clearTotpSetup();
    $('connect-recovery-codes').textContent=result.codes.join('\n');
    $('connect-recovery').hidden=false;
    await loadAccount();
    return 'Double authentification activée.';
  });
  accountForm('connect-totp-disable',async values=>{
    if(!confirm('Désactiver la double authentification de ton compte ?'))return '';
    await request('account-totp-disable',values);
    clearTotpSetup();
    $('connect-recovery').hidden=true;$('connect-recovery-codes').textContent='';
    await loadAccount();
    return 'Double authentification désactivée.';
  });
  panel.addEventListener('close',()=>{
    clearTotpSetup();
    $('connect-recovery').hidden=true;$('connect-recovery-codes').textContent='';
    for(const field of panel.querySelectorAll('input[type=password],input[autocomplete=one-time-code]'))field.value='';
  });
  $('connect-account').ontoggle=event=>{if(event.currentTarget.open)void loadAccount();};
  accountForm('connect-account-profile',async values=>{
    await request('account-profile',values);
    await loadAccount();
    return 'Nom affiché enregistré.';
  });
  accountForm('connect-account-password',async values=>{
    await request('account-password',values);
    await loadAccount();
    return 'Mot de passe modifié. Les autres appareils ont été déconnectés.';
  });
  accountForm('connect-account-security',async (values,action)=>{
    if(action==='account-logout-all'){
      if(!confirm('Déconnecter tous les appareils, y compris celui-ci ?'))return '';
      await request(action,values);
      restoreLocal('Tous les appareils ont été déconnectés.');
      return;
    }
    const data=await request('account-export',values);
    const href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const link=element('a','','');
    link.href=href;
    link.download='spicify-compte.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(href),1000);
    return 'Export téléchargé.';
  });
  accountForm('connect-account-delete',async values=>{
    if(!confirm('Supprimer définitivement ton compte Spicify Connect ?'))return '';
    await request('account-delete',values);
    restoreLocal('Ton compte Connect a été supprimé.');
  });
  accountForm('connect-enroll-form',async values=>{
    await request('email-enroll',values);
    return 'Ouvre le lien reçu par e-mail pour vérifier ton adresse.';
  });
  accountForm('connect-forgot-form',async values=>{
    const origin=localHost?connectionUrl($('connect-host').value.trim()):'';
    await request('forgot-password',values,{origin});
    return 'Si cette adresse est associée à un compte, tu recevras un lien.';
  });
  const mailLink=/^#(verify-email|reset-password)=([a-f0-9-]{36}\.[A-Za-z0-9_-]{43})$/.exec(location.hash);
  if(mailLink){
    window.history.replaceState(null,'',location.pathname+location.search);
    const [,action,token]=mailLink;
    const reset=action==='reset-password';
    const fields=$('connect-email-passwords');
    fields.hidden=fields.disabled=!reset;
    const verifyPassword=$('connect-verify-password');
    verifyPassword.hidden=verifyPassword.querySelector('input').disabled=reset;
    if(reset)$('connect-email-title').textContent='Réinitialiser mon mot de passe';
    accountForm('connect-email-link-form',async values=>{
      await request(action,{...values,token},{});
      $('connect-email-link-form').querySelector('button').hidden=true;
      verifyPassword.hidden=verifyPassword.querySelector('input').disabled=true;
      fields.hidden=fields.disabled=true;
      return reset?'Mot de passe modifié. Reconnecte-toi sur tes appareils.':'Adresse vérifiée.';
    });
    $('connect-email-link').showModal();
  }
  $('connect-show-password').onchange=event=>{
    $('connect-password').type=event.currentTarget.checked?'text':'password';
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    const button=event.submitter;
    const registering=button?.value==='register';
    const fields=$('connect-register-fields');
    if(registering&&fields.hidden){
      fields.hidden=fields.disabled=false;
      $('connect-password').autocomplete='new-password';
      $('connect-register-email').focus();
      return;
    }
    if(!form.reportValidity())return;
    if(button)button.disabled=true;
    form.setAttribute('aria-busy','true');
    status.textContent=registering?'Création du compte…':'Connexion…';
    try{
      const origin=localHost?connectionUrl($('connect-host').value.trim()):'';
      const password=$('connect-password').value;
      const merge=$('connect-merge').checked;
      const action=button?.value==='register'?'register':'login';
      const username=$('connect-name').value.trim().toLowerCase();
      const last=read('connect-last-device',null);
      const connection=await request(action,{username,password,securityCode:$('connect-login-code').value,...(action==='register'?{invite:$('connect-invite').value,email:$('connect-register-email').value,confirmation:$('connect-register-confirmation').value}:{}),type:deviceType,deviceName:$('connect-device-name').value,
        deviceId:last?.origin===origin&&last?.username===username?last.deviceId:undefined},{origin});
      if(connection.requiresTotp){
        $('connect-login-factor').hidden=false;$('connect-login-code').disabled=false;
        $('connect-login-code').focus();status.textContent='Saisis ton code de double authentification ou un code de récupération.';
        return;
      }
      if(connection.pendingVerification){
        authMode(false);
        status.textContent=connection.mailSent?'Ouvre le lien reçu par e-mail pour activer ton compte.':'Vérification en attente. Réessaie de te connecter avec ton pseudo dans une minute pour renvoyer le lien.';
        fields.hidden=fields.disabled=true;
        $('connect-password').autocomplete='current-password';
        $('connect-register-confirmation').value='';
        $('connect-register-email').value='';
        $('connect-password').value='';
        $('connect-invite').value='';
        $('connect-show-password').checked=false;
        $('connect-password').type='password';
        return;
      }
      $('connect-password').value='';
      $('connect-login-code').value='';
      $('connect-invite').value='';
      $('connect-show-password').checked=false;
      $('connect-password').type='password';
      if(!connection.token||!connection.deviceId||!connection.username)throw Error('Le serveur Connect n’a pas renvoyé de session valide.');
      const nextSession={...connection,origin};
      const storageResult=saveSession(nextSession);
      if(desktop&&['denied','invalid'].includes(storageResult))throw Error('Connect a accepté la connexion, mais Windows a rejeté la session locale.');
      temporarySession=Boolean(desktop&&storageResult!=='saved'&&storageResult!==true);
      save('connect-local-before',localCopy());
      session=nextSession;
      save('connect-origin',origin);
      save('connect-last-device',{origin,username,deviceId:session.deviceId});
      save('connect-checkpoint',null);
      revision=-1;revisionCache=-1;baseline=null;firstMerge=merge;firstPreferences=merge&&action==='register';
      window.spicifyConnectActive=true;showConnection();acquire();void loadAccount();
      window.dispatchEvent(new Event('spicify:connect-signed-in'));
    }catch(error){status.textContent=error.message;}
    finally{if(button)button.disabled=false;form.removeAttribute('aria-busy');}
  };
  $('connect-logout').onclick=async()=>{
    try{await request('device',{action:'disconnect',target:session.deviceId});restoreLocal();}
    catch(error){
      if(error.status===401)restoreLocal();
      else status.textContent=error.message;
    }
  };
  function playback(){
    const track=tracks().find(item=>item.id===current);
    return {track:trackRef(track),position:audio.currentTime||0,paused:audio.paused,
      queue:[...queue.map(id=>trackRef(tracks().find(item=>item.id===id))).filter(Boolean),...remoteShadow].slice(0,100),
      volume:settings.volume,volumeSupported:volumeSupported()};
  }
  function volumeSupported(){return !apple||soundEngine?.context?.state==='running';}
  function schedule(milliseconds){
    clearTimeout(timer);
    if(session&&(!navigator.locks||lease))timer=setTimeout(poll,milliseconds);
  }
  function acquire(){
    if(!session)return;
    if(!navigator.locks){schedule(0);return;}
    if(lease||leasePending)return;
    leasePending=true;
    navigator.locks.request('spicify-connect:'+session.deviceId,()=>{
      leasePending=false;
      if(!session)return;
      return new Promise(resolve=>{lease=resolve;schedule(0);});
    }).catch(()=>{leasePending=false;});
  }
  window.addEventListener('pagehide',()=>{
    clearTimeout(timer);
    if(lease){const done=lease;lease=null;done();}
  });
  window.addEventListener('pageshow',acquire);
  function checkpointCurrent(){
    const record={deviceId:session.deviceId,revision, state:baseline};
    if(stable(record).length<=1_400_000)save('connect-checkpoint',record);
    else save('connect-checkpoint',null);
  }
  const diagnostic={latency:null,lastSync:null,reconnections:0,failures:0,lastCommand:null,networkTest:null};
  let hadFailure=false;
  const diagnosticsPanel=$('connect-diagnostics');
  function diagnosticReport(){
    return {protocol:1,connection:session?(online?'connected':'waiting'):'signed-out',
      latencyMs:diagnostic.latency,lastSync:diagnostic.lastSync,reconnections:diagnostic.reconnections,
      failures:diagnostic.failures,lastCommand:diagnostic.lastCommand,
      deviceActive:Boolean(snapshot?.activeDevice),thisDeviceActive:Boolean(session&&snapshot?.activeDevice===session.deviceId),
      queueLength:snapshot?.playback?.queue?.length??queue.length,transferPending:Boolean(snapshot?.transfer)};
  }
  function drawDiagnostics(){
    if(!diagnosticsPanel.open)return;
    const data=diagnosticReport();
    const active=snapshot?.devices?.find(device=>device.id===snapshot.activeDevice);
    $('connect-diagnostics-status').textContent=[
      'État : '+(online?'connecté':'en attente'),
      'Latence : '+(data.latencyMs===null?'—':data.latencyMs+' ms'),
      'Appareil actif : '+(active?.name||'—'),
      'Dernière synchronisation : '+(data.lastSync?new Date(data.lastSync).toLocaleTimeString(uiLanguage):'—'),
      'File d’attente : '+data.queueLength+' titre(s)',
      'Reconnexions : '+data.reconnections+' · Erreurs : '+data.failures,
      'Dernière commande : '+(data.lastCommand||'—'),
      'Transfert : '+(data.transferPending?'en attente':'aucun'),
      'Protocole : '+data.protocol,
      ...(diagnostic.networkTest?[diagnostic.networkTest]:[])
    ].join('\n');
  }
  diagnosticsPanel.ontoggle=drawDiagnostics;
  $('connect-diagnostics-test').onclick=async()=>{
    const button=$('connect-diagnostics-test');
    button.disabled=true;
    const start=performance.now();
    try{
      const response=await fetch((session?.origin||'')+'/api/connect/status',{cache:'no-store',signal:AbortSignal.timeout(6000)});
      const support=await response.json();
      if(!response.ok||!support.enabled)throw Error();
      diagnostic.networkTest='Serveur joignable · '+Math.round(performance.now()-start)+' ms';
      schedule(0);
    }catch{diagnostic.networkTest='Serveur indisponible.';}
    finally{button.disabled=false;drawDiagnostics();}
  };
  $('connect-diagnostics-export').onclick=()=>{
    const href=URL.createObjectURL(new Blob([JSON.stringify(diagnosticReport(),null,2)],{type:'application/json'}));
    const a=element('a','','');a.href=href;a.download='spicify-connect-diagnostics.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(href),1500);
  };
  async function poll(){
    if(!session||running)return;
    if(!document.body.classList.contains('authenticated')||!window.spicifyCatalogueReady){schedule(2000);return;}
    running=true;
    const activeSession=session;
    try{
      let sent=batch?.sent||capture();
      const sentAcks=[...acks.values()];
      let diff={};
      if(baseline)diff=difference(baseline,sent);
      else if(firstMerge){
        diff=difference(stateBlank(),sent);
        if(!firstPreferences)delete diff.preferences;
      }
      const studioRefresh=fetchStudio;
      if(!batch&&studioRefresh&&diff.preferences){
        diff={...diff,preferences:Object.fromEntries(Object.entries(diff.preferences).filter(([key])=>!studioSchema.keys.includes(key)))};
        if(!Object.keys(diff.preferences).length)delete diff.preferences;
      }
      if(batch)diff=batch.diff;
      else if(Object.keys(diff).length)batch={id:crypto.randomUUID(),diff,sent};
      const started=performance.now();
      const result=await request('sync',{revision:baseline&&!studioRefresh?Math.max(revision,revisionCache):-1,changes:diff,
        patchId:batch?.id,playback:playback(),acks:sentAcks},activeSession);
      if(session!==activeSession)return;
      if(studioRefresh)fetchStudio=false;
      diagnostic.latency=Math.round(performance.now()-started);
      diagnostic.lastSync=new Date().toISOString();
      if(hadFailure){diagnostic.reconnections++;hadFailure=false;}
      if(!online&&lastMessage)desktop?.notify('connection',{title:'Connexion rétablie',body:'Spicify Connect est de nouveau en ligne.'});
      if(!online)lastMessage='';
      online=true;firstMerge=false;firstPreferences=false;batch=null;
      for(const ack of sentAcks)acks.delete(ack.id);
      if(result.state){
        const during=difference(sent,capture());
        const model=fromServer(result.state);
        project(model);
        baseline=capture();
        if(result.studioPreferences&&studioEnabled()){
          for(const key of studioSchema.keys)if(!own(model.preferences,key))delete baseline.preferences[key];
        }
        if(Object.keys(during).length)project(applyDiff(model,during));
        persistModel();
        revision=revisionCache=result.revision;
        checkpointCurrent();
      }else if(Object.keys(diff).length){
        baseline=sent;revision=revisionCache=result.revision;checkpointCurrent();
      }
      if(snapshot?.activeDevice&&result.activeDevice&&snapshot.activeDevice!==result.activeDevice)desktop?.notify('transfer',{title:'Lecture transférée',body:'L’appareil actif a changé.'});
      if(snapshot&&result.devices.some(device=>device.online&&!snapshot.devices.some(old=>old.id===device.id)))desktop?.notify('device',{title:'Nouvel appareil',body:'Un appareil a rejoint Spicify Connect.'});
      snapshot=result;
      const command=result.commands.at(-1)?.kind;
      if(command&&['play','pause','next','prev','seek','volume','queue','transfer','resume'].includes(command))diagnostic.lastCommand=command;
      drawDiagnostics();
      if(result.activeDevice!==session.deviceId)hydratedActive=false;
      else if(!hydratedActive){
        hydratedActive=true;
        if(!current&&result.playback?.track){
          const track=findTrack(result.playback.track);
          if(track){
            lastPosition={id:track.id,seconds:result.playback.position||0};save('position',lastPosition);renderHome();
          }
          applyQueue(result.playback.queue);
        }
      }
      if(pending&&Date.now()>pending.expires){pending=null;pendingButton.hidden=panelPending.hidden=true;}
      for(const command of result.commands)if(!seen.has(command.id)&&pending?.id!==command.id)await execute(command);
      showConnection();
    }catch(error){
      if(error.status===401){restoreLocal(error.message);return;}
      if(online)desktop?.notify('sync',{title:'Synchronisation interrompue',body:error.message});
      online=false;hadFailure=true;diagnostic.failures++;lastMessage=error.message;showConnection();drawDiagnostics();
    }finally{
      running=false;
      schedule(session?(acks.size?100:online?(snapshot?.activeDevice===session.deviceId&&!audio.paused?2200:3200):6500):0);
    }
  }
  function ack(command,ok,reason=''){
    if(seen.size>128)seen.delete(seen.values().next().value);
    seen.add(command.id);acks.set(command.id,{id:command.id,ok,reason});
  }
  function applyQueue(refs){
    const library=tracks();const missing=[];
    queue=[];
    for(const ref of refs||[]){
      const track=findTrack(ref,library);
      if(track)queue.push(track.id);else missing.push(ref);
    }
    remoteShadow=missing;renderQueue();
  }
  async function execute(command,userGesture=false){
    try{
      if(command.expires<Date.now()){ack(command,false,'Commande expirée.');return;}
      const {kind,value}=command;
      if(kind==='play'){
        if(!current){$('play').click();await new Promise(resolve=>setTimeout(resolve,300));}
        else if(audio.paused||!playbackIsActive())await resumePlayback();
        if(audio.paused){pending=command;pendingButton.hidden=panelPending.hidden=false;return;}
      }else if(kind==='pause'){pausePlayback();}
      else if(kind==='prev'||kind==='next'){
        const moved=await step(kind==='next'?1:-1);
        if(moved===false&&current&&audio.paused&&!audio.error){
          pending={...command,kind:'play'};pendingButton.hidden=panelPending.hidden=false;return;
        }
        if(!moved)throw Error('Aucun morceau disponible dans ce sens.');
      }else if(kind==='seek'){
        if(!Number.isFinite(audio.duration))throw Error('Attends le chargement du morceau.');
        seekFromSystem(value);
      }
      else if(kind==='volume'){
        if(!volumeSupported())throw Error('Volume à régler sur cet appareil.');
        settings.volume=value;applySettings();
        $('volume').dispatchEvent(new Event('input'));
      }else if(kind==='queue')applyQueue(value);
      else if(kind==='transfer'||kind==='resume'){
        const track=findTrack(value.track);
        if(!track)throw Error('Ce titre est absent de la bibliothèque de cet appareil.');
        const position=Math.max(0,Math.min(value.position,Math.max(0,(track.duration||86400)-.1)));
        const same=userGesture&&current===track.id;
        let played;
        if(same){
          seekFromSystem(position);
          played=await resumePlayback();
        }else played=await playTrack(track,position,{paused:value.paused});
        if(!played&&!value.paused&&current===track.id&&!audio.error){
          pending=command;pendingButton.hidden=panelPending.hidden=false;return;
        }
        if(!played)throw Error('Ce titre ne peut pas être lu sur cet appareil.');
        applyQueue(value.queue);
        if(value.paused){lastPosition={id:track.id,seconds:position};save('position',lastPosition);}
      }
      ack(command,true);
    }catch(error){ack(command,false,error.message);}
  }
  pendingButton.onclick=panelPending.onclick=async()=>{
    const command=pending;
    if(!command)return;
    pending=null;pendingButton.hidden=panelPending.hidden=true;
    await execute(command,true);
    schedule(0);
  };
  window.addEventListener('online',()=>schedule(0));
  window.addEventListener('focus',()=>schedule(0));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule(0);});
  function button(text,run,disabled=false){
    const value=element('button','',text);value.type='button';value.onclick=run;value.disabled=disabled;return value;
  }
  async function send(kind,value,target=snapshot?.activeDevice){
    if(!target)throw Error('Choisis un appareil actif.');
    if(kind!=='transfer'&&target===session?.deviceId&&kind!=='resume'){
      await execute({id:crypto.randomUUID(),kind,value,expires:Date.now()+32000},true);
      schedule(0);return;
    }
    await request('command',{target,kind,value});schedule(0);
  }
  function report(action){
    return async()=>{try{await action();}catch(error){lastMessage=error.message;showConnection();}};
  }
  function showConnection(){
    panel.classList.toggle('connect-entry',!session);
    for(const id of ['security','devices','logout'])$('account-menu-'+id).hidden=!session;
    $('account-menu-name').textContent=(session&&(snapshot?.displayName||window.spicifyProfileName||session.username))||'Spicify';
    $('account-menu-account').textContent=session?'Mon compte':'Se connecter';
    $('open-connect').classList.toggle('is-connected',Boolean(session&&online));
    if(!panel.open)return;
    form.hidden=Boolean(session);main.hidden=!session;
    $('connect-forgot').hidden=Boolean(session)||!$('connect-register-fields').hidden;
    if(!session){status.textContent=lastMessage||'Utilise le même compte sur tes appareils.';return;}
    status.textContent=[session.username,online?locale('Synchronisé','Synced'):locale('Connexion en cours…','Connecting…'),
      temporarySession?locale('Session temporaire. Windows n’a pas pu l’enregistrer. Reconnecte-toi au prochain démarrage.',
        'Temporary session. Windows could not save it. Sign in again next time.'):'',
      lastMessage||snapshot?.feedback].filter(Boolean).join(' · ');
    const devices=$('connect-devices');devices.replaceChildren();
    for(const device of snapshot?.devices||[]){
      const row=element('article','connect-device','');
      const detail=element('div','','');
      const type=nameDefaults[device.type]||device.type;
      const activity=new Intl.DateTimeFormat(uiLanguage,{dateStyle:'short',timeStyle:'short'}).format(new Date(device.lastSeen));
      const active=device.id===snapshot.activeDevice;
      detail.append(element('strong','',device.name),element('small','',[
        type,device.id===session.deviceId?locale('Cet appareil','This device'):'',active?locale('Actif','Active'):'',device.online?locale('En ligne','Online'):locale('Hors ligne','Offline'),activity,
      ].filter(Boolean).join(' · ')));
      const actions=element('div','connect-actions','');
      const command=(action,body={})=>request('device',{action,target:device.id,...body}).then(()=>schedule(0));
      actions.append(button(active?locale('Appareil actif','Active device'):locale('Sélectionner','Select'),report(()=>command('select')),active||!device.online));
      actions.append(button(locale('Transférer ici','Transfer here'),report(()=>send('transfer',null,device.id)),active||!device.online||!snapshot.playback?.track||Boolean(snapshot.transfer)));
      actions.append(button(t('Renommer'),report(async()=>{
        const name=prompt('Nom de l’appareil',device.name)?.trim();
        if(name)await command('rename',{name});
      })));
      actions.append(button(locale('Déconnecter','Disconnect'),report(async()=>{
        if(!confirm('Déconnecter « '+device.name+' » de ton compte Connect ?'))return;
        await command('disconnect');
        if(device.id===session.deviceId)restoreLocal();
      })));
      row.append(detail,actions);devices.append(row);
    }
    const media=snapshot?.playback;
    const active=snapshot?.devices?.find(device=>device.id===snapshot.activeDevice);
    $('connect-track').textContent=media?.track
      ? [media.track.title,media.track.artist,media.paused?'En pause':'En lecture'].filter(Boolean).join(' · ')
      : 'Aucun morceau sur l’appareil actif.';
    for(const item of document.querySelectorAll('[data-connect-action]'))item.disabled=!active?.online;
    const seek=$('connect-seek'),volume=$('connect-volume');
    if(document.activeElement!==seek){
      seek.max=media?.track?.duration||1;
      const position=media?.position||0;
      seek.value=Math.max(0,Math.min(position,Number(seek.max)));
    }
    seek.disabled=!active?.online||!media?.track?.duration;
    if(document.activeElement!==volume)volume.value=media?.volume??1;
    volume.disabled=!active?.online||!active?.volumeSupported;
    $('connect-resume').disabled=!media?.track||!active?.online||active.id!==session.deviceId;
    const items=$('connect-queue');
    items.replaceChildren(...(media?.queue||[]).map((track,index)=>{
      const row=element('li','','');
      row.append(element('span','',track.title+' · '+track.artist),button('Retirer',report(()=>send('queue',media.queue.filter((_,i)=>i!==index))),!active?.online));
      return row;
    }));
    if(!items.childElementCount)items.append(element('li','empty','La file est vide.'));
    if(selector.options.length!==Math.min(tracks().length,300)){
      selector.replaceChildren(...tracks().slice(0,300).map(track=>new Option(track.title,track.id)));
    }
    $('connect-queue-add').querySelector('button').disabled=!active?.online||!selector.options.length;
  }
  for(const [kind,label] of [['prev',t('Morceau précédent')],['play',t('Lecture')],['pause',t('Pause')],['next',t('Morceau suivant')]]){
    const control=document.querySelector('[data-connect-action='+kind+']');
    control.title=label;control.setAttribute('aria-label',label);
    control.onclick=report(()=>send(kind));
  }
  $('connect-seek').onchange=report(()=>send('seek',Number($('connect-seek').value)));
  $('connect-volume').onchange=report(()=>send('volume',Number($('connect-volume').value)));
  $('connect-resume').onclick=report(async()=>{
    const media=snapshot?.playback;
    if(!media?.track)return;
    await execute({id:crypto.randomUUID(),kind:'resume',value:{...media,paused:false},expires:Date.now()+32000},true);
    schedule(0);
  });
  $('connect-queue-add').onsubmit=event=>{
    event.preventDefault();
    const track=tracks().find(item=>item.id===selector.value);
    if(track)report(()=>send('queue',[...(snapshot?.playback?.queue||[]),trackRef(track)].slice(0,100)))();
  };
  $('open-connect').onclick=()=>{
    if(!panel.open)panel.showModal();
    showConnection();schedule(0);if(session)void loadAccount();
  };
  lastMessage=read('connect-flash','');save('connect-flash',null);
  if(session)acquire();else if(lastMessage)notice(lastMessage);
})();
