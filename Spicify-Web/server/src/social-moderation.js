const {randomUUID}=require('node:crypto');
const categories=new Set(['harassment','spam','impersonation','other']);
const decisions=new Set(['dismissed','resolved']);

module.exports=({mount,query,accounts,participants,mayReport,error,admin})=>{
  mount('report',async req=>{
    const category=req.body?.category;
    if(!categories.has(category))throw error(400,'Choisis un motif de signalement.');
    const {viewer,target}=await participants(req);
    if(!await mayReport(viewer,target))throw error(404,'Profil introuvable.');
    const now=Date.now();
    const id=randomUUID();
    const {rowCount}=await query(`INSERT INTO spicify_social_reports(id,reporter,target,category,created,bucket,status)
      SELECT ?,?,?,?,CAST(? AS bigint),CAST(? AS bigint),'pending'
      WHERE NOT EXISTS(SELECT 1 FROM spicify_social_reports WHERE reporter=? AND target=? AND created>?)
      ON CONFLICT(reporter,target,bucket) DO NOTHING`,
      [id,viewer,target.id,category,now,Math.floor(now/86400000),viewer,target.id,now-86400000]);
    if(!rowCount)throw error(409,'Tu as déjà envoyé un signalement pour ce profil.');
    return {reported:true};
  });
  admin.list=async()=>{
    const {rows}=await query(`SELECT r.id,u.username AS handle,r.category,r.created,r.status,
      COALESCE((SELECT decision FROM spicify_social_moderation_log WHERE target=r.target ORDER BY created DESC LIMIT 1),'restored') AS restriction
      FROM spicify_social_reports r JOIN ${accounts} u ON u.id=r.target
      ORDER BY r.created DESC LIMIT 100`,[]);
    return {reports:rows};
  };
  admin.restrict=async input=>{
    if(typeof input?.id!=='string'||!/^[a-f0-9-]{36}$/.test(input.id)||typeof input.enabled!=='boolean')
      throw error(400,'Restriction invalide.');
    const report=(await query('SELECT target FROM spicify_social_reports WHERE id=?',[input.id])).rows[0];
    if(!report)throw error(404,'Signalement introuvable.');
    for(let attempt=0;attempt<4;attempt++){
      const last=(await query('SELECT created FROM spicify_social_moderation_log WHERE target=? ORDER BY created DESC LIMIT 1',[report.target])).rows[0];
      const created=Math.max(Date.now(),Number(last?.created||0)+1);
      const result=await query(`INSERT INTO spicify_social_moderation_log(id,target,decision,created) VALUES(?,?,?,?)
        ON CONFLICT(target,created) DO NOTHING`,[randomUUID(),report.target,input.enabled?'restricted':'restored',created]);
      if(result.rowCount)return {saved:true};
    }
    throw error(409,'Une autre décision vient d’être enregistrée.');
  };
  admin.review=async input=>{
    const id=input?.id;
    if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)||!decisions.has(input?.decision))
      throw error(400,'Décision invalide.');
    const {rowCount}=await query(`UPDATE spicify_social_reports SET status=?,reviewed=?
      WHERE id=? AND status='pending'`,[input.decision,Date.now(),id]);
    if(!rowCount)throw error(409,'Ce signalement a déjà été traité ou supprimé.');
    return {saved:true};
  };
};
