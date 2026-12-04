(() => {
  const allowed=new Set(['track','album','artist','playlist','profile','recap']);
  const valid=value=>typeof value==='string'&&value.length>0&&value.length<=240&&!/[\x00-\x1f]/.test(value);
  const local=(fr,en)=>uiLanguage==='en'?en:fr;
  const panel=element('dialog','studio-design social-dialog','');
  const title=element('h2','',local('Partager dans Spicify','Share in Spicify'));
  title.id='share-title';panel.setAttribute('aria-labelledby',title.id);
  const caption=element('p','',''),field=element('input','','');
  field.type='url';field.readOnly=true;field.setAttribute('aria-label',local('Lien de partage','Share link'));
  const status=element('p','studio-status','');status.setAttribute('role','status');
  function button(label,action){
    const node=element('button','',label);node.type='button';node.onclick=action;return node;
  }
  const tools=element('div','studio-toolbar','');
  tools.append(button(local('Copier le lien','Copy link'),async()=>{
    field.select();
    try{await navigator.clipboard.writeText(field.value);status.textContent=local('Lien copié.','Link copied.');}
    catch{status.textContent=local('Le lien est sélectionné. Copie-le avec ton clavier.','The link is selected. Copy it using your keyboard.');}
  }),button(local('Fermer','Close'),()=>panel.close()));
  panel.append(title,caption,field,tools,status);document.body.append(panel);
  async function share(kind,id,label,parent){
    if(!allowed.has(kind)||!valid(id))return;
    try{
      const site=window.spicifyDesktop?new URL((await window.spicifyDesktop.state()).config.site):new URL(location.origin);
      if(site.protocol!=='https:'&&!(site.protocol==='http:'&&['127.0.0.1','localhost'].includes(site.hostname)))return;
      const url=new URL(site.pathname,site.origin);
      url.searchParams.set('share',kind);url.searchParams.set('ref',id);
      caption.textContent=label;field.value=url.href;status.textContent='';
      if(parent?.open)parent.close();
      if(!panel.open)panel.showModal();
      field.select();
    }catch{notice(local('Lien de partage indisponible.','Share link unavailable.'));}
  }
  window.spicifyShare=share;
  const parameters=new URLSearchParams(location.search);
  const kind=parameters.get('share'),id=parameters.get('ref');
  if(!allowed.has(kind)||!valid(id))return;
  let opened=false;
  const ready=new MutationObserver(()=>{if(document.body.classList.contains('authenticated')){ready.disconnect();open();}});
  function open(){
    if(opened||!allowed.has(kind)||!valid(id)||!document.body.classList.contains('authenticated'))return;
    if(['playlist','profile','recap'].includes(kind)){
      if(!window.spicifyConnectActive){
        notice(local('Connecte-toi pour ouvrir ce lien privé.','Sign in to open this private link.'));
        return;
      }
      const reader=kind==='playlist'?window.spicifyCollaborativePlaylists:
        kind==='recap'?window.spicifyOpenSharedRecap:window.spicifySocialProfile;
      if(!reader)return;
      opened=true;reader(id);
    }else{
      const library=tracks().filter(track=>!track.local);
      if(!library.length)return;
      if(kind==='track'){
        const track=library.find(item=>item.id===id);
        if(!track)return;
        opened=true;
        selectedMix={title:track.title,ids:[id]};view='mix';groupSelection=null;$('search').value='';render();
        $('collection-title').focus();
      }else{
        const type=kind==='album'?'albums':'artists';
        const group=window.spicifyNavigation.groups(type,library).find(item=>item.id===id);
        if(!group)return;
        opened=true;window.spicifyNavigation.open(type,group);
      }
    }
    if(opened){
      parameters.delete('share');parameters.delete('ref');
      window.history.replaceState(window.history.state,'',location.pathname+(parameters.size?'?'+parameters:'')+location.hash);
    }
  }
  window.addEventListener('spicify:catalogue-updated',()=>queueMicrotask(open));
  window.addEventListener('spicify:desktop-catalogue',()=>queueMicrotask(open));
  window.addEventListener('spicify:connect-signed-in',open);
  if(!document.body.classList.contains('authenticated'))ready.observe(document.body,{attributes:true,attributeFilter:['class']});
  setTimeout(open,0);
})();
