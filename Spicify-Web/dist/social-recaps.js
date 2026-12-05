(() => {
  const local=(fr,en)=>uiLanguage==='en'?en:fr;
  const dialog=element('dialog','studio-design social-dialog','');
  const heading=element('h2','',local('Récapitulatif partagé','Shared recap'));
  heading.id='social-recap-title';dialog.setAttribute('aria-labelledby',heading.id);
  const content=element('div','',''),status=element('p','studio-status','');
  status.setAttribute('role','status');
  let generation=0,busy=false;
  function button(label,action){
    const node=element('button','',label);node.type='button';node.onclick=action;return node;
  }
  const header=element('div','studio-title','');
  header.append(heading,button(local('Fermer','Close'),()=>dialog.close()));
  dialog.append(header,content,status);document.body.append(dialog);
  dialog.addEventListener('close',()=>{
    if(dialog.open)return;
    generation++;busy=false;content.inert=false;
  });
  async function ask(route,body,update){
    if(busy)return;
    const active=generation;
    busy=true;content.inert=true;status.textContent=local('Chargement…','Loading…');
    let response;
    try{response=await window.spicifySocialRequest(route,body);}
    catch(error){if(active===generation&&dialog.open)status.textContent=error.message;return;}
    finally{if(active===generation){busy=false;content.inert=false;}}
    if(active===generation&&dialog.open){status.textContent='';update(response);}
  }
  function open(parent){
    generation++;busy=false;content.inert=false;content.replaceChildren();status.textContent='';
    if(parent?.open)parent.close();
    if(!dialog.open)dialog.showModal();
  }
  function lines(summary){
    const locale=uiLanguage==='en'?'en':'fr';
    const date=new Intl.DateTimeFormat(locale,{year:'numeric',...(summary.period==='month'?{month:'long'}:{}),timeZone:'UTC'})
      .format(new Date(summary.start+'T00:00:00Z'));
    const hours=Math.floor(summary.seconds/3600),minutes=Math.floor(summary.seconds%3600/60);
    const elapsed=hours?hours+' h '+minutes+' min':minutes?minutes+' min':summary.seconds+' s';
    return [element('strong','',date),element('p','',local('Temps d’écoute','Listening time')+' · '+elapsed),
      element('p','',local('Titres distincts','Unique tracks')+' · '+new Intl.NumberFormat(locale).format(summary.titles))];
  }
  window.spicifyOpenSharedRecap=ref=>{
    open();
    ask('recap-open',{ref},({owner,summary})=>{
      content.append(element('h3','',owner),...lines(summary));
    });
  };
  window.spicifyManageSharedRecap=(draft,parent)=>{
    open(parent);
    function render(saved){
      content.replaceChildren();
      if(draft){
        const preview=element('section','studio-utility','');
        preview.append(element('h3','',local('Aperçu avant partage','Preview before sharing')),...lines(draft),
          element('p','studio-status',local(
            'Le lien montre ces chiffres à tes amis Spicify. Tu peux le désactiver à tout moment.',
            'The link shows these numbers to your Spicify friends. You can deactivate it at any time.')));
        preview.append(button(saved.ref?local('Remplacer le lien actif','Replace active link'):local('Créer un lien privé','Create private link'),()=>{
          ask('recap-manage',{action:'publish',summary:draft},result=>render(result));
        }));
        content.append(preview);
      }
      if(saved.ref){
        const current=element('section','studio-utility','');
        current.append(element('h3','',local('Lien actif','Active link')),...lines(saved.summary),
          button(local('Voir le lien','View link'),()=>window.spicifyShare?.('recap',saved.ref,heading.textContent,dialog)),
          button(local('Désactiver le lien','Deactivate link'),()=>ask('recap-manage',{action:'revoke',ref:saved.ref},render)));
        content.append(current);
      }else if(!draft)content.append(element('p','',local('Aucun récapitulatif partagé.','No shared recap.')));
    }
    ask('recap-manage',{action:'status'},render);
  };
})();
