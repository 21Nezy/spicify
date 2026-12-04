(() => {
  const local=(fr,en)=>uiLanguage==='en'?en:fr;
  const dialog=element('dialog','studio-design social-dialog','');
  const title=element('h2','','Spicify Jam');
  title.id='jam-title';dialog.setAttribute('aria-labelledby',title.id);
  const header=element('div','studio-title',''),body=element('div','',''),status=element('p','studio-status','');
  status.setAttribute('role','status');
  let room, following=false, generation=0, timer, busy=false, loading=false, delay=0, ownsPlayback=false;
  const button=(label,action)=>{
    const node=element('button','',label);node.type='button';node.onclick=action;return node;
  };
  const report=message=>{status.textContent=message||'';};
  window.spicifyJamFollowing=()=>following&&room?.role==='guest';
  function stopFollowing(){
    following=false;
    if(ownsPlayback){pausePlayback();applySettings();}
    ownsPlayback=false;
  }
  async function ask(route,data,success){
    if(busy)return;
    const currentGeneration=generation;
    busy=true;
    try{
      const start=performance.now();
      const value=await window.spicifySocialRequest(route,data);
      if(dialog.open&&currentGeneration===generation){
        delay=Math.min(1500,(performance.now()-start)/2);
        report();success(value);
      }
    }catch(error){
      if(currentGeneration!==generation)return;
      report(error.message);
      if(error.status===404||error.status===401){
        stopFollowing();room=null;body.replaceChildren(button(local('Retour aux sessions','Back to sessions'),list));
      }
    }finally{if(currentGeneration===generation)busy=false;}
  }
  function list(){
    stopFollowing();room=null;
    ask('jams',{},({rooms})=>{
      const items=element('ul','studio-home-order','');
      for(const entry of rooms){
        const row=element('li','social-card','');
        row.append(element('strong','','@'+entry.host),
          button(entry.role==='invited'?local('Voir l’invitation','View invitation'):local('Ouvrir','Open'),
            ()=>ask('jam-open',{id:entry.id},render)));
        items.append(row);
      }
      if(!items.childElementCount)items.append(element('li','',local('Aucune session en cours.','No active sessions.')));
      body.replaceChildren(button(local('Créer un Jam','Create a Jam'),()=>ask('jam-create',{},render)),items);
    });
  }
  function change(action,data={}){
    if(!room)return;
    ask('jam-change',{id:room.id,revision:room.revision,action,...data},result=>{
      if(result.left)queueMicrotask(list);else render(result);
    });
  }
  async function follow(){
    if(!following||!room?.playback||room.role!=='guest'||document.hidden||loading)return;
    const currentGeneration=generation;
    const event=room.playback, paused=event.paused;
    const song=tracks().find(item=>!item.local&&item.id===event.track.id);
    if(!song){report(local('Ce morceau est indisponible sur cet appareil.','This track is unavailable on this device.'));return;}
    const elapsed=paused?0:(room.serverTime-event.at+delay)/1000;
    const position=Math.min(song.duration||Infinity,event.position+Math.max(0,elapsed));
    if(!paused&&song.duration&&position>=song.duration)return;
    loading=true;
    try{
      if(current!==song.id||!ownsPlayback){
        ownsPlayback=true;
        if(!await playTrack(song,position,{paused}))report(local('Appuie sur Suivre le Jam pour reprendre.','Tap Follow Jam to retry playback.'));
      }else{
        if(Math.abs(audio.currentTime-position)>1.25)seekFromSystem(position);
        if(paused&&!audio.paused)pausePlayback();
        else if(!paused&&audio.paused)await resumePlayback();
      }
      if(generation===currentGeneration&&following)audio.loop=false;
    }finally{if(generation===currentGeneration)loading=false;}
  }
  function render({room:next}){
    const repaint=!room||room.id!==next.id||room.revision!==next.revision||room.role!==next.role;
    room=next;
    if(!repaint){void follow();return;}
    const host=room.role==='host';
    const controls=element('div','studio-toolbar','');
    controls.append(button(local('Retour','Back'),list));
    const heading=element('h3','','@'+room.host);
    body.replaceChildren(controls,heading);
    if(room.role==='invited'){
      controls.append(button(local('Rejoindre','Join'),()=>change('join')),
        button(local('Refuser','Decline'),()=>change('leave')));
      return;
    }
    if(host){
      stopFollowing();
      const publish=()=>{
        const song=tracks().find(item=>item.id===current&&!item.local);
        if(!song){report(local('Lance un titre du catalogue.','Start a catalogue track.'));return;}
        change('playback',{track:song.id,paused:audio.paused,position:audio.currentTime||0});
      };
      controls.append(
        button(local('Partager la lecture actuelle','Share current playback'),publish),
        button(local('Lecture ou pause du Jam','Play or pause Jam'),async()=>{
          if(!room?.playback||current!==room.playback.track.id)return;
          if(audio.paused){if(!await resumePlayback())return;}
          else pausePlayback();
          publish();
        }),
        button(local('Fermer le Jam','Close Jam'),()=>{
          if(confirm(local('Fermer la session pour tout le monde ?','Close the session for everyone?')))change('close');
        }));
      const invite=element('form','studio-toolbar',''),handle=element('input','','');
      handle.required=true;handle.maxLength=36;handle.placeholder=local('Pseudonyme de ton ami','Friend username');
      handle.setAttribute('aria-label',handle.placeholder);
      invite.append(handle,element('button','',local('Inviter','Invite')));
      invite.onsubmit=event=>{event.preventDefault();change('invite',{handle:handle.value.trim()});};
      body.append(invite);
    }else{
      controls.append(button(following?local('Arrêter de suivre','Stop following'):local('Suivre le Jam','Follow Jam'),event=>{
        if(following)stopFollowing();
        else{following=true;discardPreload();stopFade();void follow();}
        event.currentTarget.textContent=following?local('Arrêter de suivre','Stop following'):local('Suivre le Jam','Follow Jam');
      }),button(local('Quitter la session','Leave session'),()=>change('leave')));
    }
    if(room.playback)body.append(element('p','',room.playback.track.title+' · '+room.playback.track.artist));
    const guests=element('ul','studio-home-order','');
    for(const guest of room.guests){
      const row=element('li','social-card','');
      row.append(element('strong','','@'+guest.handle+(guest.joined?'':local(' · En attente',' · Pending'))));
      if(host&&guest.joined)row.append(button(local('Donner le rôle d’hôte','Make host'),()=>change('transfer',{handle:guest.handle})));
      guests.append(row);
    }
    body.append(guests);
    const search=element('input','','');search.type='search';search.maxLength=100;
    search.placeholder=local('Rechercher dans le catalogue','Search catalogue');search.setAttribute('aria-label',search.placeholder);
    const picker=element('select','','');picker.setAttribute('aria-label',local('Morceaux trouvés','Matching tracks'));
    const add=button(local('Ajouter à la file','Add to queue'),()=>{if(picker.value)change('add',{track:picker.value});});
    function results(){
      const term=normalize(search.value.trim());
      const options=[];
      for(const song of tracks()){
        if(!song.local&&normalize(song.title+' '+song.artist).includes(term))options.push(new Option(song.title+' · '+song.artist,song.id));
        if(options.length===25)break;
      }
      picker.replaceChildren(...options);add.disabled=!options.length;
    }
    search.oninput=results;results();
    const addRow=element('div','studio-toolbar','');addRow.append(search,picker,add);body.append(addRow);
    const queue=element('ol','studio-home-order','');
    for(const entry of room.queue){
      const row=element('li','social-card',''),track=entry.track.id;
      row.append(element('strong','',entry.track.title),
        button(local('Vote','Vote')+' · '+entry.votes,()=>change('vote',{track})));
      if(host){
        row.append(button(local('Lire dans le Jam','Play in Jam'),async()=>{
          const song=tracks().find(item=>!item.local&&item.id===track);
          if(song&&await playTrack(song))change('playback',{track,position:audio.currentTime||0,paused:false});
        }));
        for(const [action,text] of [['up',local('Monter','Move up')],['down',local('Descendre','Move down')],['remove',local('Retirer','Remove')]]){
          const control=button(text,()=>change(action,{track}));
          control.setAttribute('aria-label',text+' · '+entry.track.title);row.append(control);
        }
      }
      queue.append(row);
    }
    body.append(queue);
    void follow();
  }
  header.append(title,button(local('Fermer','Close'),()=>dialog.close()));
  dialog.append(header,status,body);document.body.append(dialog);
  dialog.addEventListener('close',()=>{generation++;busy=false;loading=false;room=null;clearInterval(timer);stopFollowing();});
  window.spicifyOpenJam=()=>{
    if(dialog.open)return;
    generation++;dialog.showModal();list();
    timer=setInterval(()=>{if(room&&!document.hidden)ask('jam-open',{id:room.id},render);},4000);
  };
})();
