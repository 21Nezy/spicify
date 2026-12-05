const {randomUUID}=require('node:crypto');

module.exports=({mount, authenticate, query, accounts, relation, stateFor, publicTracks, error})=>{
  const memberRoles=['admin','editor','reader'];
  const unavailable=()=>error(404,'Playlist collaborative introuvable.');
  const nameOf=value=>{
    const name=typeof value==='string'?value.trim():'';
    if(!name||name.length>80)throw error(400,'Saisis un nom de 1 à 80 caractères.');
    return name;
  };
  const readId=value=>{
    if(typeof value!=='string'||!/^[a-f0-9-]{36}$/.test(value))throw unavailable();
    return value;
  };
  const decode=row=>JSON.parse(row.data);
  const member=(doc,id)=>doc.members.find(item=>item.id===id);
  function summary(row,doc,viewer){
    const oneself=member(doc,viewer);
    return {id:row.id,name:doc.name,role:row.owner===viewer?'owner':oneself?.role,
      invited:oneself?.pending===true,invitedAt:oneself?.pending?oneself.invitedAt:undefined,
      count:doc.tracks.length,revision:row.revision};
  }
  async function allowed(row,doc,viewer){
    if(!row)return false;
    if(row.owner===viewer)return true;
    if(!member(doc,viewer))return false;
    return !['blocked','unavailable'].includes(stateFor(await relation(viewer,row.owner),viewer));
  }
  async function catalogue(){
    if(!publicTracks)throw error(503,'Le catalogue partagé est indisponible.');
    return new Map((await publicTracks()).map(track=>[track.id,track]));
  }
  async function getRow(value){
    return (await query('SELECT * FROM spicify_collaborative_playlists WHERE id=?',[readId(value)])).rows[0];
  }
  const identity=req=>authenticate(req,(doc,device,now,id)=>({id,handle:doc.username}));
  async function list(viewer){
    const rows=(await query('SELECT * FROM spicify_collaborative_playlists WHERE owner=? OR audience LIKE ? ORDER BY updated DESC LIMIT 50',
      [viewer.id,'%|'+viewer.id+'|%'])).rows;
    const lists=await Promise.all(rows.map(async row=>{
      const doc=decode(row);
      return await allowed(row,doc,viewer.id)?summary(row,doc,viewer.id):null;
    }));
    return lists.filter(Boolean);
  }
  async function showcase(owner,viewer,ids){
    if(!ids.length)return [];
    const rows=(await query('SELECT * FROM spicify_collaborative_playlists WHERE owner=? AND id IN ('+
      ids.map(()=>'?').join(',')+')',[owner,...ids])).rows;
    const visible=await Promise.all(ids.map(async id=>{
      const row=rows.find(item=>item.id===id);
      if(!row)return null;
      const doc=decode(row), guest=member(doc,viewer);
      if(owner!==viewer&&(!guest||guest.pending||!await allowed(row,doc,viewer)))return null;
      return {id,name:doc.name};
    }));
    return visible.filter(Boolean);
  }
  mount('playlists',async req=>({playlists:await list(await identity(req))}));
  mount('playlist-create',async req=>{
    const viewer=await identity(req);
    const doc={name:nameOf(req.body?.name),tracks:[],members:[],history:[]};
    const id=randomUUID();
    const result=await query(`INSERT INTO spicify_collaborative_playlists(id,owner,data,audience,updated,revision)
      SELECT ?,?,?,?,CAST(? AS bigint),0 WHERE (SELECT COUNT(*) FROM spicify_collaborative_playlists WHERE owner=?)<50`,
      [id,viewer.id,JSON.stringify(doc),'',Date.now(),viewer.id]);
    if(!result.rowCount)throw error(409,'Tu as atteint la limite de 50 playlists collaboratives.');
    return {playlist:summary({id,owner:viewer.id,revision:0},doc,viewer.id)};
  });
  mount('playlist-open',async req=>{
    const viewer=await identity(req);
    const row=await getRow(req.body?.id);
    if(!row)throw unavailable();
    const doc=decode(row);
    if(!await allowed(row,doc,viewer.id))throw unavailable();
    const details=summary(row,doc,viewer.id);
    if(details.invited)return {playlist:details};
    const history=doc.history||[];
    const songs=doc.tracks.length||history.length?await catalogue():new Map();
    return {playlist:{...details,tracks:doc.tracks.flatMap(id=>{
      const song=songs.get(id);
      return song?[{id,title:song.title,artist:song.artist}]:[];
    }),history:history.map(({action,actor,at,trackId})=>{
      const song=songs.get(trackId);
      return {action,actor,at,...(song?{track:{id:trackId,title:song.title}}:{})};
    }),canUndo:Boolean(details.role==='owner'&&doc.undo),
      members:details.role==='owner'||details.role==='admin'
      ?doc.members.map(({handle,role,pending})=>({handle,role,pending})):[]}};
  });
  mount('playlist-change',async req=>{
    const viewer=await identity(req);
    const input=req.body||{};
    const row=await getRow(input.id);
    if(!row)throw unavailable();
    const doc=decode(row);
    if(!await allowed(row,doc,viewer.id))throw unavailable();
    const details=summary(row,doc,viewer.id);
    const {role,invited}=details;
    const action=input.action;
    const previousTracks=doc.tracks.slice();
    const edit=['owner','admin','editor'].includes(role);
    const manage=['owner','admin'].includes(role);
    if(row.revision!==input.revision)throw error(409,'La playlist a changé. Actualise-la.');
    if(invited&&!['accept','leave'].includes(action))throw error(403,'Accepte d’abord l’invitation.');
    if(action==='accept'&&invited)member(doc,viewer.id).pending=false;
    else if(action==='leave'&&role!=='owner')doc.members=doc.members.filter(item=>item.id!==viewer.id);
    else if(action==='rename'&&manage)doc.name=nameOf(input.name);
    else if(action==='delete'&&role==='owner'){
      const deleted=await query('DELETE FROM spicify_collaborative_playlists WHERE id=? AND revision=?',[row.id,row.revision]);
      if(!deleted.rowCount)throw error(409,'La playlist a changé. Actualise-la.');
      return {deleted:true};
    }else if(action==='invite'&&manage){
      const handle=typeof input.handle==='string'?input.handle.trim().toLowerCase():'';
      if(!/^[a-z0-9][a-z0-9._-]{2,35}$/.test(handle)||!memberRoles.includes(input.role)||
         (role==='admin'&&input.role==='admin'))throw error(400,'Invitation invalide.');
      const target=(await query(`SELECT id FROM ${accounts} WHERE username=?`,[handle])).rows[0];
      if(!target||target.id===row.owner||member(doc,target.id)||
        stateFor(await relation(viewer.id,target.id),viewer.id)!=='friends'||
        ['blocked','unavailable'].includes(stateFor(await relation(row.owner,target.id),row.owner)))throw error(404,'Ami indisponible.');
      if(doc.members.length>=15)throw error(409,'La playlist a 15 invitations ou membres.');
      doc.members.push({id:target.id,handle,role:input.role,pending:true,invitedAt:Date.now()});
    }else if(['remove-member','role'].includes(action)&&manage){
      const person=doc.members.find(item=>item.handle===input.handle);
      if(!person||(role==='admin'&&person.role==='admin'))throw error(403,'Ce membre est en dehors de tes permissions.');
      if(action==='remove-member')doc.members=doc.members.filter(item=>item!==person);
      else{
        if(!memberRoles.includes(input.role)||(role==='admin'&&input.role==='admin'))throw error(400,'Rôle invalide.');
        person.role=input.role;
      }
    }else if(['add','remove','up','down'].includes(action)&&edit){
      const track=input.track;
      if(typeof track!=='string'||track.length>120)throw error(400,'Morceau invalide.');
      const index=doc.tracks.indexOf(track);
      if(action==='add'){
        const song=(await catalogue()).get(track);
        if(!song)throw error(404,'Morceau indisponible dans le catalogue.');
        if(index<0){
          if(doc.tracks.length>=200)throw error(409,'La playlist a atteint 200 morceaux.');
          doc.tracks.push(track);
        }
      }else if(index>=0){
        if(action==='remove')doc.tracks.splice(index,1);
        else{
          const target=index+(action==='up'?-1:1);
          if(target>=0&&target<doc.tracks.length)[doc.tracks[index],doc.tracks[target]]=[doc.tracks[target],doc.tracks[index]];
        }
      }
    }else if(action==='undo'&&role==='owner'&&doc.undo){
      doc.tracks=doc.undo;
      delete doc.undo;
    }else throw error(403,'Cette action est en dehors de tes permissions.');
    if(['add','remove','up','down','undo'].includes(action)&&JSON.stringify(previousTracks)!==JSON.stringify(doc.tracks)){
      const event={action,actor:viewer.handle,at:Date.now()};
      if(action!=='undo')event.trackId=input.track;
      doc.history=[event,...(doc.history||[])].slice(0,30);
      if(action!=='undo')doc.undo=previousTracks;
    }
    const audience=doc.members.map(item=>'|'+item.id+'|').join('');
    const result=await query('UPDATE spicify_collaborative_playlists SET data=?,audience=?,updated=?,revision=revision+1 WHERE id=? AND revision=?',
      [JSON.stringify(doc),audience,Date.now(),row.id,row.revision]);
    if(!result.rowCount)throw error(409,'La playlist a changé. Actualise-la.');
    return {saved:true};
  });
  async function adminInvites(){
    // Both SQLite and PostgreSQL use the serialized data field for this bounded moderation view.
    const {rows}=await query(`SELECT p.*,u.username AS host FROM spicify_collaborative_playlists p
      JOIN ${accounts} u ON u.id=p.owner WHERE p.data LIKE '%"pending":true%'
      ORDER BY p.updated DESC LIMIT 50`,[]);
    return rows.flatMap(row=>{
      const doc=decode(row);
      return doc.members.filter(guest=>guest.pending).map(guest=>
        ({id:row.id,name:doc.name,host:row.host,handle:guest.handle}));
    }).slice(0,100);
  }
  async function adminCancel(id,handle){
    const row=await getRow(id);
    if(!row)return false;
    const doc=decode(row),target=doc.members.find(item=>item.handle===handle&&item.pending);
    if(!target)return false;
    doc.members=doc.members.filter(item=>item!==target);
    const audience=doc.members.map(item=>'|'+item.id+'|').join('');
    const result=await query('UPDATE spicify_collaborative_playlists SET data=?,audience=?,updated=?,revision=revision+1 WHERE id=? AND revision=?',
      [JSON.stringify(doc),audience,Date.now(),id,row.revision]);
    return Boolean(result.rowCount);
  }
  return {list,showcase,adminInvites,adminCancel};
};
