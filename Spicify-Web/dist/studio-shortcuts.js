(() => {
  const local=(fr,en)=>uiLanguage==='en'?en:fr;
  const press=id=>()=>$(id).click();
  const volume=step=>()=>{
    const slider=$('volume');
    slider.value=Math.max(0,Math.min(1,Number(slider.value)+step));
    slider.dispatchEvent(new Event('input'));
  };
  const favorite=()=>{
    const track=tracks().find(item=>item.id===current);
    if(track)toggleFavorite(track);
  };
  const actions=[
    ['play',local('Lecture ou pause','Play or pause'),press('play')],
    ['next',local('Morceau suivant','Next track'),press('next')],
    ['prev',local('Morceau précédent','Previous track'),press('prev')],
    ['quieter',local('Baisser le volume','Volume down'),volume(-.05)],
    ['louder',local('Monter le volume','Volume up'),volume(.05)],
    ['search',local('Rechercher','Search'),()=>$('search').focus()],
    ['favorite',local('Ajouter ou retirer le favori','Toggle favorite'),favorite],
    ['queue',local('File d’attente','Queue'),press('queue-open')],
    ['lyrics',local('Paroles','Lyrics'),press('open-lyrics')],
    ['fullscreen',local('Plein écran','Full screen'),press('fullscreen')],
    ['mini',local('Mini-lecteur','Mini player'),press('mini-player')],
    ['studio','Studio',press('open-studio')],
    ['layout',local('Disposition','Layout'),()=>window.spicifyOpenLayout()]
  ];
  const key='studio-shortcuts';
  const load=()=>window.spicifyStudioPreferences.validate(key,read(key,{}))||{};
  let assigned=load();
  const panel=element('details','studio-utility','');
  panel.append(element('summary','',local('Raccourcis personnalisés','Custom shortcuts')),
    element('p','studio-status',local('Chaque raccourci utilise Alt + Maj et une lettre.','Each shortcut uses Alt + Shift and a letter.')));
  const fields=element('div','studio-fields','');
  const status=element('p','studio-status','');
  status.setAttribute('role','status');
  const controls=new Map();
  function refresh(){
    for(const [id,select] of controls)select.value=assigned[id]||'';
  }
  for(const [id,title] of actions){
    const field=element('label','studio-field',title),select=element('select','','');
    select.add(new Option(local('Aucun','None'),''));
    for(const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ')select.add(new Option(letter,'Key'+letter));
    select.onchange=()=>{
      const conflict=actions.find(([action])=>action!==id&&assigned[action]===select.value);
      if(conflict){
        status.textContent=local('Lettre déjà attribuée à ','Letter already assigned to ')+conflict[1]+'.';
        refresh();return;
      }
      if(select.value)assigned[id]=select.value;
      else delete assigned[id];
      save(key,assigned);
      status.textContent=local('Raccourci enregistré.','Shortcut saved.');
    };
    field.append(select);fields.append(field);controls.set(id,select);
  }
  const reset=element('button','',local('Restaurer les raccourcis','Restore shortcuts'));
  reset.type='button';
  reset.onclick=()=>{
    assigned={};save(key,assigned);refresh();
    status.textContent=local('Raccourcis restaurés.','Shortcuts restored.');
  };
  panel.append(fields,reset,status);$('design-studio').append(panel);
  refresh();
  window.addEventListener('spicify:studio-sync',event=>{
    if(event.detail.includes(key)){assigned=load();refresh();}
  });
  document.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.repeat||!event.altKey||!event.shiftKey||event.ctrlKey||event.metaKey||
       !document.body.classList.contains('authenticated')||document.querySelector('dialog[open]')||
       event.target.closest?.('input,select,textarea,[contenteditable]'))return;
    const action=actions.find(([id])=>assigned[id]===event.code);
    if(action){event.preventDefault();action[2]();}
  });
})();
