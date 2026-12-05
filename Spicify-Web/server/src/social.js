module.exports = ({router, wrap, authenticate, storage, middleware, error, publicTracks, admin}) => {
  const {query, accounts, pausedExpression} = storage;
  const handle = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._-]{2,35}$/i.test(value)
    ? value.toLowerCase() : '';
  const photo=(value,limit)=>value===null||typeof value==='string'&&value.length<=limit&&
    /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value);
  const publicCard = (username, doc, pictures = true) => {
    const data = doc.social || {};
    return {handle:username, name:doc.displayName||username, bio:data.bio||'', color:data.color||'#a78bfa',
      ...(pictures&&data.avatar?{avatar:data.avatar}:{}),...(pictures&&data.banner?{banner:data.banner}:{})};
  };
  const settings = doc => ({...publicCard(doc.username,doc), discoverable:doc.social?.discoverable===true,
    shareActivity:doc.social?.shareActivity===true, privateSession:doc.social?.privateSession===true,
    blend:doc.social?.blend===true, paused:doc.social?.paused===true,
    featured:Array.isArray(doc.social?.featured)?doc.social.featured:[], showStats:doc.social?.showStats===true,
    featuredPlaylists:Array.isArray(doc.social?.featuredPlaylists)?doc.social.featuredPlaylists:[]});
  const document = row => typeof row.data==='string' ? JSON.parse(row.data) : row.data;
  const restriction='SELECT decision FROM spicify_social_moderation_log WHERE target=';
  const latest=' ORDER BY created DESC LIMIT 1';
  const restricted=async id=>(await query(restriction+'?'+latest,[id])).rows[0]?.decision==='restricted';
  const stateFor = (row, viewer) => {
    if(!row)return 'none';
    if(row.restricted)return 'unavailable';
    const ownsBlock = viewer===row.a ? row.block_a : row.block_b;
    if(ownsBlock)return 'blocked';
    if(row.block_a||row.block_b)return 'unavailable';
    return row.state==='pending' ? (row.sender===viewer?'outgoing':'incoming') : row.state;
  };
  const pair = (first,second) => [first,second].sort();
  async function relation(first,second) {
    const disabled=(await query(`SELECT 1 FROM ${accounts} u WHERE u.id IN (?,?) AND
      ((${pausedExpression}) OR (${restriction}u.id${latest})='restricted') LIMIT 1`,[first,second])).rows[0];
    if(disabled)return {restricted:true};
    return (await query('SELECT * FROM spicify_social_pairs WHERE a=? AND b=?',pair(first,second))).rows[0];
  }
  async function list(viewer) {
    const {rows}=await query(`SELECT p.*,u.username,u.data FROM spicify_social_pairs p
      JOIN ${accounts} u ON u.id=CASE WHEN p.a=? THEN p.b ELSE p.a END
      WHERE (p.a=? OR p.b=?) AND (p.state<>'none' OR (p.a=? AND p.block_a=1) OR (p.b=? AND p.block_b=1))
      AND COALESCE((${restriction}u.id${latest}),'restored')<>'restricted'
      AND NOT COALESCE((${pausedExpression}),false)
      ORDER BY p.updated DESC LIMIT 200`,[viewer,viewer,viewer,viewer,viewer]);
    const friends=rows.flatMap(row=>{
      const state=stateFor(row,viewer);
      if(state==='none'||state==='unavailable')return [];
      const doc=state==='friends'?document(row):null;
      const profile=doc?publicCard(row.username,doc,false):{handle:row.username,name:row.username};
      return [{profile:{...profile,state},doc}];
    });
    const now=Date.now();
    const active=friends.flatMap(({profile,doc})=>{
      const current=doc?.playback;
      const device=doc?.devices?.[doc.activeDevice];
      if(doc?.social?.shareActivity!==true||doc.social.privateSession||!current?.track?.id||current.paused||
         !(device?.lastSeen>now-22000)||!(current.at>now-22000))return [];
      return [{profile,id:current.track.id}];
    }).slice(0,30);
    if(active.length&&publicTracks){
      let catalogue=[];
      try{catalogue=await publicTracks();}catch{}
      const lookup=new Map(catalogue.map(track=>[track.id,track]));
      for(const {profile,id} of active){
        const track=lookup.get(id);
        if(track)profile.activity={id,title:track.title,artist:track.artist,album:track.album};
      }
    }
    return friends.map(({profile})=>profile);
  }
  const mount=(route,handler)=>router.post('/social/'+route,middleware,wrap(async(req,res)=>{
    res.set('Cache-Control','no-store');
    const viewer=await authenticate(req,(doc,device,now,id)=>({id,paused:doc.social?.paused===true}));
    if(await restricted(viewer.id))throw error(403,'Les fonctions sociales de ce compte sont suspendues.');
    if(viewer.paused&&route!=='me'&&route!=='profile')throw error(403,'Réactive les fonctions sociales pour utiliser cette option.');
    res.json(await handler(req));
  }));
  const shared=require('./social-playlists')({mount,authenticate,query,accounts,relation,stateFor,publicTracks,error});
  const jam=require('./social-jam')({mount,authenticate,query,accounts,relation,stateFor,publicTracks,error});
  admin.operations=async()=>{
    const [requests,playlists]=await Promise.all([
      query(`SELECT p.a,p.b,s.username AS sender,r.username AS recipient FROM spicify_social_pairs p
        JOIN ${accounts} s ON s.id=p.sender JOIN ${accounts} r ON r.id=CASE WHEN p.sender=p.a THEN p.b ELSE p.a END
        WHERE p.state='pending' ORDER BY p.updated DESC LIMIT 100`,[]),
      shared.adminInvites()
    ]);
    return {requests:requests.rows,playlists,jams:jam.adminList()};
  };
  admin.cancel=async input=>{
    const id=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/.test(value);
    let updated=false;
    if(input?.type==='jam'&&id(input.id))updated=jam.adminClose(input.id);
    else if(input?.type==='playlist'&&id(input.id)&&handle(input.handle))updated=await shared.adminCancel(input.id,handle(input.handle));
    else if(input?.type==='friend'&&id(input.a)&&id(input.b)){
      const result=await query(`UPDATE spicify_social_pairs SET state='none',sender=NULL,updated=?,revision=revision+1
        WHERE a=? AND b=? AND state='pending'`,[Date.now(),input.a,input.b]);
      updated=Boolean(result.rowCount);
    }else throw error(400,'Action de modération invalide.');
    if(!updated)throw error(409,'L’invitation ou la session a déjà changé.');
    return {saved:true};
  };
  mount('notifications',async req=>{
    const viewer=await authenticate(req,(doc,device,now,id)=>({id,handle:doc.username}));
    const [requests,playlists,jams]=await Promise.all([
      query(`SELECT p.updated,u.username FROM spicify_social_pairs p JOIN ${accounts} u ON u.id=p.sender
        WHERE (p.a=? OR p.b=?) AND p.sender<>? AND p.state='pending' AND p.block_a=0 AND p.block_b=0
        AND COALESCE((${restriction}u.id${latest}),'restored')<>'restricted'
        AND NOT COALESCE((${pausedExpression}),false)
        ORDER BY p.updated DESC LIMIT 50`,[viewer.id,viewer.id,viewer.id]),shared.list(viewer),jam.list(viewer)
    ]);
    return {handle:viewer.handle,notifications:[
      ...requests.rows.map(row=>({type:'friend',id:row.username+'-'+row.updated,label:row.username})),
      ...playlists.filter(item=>item.invited).map(item=>({type:'playlist',id:item.id+'-'+item.invitedAt,label:item.name})),
      ...jams.filter(item=>item.role==='invited').map(item=>({type:'jam',id:item.id+'-'+item.invitedAt,label:item.host}))
    ]};
  });
  mount('me',async req=>{
    const current=await authenticate(req,(doc,device,now,id)=>({profile:settings(doc),id}));
    return {profile:current.profile,relationships:current.profile.paused?[]:await list(current.id)};
  });
  mount('profile',async req=>{
    const value=req.body||{};
    if(Object.keys(value).length===1&&typeof value.privateSession==='boolean'){
      return authenticate(req,doc=>{
        doc.social={...doc.social,privateSession:value.privateSession};
        return {profile:settings(doc)};
      });
    }
    if(typeof value.bio!=='string'||value.bio.length>240||typeof value.discoverable!=='boolean'||
      typeof value.color!=='string'||!/^#[0-9a-f]{6}$/i.test(value.color))
      throw error(400,'Profil social invalide.');
    for(const key of ['shareActivity','privateSession','blend','paused','showStats']){
      if(Object.hasOwn(value,key)&&typeof value[key]!=='boolean')throw error(400,'Visibilité de l’activité invalide.');
    }
    const images={};
    for(const [key,limit] of [['avatar',18000],['banner',42000]]){
      if(!Object.hasOwn(value,key))continue;
      if(!photo(value[key],limit))throw error(400,'Image de profil invalide.');
      images[key]=value[key];
    }
    let featured,featuredPlaylists;
    if(Object.hasOwn(value,'featured')){
      if(!Array.isArray(value.featured)||value.featured.length>3||new Set(value.featured).size!==value.featured.length||
        value.featured.some(id=>typeof id!=='string'||id.length>120))throw error(400,'Sélection de profil invalide.');
      if(value.featured.length){
        if(!publicTracks)throw error(503,'Le catalogue partagé est indisponible.');
        const published=new Set((await publicTracks()).map(track=>track.id));
        if(value.featured.some(id=>!published.has(id)))throw error(400,'Seuls les titres du catalogue peuvent être mis en avant.');
      }
      featured=value.featured;
    }
    if(Object.hasOwn(value,'featuredPlaylists')){
      const ids=value.featuredPlaylists;
      if(!Array.isArray(ids)||ids.length>3||new Set(ids).size!==ids.length||
        ids.some(id=>typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)))throw error(400,'Sélection de playlists invalide.');
      const owner=await authenticate(req,(doc,device,now,id)=>id);
      if((await shared.showcase(owner,owner,ids)).length!==ids.length)throw error(400,'Sélectionne tes playlists collaboratives.');
      featuredPlaylists=ids;
    }
    return authenticate(req,doc=>{
      doc.social={...doc.social,bio:value.bio.trim(),color:value.color,discoverable:value.discoverable,
        shareActivity:value.shareActivity??(doc.social?.shareActivity===true),
        privateSession:value.privateSession??(doc.social?.privateSession===true),blend:value.blend??(doc.social?.blend===true),
        paused:value.paused??(doc.social?.paused===true),showStats:value.showStats??(doc.social?.showStats===true),
        featured:featured??doc.social?.featured??[],featuredPlaylists:featuredPlaylists??doc.social?.featuredPlaylists??[],...images};
      return {profile:settings(doc)};
    });
  });
  async function participants(req,value=req.body?.handle,allowSelf=false) {
    const account=await authenticate(req,(doc,device,now,id)=>({id,doc:{social:doc.social,state:doc.state}}));
    const viewer=account.id;
    const username=handle(value);
    if(!username)throw error(400,'Saisis un pseudonyme exact.');
    const target=(await query(`SELECT id,username,data FROM ${accounts} WHERE username=?`,[username])).rows[0];
    if(!target||!allowSelf&&target.id===viewer||document(target).social?.paused||await restricted(target.id))throw error(404,'Profil introuvable.');
    return {viewer,target,own:account.doc};
  }
  require('./social-recaps')({mount,authenticate,participants,relation,stateFor,error});
  require('./social-moderation')({mount,query,accounts,participants,error,admin,mayReport:async(viewer,target)=>{
    const state=stateFor(await relation(viewer,target.id),viewer);
    return ['incoming','outgoing','friends','blocked'].includes(state)||
      state==='none'&&document(target).social?.discoverable===true;
  }});
  mount('blend',async req=>{
    const {viewer,target,own}=await participants(req);
    const other=document(target);
    if(!publicTracks||stateFor(await relation(viewer,target.id),viewer)!=='friends'||
      own.social?.blend!==true||other.social?.blend!==true)throw error(404,'Blend indisponible. Les deux amis doivent l’activer.');
    const catalogue=new Map((await publicTracks()).map(track=>[track.id,track]));
    const taste=doc=>{
      const weights=new Map();
      const add=(id,weight)=>{
        if(catalogue.has(id))weights.set(id,(weights.get(id)||0)+weight);
      };
      for(const favorite of Object.values(doc.state?.favorites||{}))add(favorite.id,3);
      for(const entry of Object.values(doc.state?.history||{}))add(entry.track?.id,1);
      return weights;
    };
    const left=taste(own),right=taste(other);
    const attribute=(weights,key)=>new Set([...weights.keys()].map(id=>String(catalogue.get(id)[key]||'').trim().toLowerCase())
      .filter(value=>value&&!['artiste inconnu','unknown artist'].includes(value)));
    const overlap=(a,b)=>({common:[...a].filter(value=>b.has(value)),size:new Set([...a,...b]).size,
      evidence:a.size>0&&b.size>0});
    const artists=overlap(attribute(left,'artist'),attribute(right,'artist'));
    const genres=overlap(attribute(left,'genre'),attribute(right,'genre'));
    const titles=overlap(new Set(left.keys()),new Set(right.keys()));
    const evidence=[artists,genres,titles].filter(value=>value.evidence);
    const score=evidence.length?Math.round(evidence.reduce((sum,value)=>sum+value.common.length/value.size,0)*100/evidence.length):null;
    const ordered=weights=>[...weights].sort((a,b)=>b[1]-a[1]).map(([id])=>id);
    const a=ordered(left),b=ordered(right);
    const ids=new Set(titles.common.slice(0,10));
    for(let i=0;i<Math.max(a.length,b.length)&&ids.size<24;i++){
      if(a[i])ids.add(a[i]);
      if(b[i]&&ids.size<24)ids.add(b[i]);
    }
    if(stateFor(await relation(viewer,target.id),viewer)!=='friends')throw error(404,'Blend indisponible.');
    return {score,artists:artists.common.length,genres:genres.common.length,titles:titles.common.length,
      tracks:[...ids].map(id=>{const {title,artist}=catalogue.get(id);return {id,title,artist};})};
  });
  mount('find',async req=>{
    const {viewer,target}=await participants(req);
    const state=stateFor(await relation(viewer,target.id),viewer);
    const doc=document(target);
    if(['blocked','unavailable'].includes(state)||state==='none'&&doc.social?.discoverable!==true)
      throw error(404,'Profil introuvable.');
    const profile=state==='friends'?publicCard(target.username,doc):{handle:target.username,name:target.username};
    if(state==='friends'&&publicTracks&&(doc.social?.showStats||doc.social?.featured?.length)){
      const catalogue=new Map((await publicTracks()).map(item=>[item.id,item]));
      profile.featured=(doc.social.featured||[]).flatMap(id=>{
        const track=catalogue.get(id);
        return track?[{id,title:track.title,album:track.album,artist:track.artist}]:[];
      });
      if(doc.social.showStats){
        const count=refs=>new Set(refs.map(ref=>ref?.id).filter(id=>catalogue.has(id))).size;
        profile.stats={favorites:count(Object.values(doc.state?.favorites||{})),
          recent:count(Object.values(doc.state?.history||{}).map(entry=>entry.track))};
      }
      if(stateFor(await relation(viewer,target.id),viewer)!=='friends')throw error(404,'Profil introuvable.');
    }
    if(state==='friends'&&doc.social?.featuredPlaylists?.length){
      profile.playlists=await shared.showcase(target.id,viewer,doc.social.featuredPlaylists);
      if(stateFor(await relation(viewer,target.id),viewer)!=='friends')throw error(404,'Profil introuvable.');
    }
    return {profile,state};
  });
  mount('relationship',async req=>{
    const {viewer,target}=await participants(req);
    const action=req.body?.action;
    if(!['request','accept','decline','cancel','remove','block','unblock'].includes(action))
      throw error(400,'Action inconnue.');
    const [a,b]=pair(viewer,target.id);
    for(let attempt=0;attempt<4;attempt++){
      const current=await relation(viewer,target.id);
      const visible=stateFor(current,viewer);
      if(visible==='unavailable'||visible==='none'&&document(target).social?.discoverable!==true)
        throw error(404,'Profil introuvable.');
      let state=current?.state||'none',sender=current?.sender||null;
      let blockA=current?.block_a||0,blockB=current?.block_b||0;
      if(action==='block'){
        if(viewer===a)blockA=1;else blockB=1;
        state='none';sender=null;
      }else if(action==='unblock'&&visible==='blocked'){
        if(viewer===a)blockA=0;else blockB=0;
      }else if(action==='request'&&visible==='none'&&document(target).social?.discoverable===true){
        state='pending';sender=viewer;
      }else if(action==='accept'&&visible==='incoming'){
        state='friends';sender=null;
      }else if(action==='decline'&&visible==='incoming'||action==='cancel'&&visible==='outgoing'||action==='remove'&&visible==='friends'){
        state='none';sender=null;
      }else throw error(409,'Cette relation ne permet pas cette action.');
      if(visible==='none'&&state==='pending'){
        const {rows}=await query('SELECT COUNT(*) AS count FROM spicify_social_pairs WHERE (a=? OR b=?) AND state<>?',[viewer,viewer,'none']);
        if(Number(rows[0].count)>=200)throw error(409,'Limite de relations atteinte.');
      }
      const now=Date.now();
      const result=current
        ?await query('UPDATE spicify_social_pairs SET state=?,sender=?,block_a=?,block_b=?,updated=?,revision=revision+1 WHERE a=? AND b=? AND revision=?',
          [state,sender,blockA,blockB,now,a,b,current.revision])
        :await query('INSERT INTO spicify_social_pairs(a,b,state,sender,block_a,block_b,updated,revision) VALUES(?,?,?,?,?,?,?,0) ON CONFLICT(a,b) DO NOTHING',
          [a,b,state,sender,blockA,blockB,now]);
      if(result.rowCount)return {relationships:await list(viewer)};
    }
    throw error(409,'La relation vient de changer. Réessaie.');
  });
};
