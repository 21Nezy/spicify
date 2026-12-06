(()=>{
  const trigger=$('manage-library');
  if(window.spicifyDesktop)return;
  const direct=new URLSearchParams(location.search).get('admin')==='library';
  let loading=false;
  window.spicifyLibraryAuthorized=async()=>{
    try{
      const response=await fetch('/api/admin/library/session',{cache:'no-store',signal:AbortSignal.timeout(3500)});
      return response.ok&&(await response.json()).authorized===true;
    }catch{return false;}
  };
  function load(){
    if(loading)return;
    loading=true;
    trigger.setAttribute('aria-busy','true');
    const script=document.createElement('script');
    script.src='./library-manager.js?v=760.5';
    script.onload=()=>{
      loading=false;trigger.removeAttribute('aria-busy');
      if(!direct&&trigger.onclick!==load)trigger.click();
    };
    script.onerror=()=>{
      loading=false;trigger.removeAttribute('aria-busy');script.remove();
      notice(uiLanguage==='en'?'Could not load the library manager.':'Impossible de charger le gestionnaire de bibliothèque.');
    };
    document.head.append(script);
  }
  trigger.onclick=load;
  if(direct)load();
})();
