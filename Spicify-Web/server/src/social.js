module.exports = ({router, wrap, authenticate, storage, middleware, error, publicTracks}) => {
  const {query, accounts} = storage;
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
    shareActivity:doc.social?.shareActivity===true, privateSession:doc.social?.privateSession===true});
  const document = row => typeof row.data==='string' ? JSON.parse(row.data) : row.data;
  const stateFor = (row, viewer) => {
    if(!row)return 'none';
    const ownsBlock = viewer===row.a ? row.block_a : row.block_b;
    if(ownsBlock)return 'blocked';
    if(row.block_a||row.block_b)return 'unavailable';
    return row.state==='pending' ? (row.sender===viewer?'outgoing':'incoming') : row.state;
  };
  const pair = (first,second) => [first,second].sort();
  async function relation(first,second) {
    return (await query('SELECT * FROM spicify_social_pairs WHERE a=? AND b=?',pair(first,second))).rows[0];
  }
  async function list(viewer) {
    const {rows}=await query(`SELECT p.*,u.username,u.data FROM spicify_social_pairs p
      JOIN ${accounts} u ON u.id=CASE WHEN p.a=? THEN p.b ELSE p.a END
      WHERE (p.a=? OR p.b=?) AND (p.state<>'none' OR (p.a=? AND p.block_a=1) OR (p.b=? AND p.block_b=1))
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
    res.json(await handler(req));
  }));
  require('./social-playlists')({mount,authenticate,query,accounts,relation,stateFor,publicTracks,error});
  mount('me',async req=>{
    const current=await authenticate(req,(doc,device,now,id)=>({profile:settings(doc),id}));
    return {profile:current.profile,relationships:await list(current.id)};
  });
  mount('profile',req=>authenticate(req,doc=>{
    const value=req.body||{};
    if(typeof value.bio!=='string'||value.bio.length>240||typeof value.discoverable!=='boolean'||
      typeof value.color!=='string'||!/^#[0-9a-f]{6}$/i.test(value.color))
      throw error(400,'Profil social invalide.');
    for(const key of ['shareActivity','privateSession']){
      if(Object.hasOwn(value,key)&&typeof value[key]!=='boolean')throw error(400,'Visibilité de l’activité invalide.');
    }
    const images={};
    for(const [key,limit] of [['avatar',18000],['banner',42000]]){
      if(!Object.hasOwn(value,key))continue;
      if(!photo(value[key],limit))throw error(400,'Image de profil invalide.');
      images[key]=value[key];
    }
    doc.social={...doc.social,bio:value.bio.trim(),color:value.color,discoverable:value.discoverable,
      shareActivity:value.shareActivity??(doc.social?.shareActivity===true),
      privateSession:value.privateSession??(doc.social?.privateSession===true),...images};
    return {profile:settings(doc)};
  }));
  async function participants(req) {
    const viewer=await authenticate(req,(doc,device,now,id)=>id);
    const username=handle(req.body?.handle);
    if(!username)throw error(400,'Saisis un pseudonyme exact.');
    const target=(await query(`SELECT id,username,data FROM ${accounts} WHERE username=?`,[username])).rows[0];
    if(!target||target.id===viewer)throw error(404,'Profil introuvable.');
    return {viewer,target};
  }
  mount('find',async req=>{
    const {viewer,target}=await participants(req);
    const state=stateFor(await relation(viewer,target.id),viewer);
    const doc=document(target);
    if(['blocked','unavailable'].includes(state)||state==='none'&&doc.social?.discoverable!==true)
      throw error(404,'Profil introuvable.');
    return {profile:state==='friends'?publicCard(target.username,doc):{handle:target.username,name:target.username},state};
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
