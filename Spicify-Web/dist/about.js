(()=>{
  const check=path=>fetch(path,{signal:AbortSignal.timeout(8000)}).then(response=>{
    if(!response.ok)throw Error('Unavailable');
    return response.json();
  });
  check('./api/health').then(({version})=>{
    document.getElementById('public-release').textContent=version?'Version Web · '+version:'Version Web disponible.';
  }).catch(()=>{document.getElementById('public-release').textContent='Version Web momentanément indisponible.';});
  check('./api/desktop-release').then(({available})=>{
    document.getElementById('windows-release').hidden=available!==true;
    document.getElementById('windows-status').textContent=available?'':'Aucun installateur Windows confirmé pour le moment.';
  }).catch(()=>{document.getElementById('windows-status').textContent='La disponibilité de l’installateur Windows n’a pas pu être vérifiée.';});
})();
