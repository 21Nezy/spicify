const {randomUUID}=require('node:crypto');

module.exports=({mount,authenticate,query,accounts,relation,stateFor,publicTracks,error})=>{
  const rooms=new Map();
  const lifetime=2*60*60*1000;
  const identity=req=>authenticate(req,(doc,device,now,id)=>({id,handle:doc.username}));
  function sweep(){
    const now=Date.now();
    for(const [id,room] of rooms)if(room.updated+lifetime<=now)rooms.delete(id);
  }
  async function access(room,person){
    if(room.host.id===person.id)return 'host';
    const guest=room.guests.get(person.id);
    if(!guest)return null;
    const state=stateFor(await relation(room.host.id,person.id),person.id);
    if(state!=='friends')return null;
    return guest.joined?'guest':'invited';
  }
  function snapshot(room,role,now=Date.now()){
    const result={id:room.id,host:room.host.handle,role,revision:room.revision,serverTime:now};
    if(role==='invited')return result;
    const queue=room.queue.map(({track,votes})=>({track,votes:votes.size}));
    return {...result,playback:room.playback,queue,
      guests:[...room.guests.values()].filter(item=>role==='host'||item.joined)
        .map(({handle,joined})=>({handle,joined}))};
  }
  const missing=()=>error(404,'Session Jam introuvable.');
  async function track(value){
    if(typeof value!=='string'||value.length>120||!publicTracks)throw error(404,'Morceau du catalogue indisponible.');
    const song=(await publicTracks()).find(item=>item.id===value);
    if(!song)throw error(404,'Morceau du catalogue indisponible.');
    return {id:song.id,title:song.title,artist:song.artist,duration:Number(song.duration)||0};
  }
  async function list(person){
    sweep();
    const candidates=[...rooms.values()].filter(room=>room.host.id===person.id||room.guests.has(person.id)).slice(0,30);
    return (await Promise.all(candidates.map(async room=>{
      const role=await access(room,person);
      return role?{id:room.id,host:room.host.handle,role,
        invitedAt:role==='invited'?room.guests.get(person.id)?.invitedAt:undefined}:null;
    }))).filter(Boolean);
  }
  mount('jams',async req=>({rooms:await list(await identity(req))}));
  mount('jam-create',async req=>{
    const person=await identity(req);sweep();
    if(!publicTracks)throw error(503,'Le catalogue partagé est indisponible.');
    if(rooms.size>=100||[...rooms.values()].some(room=>room.host.id===person.id))
      throw error(409,'Une session existe déjà ou le serveur a atteint sa limite.');
    const id=randomUUID();
    rooms.set(id,{id,host:person,updated:Date.now(),revision:0,guests:new Map(),queue:[],playback:null});
    return {room:snapshot(rooms.get(id),'host')};
  });
  mount('jam-open',async req=>{
    const person=await identity(req);sweep();
    const room=rooms.get(req.body?.id);
    const role=room&&await access(room,person);
    if(!role||rooms.get(room.id)!==room)throw missing();
    return {room:snapshot(room,role)};
  });
  mount('jam-change',async req=>{
    const person=await identity(req);sweep();
    const input=req.body||{};
    const room=rooms.get(input.id);
    const role=room&&await access(room,person);
    if(!role)throw missing();
    const check=()=>{
      if(rooms.get(room.id)!==room)throw missing();
      if(room.revision!==input.revision)throw error(409,'La session a changé. Réessaie.');
    };
    check();
    const action=input.action;
    if(action==='join'&&role==='invited')room.guests.get(person.id).joined=true;
    else if(action==='leave'&&role!=='host'){
      room.guests.delete(person.id);
      for(const entry of room.queue)entry.votes.delete(person.id);
      room.revision++;
      return {left:true};
    }else if(role==='invited')throw error(403,'Rejoins la session pour participer.');
    else if(action==='invite'&&role==='host'){
      const username=typeof input.handle==='string'?input.handle.trim().toLowerCase():'';
      if(!/^[a-z0-9][a-z0-9._-]{2,35}$/.test(username))throw error(400,'Pseudonyme invalide.');
      const guest=(await query(`SELECT id,username FROM ${accounts} WHERE username=?`,[username])).rows[0];
      if(!guest||stateFor(await relation(person.id,guest.id),person.id)!=='friends')throw error(404,'Ami indisponible.');
      check();
      if(!room.guests.has(guest.id)){
        if(room.guests.size>=8)throw error(409,'La session a atteint huit invités.');
        room.guests.set(guest.id,{id:guest.id,handle:guest.username,joined:false,invitedAt:Date.now()});
      }
    }else if(action==='close'&&role==='host'){
      rooms.delete(room.id);return {left:true};
    }else if(action==='transfer'&&role==='host'){
      const next=[...room.guests.values()].find(item=>item.handle===input.handle&&item.joined);
      if(!next||await access(room,next)!=='guest')throw error(404,'Participant indisponible.');
      check();
      room.guests.delete(next.id);
      room.guests.set(person.id,{...person,joined:true});
      room.host={id:next.id,handle:next.handle};
    }else if(action==='add'){
      const song=await track(input.track);
      check();
      if(room.queue.length>=30)throw error(409,'La file Jam est pleine.');
      if(!room.queue.some(entry=>entry.track.id===song.id))room.queue.push({track:song,votes:new Set()});
    }else if(action==='vote'){
      const entry=room.queue.find(item=>item.track.id===input.track);
      if(!entry)throw error(404,'Morceau absent de la file.');
      if(entry.votes.has(person.id))entry.votes.delete(person.id);
      else entry.votes.add(person.id);
    }else if(['up','down','remove'].includes(action)&&role==='host'){
      const index=room.queue.findIndex(item=>item.track.id===input.track);
      if(index<0)throw error(404,'Morceau absent de la file.');
      const position=index+(action==='up'?-1:1);
      if(action==='remove')room.queue.splice(index,1);
      else if(position>=0&&position<room.queue.length)[room.queue[index],room.queue[position]]=[room.queue[position],room.queue[index]];
    }else if(action==='playback'&&role==='host'){
      if(typeof input.paused!=='boolean'||!Number.isFinite(input.position))throw error(400,'Position de lecture invalide.');
      const song=await track(input.track);
      check();
      room.playback={track:song,paused:input.paused,position:Math.max(0,Math.min(song.duration||86400,input.position)),at:Date.now()};
    }else throw error(403,'Cette action est réservée à l’hôte.');
    room.revision++;room.updated=Date.now();
    return {room:snapshot(room,room.host.id===person.id?'host':'guest')};
  });
  function adminList(){
    sweep();
    return [...rooms.values()].map(room=>({id:room.id,host:room.host.handle,count:1+[...room.guests.values()].filter(item=>item.joined).length}));
  }
  function adminClose(id){
    sweep();
    return rooms.delete(id);
  }
  return {list,adminList,adminClose};
};
