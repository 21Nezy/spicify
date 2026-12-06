const {randomUUID}=require('node:crypto');

module.exports=({mount,authenticate,participants,relation,stateFor,error})=>{
  const missing=()=>error(404,'Récapitulatif partagé introuvable.');
  function summary(input){
    if(!['month','year'].includes(input?.period)||typeof input?.start!=='string'||
       !/^20\d{2}-(0[1-9]|1[0-2])-01$/.test(input.start)||
       input.period==='year'&&!input.start.endsWith('-01-01')||
       !Number.isInteger(input.seconds)||input.seconds<0||
       !Number.isInteger(input.titles)||input.titles<1||input.titles>100000)
      throw error(400,'Récapitulatif invalide.');
    const start=new Date(input.start+'T00:00:00Z'),end=new Date(start);
    if(start.getTime()>Date.now()+86400000)throw error(400,'Période future.');
    if(input.period==='year')end.setUTCFullYear(end.getUTCFullYear()+1);
    else end.setUTCMonth(end.getUTCMonth()+1);
    if(input.seconds>(end-start)/1000)throw error(400,'Temps d’écoute invalide.');
    // Keep only the aggregate fields shown in the confirmation dialog.
    return {period:input.period,start:input.start,seconds:input.seconds,titles:input.titles};
  }
  const key=(doc,card)=>card?doc.username+'~'+card.id:null;
  mount('recap-manage',req=>authenticate(req,doc=>{
    const action=req.body?.action||'status';
    const previous=doc.social?.recap;
    if(action==='status')return {ref:key(doc,previous),summary:previous?.summary||null};
    if(action==='revoke'){
      if(previous&&req.body?.ref!==key(doc,previous))throw error(409,'Le lien a changé. Actualise le partage.');
      if(previous)delete doc.social.recap;
      return {ref:null,summary:null};
    }
    if(action!=='publish')throw error(400,'Action inconnue.');
    const card={id:randomUUID(),summary:summary(req.body.summary)};
    doc.social={...doc.social,recap:card};
    return {ref:key(doc,card),summary:card.summary};
  }));
  mount('recap-open',async req=>{
    if(typeof req.body?.ref!=='string')throw missing();
    const match=/^([a-z0-9][a-z0-9._-]{2,35})~([a-f0-9-]{36})$/.exec(req.body.ref);
    if(!match)throw missing();
    const {viewer,target}=await participants(req,match[1],true);
    const doc=typeof target.data==='string'?JSON.parse(target.data):target.data;
    const card=doc.social?.recap;
    if(!card||card.id!==match[2]||viewer!==target.id&&stateFor(await relation(viewer,target.id),viewer)!=='friends')
      throw missing();
    return {owner:doc.displayName||target.username,summary:card.summary};
  });
};
