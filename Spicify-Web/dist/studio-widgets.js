(() => {
  const local=(fr,en)=>uiLanguage==='en'?en:fr;
  const section=$('studio-home-widgets');
  const cards=section.querySelector('.cards');
  const key='studio-widgets';
  const choices=[
    ['current',local('Morceau actuel','Now playing')],
    ['recent',local('Dernière écoute','Last played')],
    ['downloads',local('Téléchargements','Downloads')],
    ['time',local('Temps d’écoute aujourd’hui','Listening time today')]
  ];
  const load=()=>window.spicifyStudioPreferences.validate(key,read(key,[]))||[];
  let visible=load();
  const panel=element('details','studio-utility','');
  panel.append(element('summary','',local('Widgets de l’accueil','Home widgets')));
  const fields=element('div','studio-fields','');
  const status=element('p','studio-status','');status.setAttribute('role','status');
  const inputs=new Map();
  for(const [id,title] of choices){
    const field=element('label','studio-field',title),control=element('input','','');
    control.type='checkbox';control.checked=visible.includes(id);
    control.onchange=()=>{
      if(control.checked&&visible.length===3){
        control.checked=false;status.textContent=local('Tu peux choisir jusqu’à trois widgets.','Choose up to three widgets.');return;
      }
      visible=control.checked?[...visible,id]:visible.filter(value=>value!==id);
      save(key,visible);status.textContent='';
      renderWidgets(tracks());
    };
    field.append(control);fields.append(field);inputs.set(id,control);
  }
  panel.append(fields,status);$('design-studio').append(panel);
  let signature;
  function renderWidgets(library){
    section.hidden=!visible.length;
    if(!visible.length){cards.replaceChildren();signature=undefined;return;}
    const playing=library.find(track=>track.id===current);
    const recentId=history[0];
    const recent=recentId&&library.find(track=>track.id===recentId);
    const downloaded=visible.includes('downloads')?library.filter(track=>track.id.startsWith('offline-')).length:0;
    let seconds=0;
    if(visible.includes('time')){
      const count=new Date();
      const date=[count.getFullYear(),count.getMonth()+1,count.getDate()].map(value=>String(value).padStart(2,'0')).join('-');
      seconds=Object.values(read('recap-days',{})[date]||{}).reduce((total,entry)=>total+Math.max(0,Number(entry?.duration)||0),0);
    }
    const next=JSON.stringify([visible,playing?.id,playing?.title,recent?.id,recent?.title,downloaded,Math.floor(seconds)]);
    if(signature===next)return;
    signature=next;
    const items=[];
    for(const id of visible){
      const title=choices.find(([key])=>key===id)[1];
      const track=id==='current'?playing:id==='recent'?recent:null;
      const text=track?.title??(id==='downloads'?String(downloaded):id==='time'?formatTime(seconds):local('Aucun morceau','No track'));
      const action=id==='current'?(track?()=>$('fullscreen').click():null):id==='recent'
        ?(track?()=>playTrack(track):null):id==='time'?()=>$('open-recap').click():()=>{
          document.querySelector('.side [data-view=local]').click();
        };
      const card=element(action?'button':'div','music-card studio-widget','');
      if(action){card.type='button';card.onclick=action;}
      card.append(element('span','track-meta',title),element('strong','track-title',text));
      items.push(card);
    }
    cards.replaceChildren(...items);
  }
  window.spicifyHomeWidgets=renderWidgets;
  window.addEventListener('spicify:studio-sync',event=>{
    if(!event.detail.includes(key))return;
    visible=load();for(const [id,input] of inputs)input.checked=visible.includes(id);
    renderWidgets(tracks());
  });
})();
