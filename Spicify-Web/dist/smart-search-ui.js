(() => {
  const local=(fr,en)=>uiLanguage==='en'?en:fr;
  const search=$('search');
  search.maxLength=240;
  const panel=element('dialog','studio-design smart-search','');
  const title=element('h2','',local('Recherche avancée','Advanced search'));
  title.id='smart-search-title';panel.setAttribute('aria-labelledby',title.id);
  const button=(label,action)=>{
    const node=element('button','',label);node.type='button';node.onclick=action;return node;
  };
  const status=element('p','studio-status','');status.setAttribute('role','status');
  const head=element('div','studio-title','');head.append(title,button(local('Fermer','Close'),()=>panel.close()));
  const help=element('p','studio-status',local('Les filtres se combinent. Les morceaux sans donnée restent hors des résultats filtrés.',
    'Filters combine. Tracks without the requested data stay out of filtered results.'));
  const form=element('form','',''),grid=element('div','studio-fields','');
  const controls=new Map();
  function field(key,label,placeholder,type='text'){
    const wrapper=element('label','studio-field',label);
    const input=element('input','','');input.type=type;input.maxLength=70;
    if(placeholder)input.placeholder=placeholder;
    wrapper.append(input);grid.append(wrapper);
    controls.set(key,input);return input;
  }
  field('text',local('Mots recherchés','Search terms'));
  field('lyrics',local('Extrait de paroles','Lyric excerpt'));
  field('artist',local('Artiste','Artist'));field('album','Album');
  field('genre','Genre');field('year',local('Année','Year'),'2015..2020');
  field('bpm','BPM','>120');field('duration',local('Durée','Duration'),'<3:30');
  field('key',local('Tonalité','Musical key'),'C minor');
  field('month',local('Mois d’écoute','Listening month'),'2026-01');
  function options(key,label,entries){
    const wrapper=element('label','studio-field',label),select=element('select','','');
    select.add(new Option(local('Tous','Any'),''));
    for(const [id,title] of entries)select.add(new Option(title,id));
    wrapper.append(select);grid.append(wrapper);controls.set(key,select);
  }
  options('quality',local('Format','Format'),[['lossless',local('Sans perte','Lossless')],['flac','FLAC'],['alac','ALAC'],['mp3','MP3'],['aac','AAC'],['opus','Opus']]);
  options('mood',local('Ambiance par tempo','Mood by tempo'),[
    ['calm',local('Tempo lent','Slower tempo')],['energy',local('Tempo rapide','Faster tempo')]
  ]);
  options('is',local('Bibliothèque','Library'),[
    ['favorite',local('Favoris','Favorites')],['downloaded',local('Téléchargés','Downloaded')],
    ['unplayed',local('Sans écoute enregistrée','No recorded plays')],['played',local('Déjà écoutés','Previously played')]
  ]);
  const apply=element('button','',local('Appliquer les filtres','Apply filters'));apply.type='submit';
  const toolbar=element('div','studio-toolbar','');
  toolbar.append(apply,button(local('Réinitialiser','Reset'),()=>{form.reset();status.textContent='';}),
    button(local('Enregistrer la recherche actuelle','Save current search'),()=>storeSearch(search.value,true)));
  form.append(grid,toolbar);
  form.onsubmit=event=>{
    event.preventDefault();
    const components=[];
    for(const [key,input] of controls){
      const value=input.value.trim().replace(/"/g,'');
      if(value)components.push(key==='text'?value:key+':"'+value+'"');
    }
    const value=components.join(' ');
    if(value.length>240){status.textContent=local('Recherche trop longue.','Search is too long.');return;}
    if(window.spicifySmartSearch.parse(value).invalid.length){
      status.textContent=local('Vérifie le format des filtres. Exemples visibles dans le formulaire.','Check the filter format. Examples appear in the form.');
      return;
    }
    execute(value);
  };
  const empty=element('p','studio-status','');
  const saved=element('ul','studio-home-order',''),recent=element('ul','studio-home-order','');
  function stored(key){
    const value=read(key,[]);
    return Array.isArray(value)?value.filter(query=>typeof query==='string'&&query.length>0&&query.length<=240).slice(0,20):[];
  }
  const keyOf=pinned=>pinned?'smart-search-saved':'smart-search-recent';
  function storeSearch(value,pinned){
    const query=value.trim();
    if(!query||query.length>240){
      if(pinned)status.textContent=local('Saisis d’abord une recherche.','Enter a search first.');
      return;
    }
    const key=keyOf(pinned),previous=stored(key);
    save(key,[query,...previous.filter(item=>item!==query)].slice(0,pinned?20:12));
    if(panel.open)renderLists();
  }
  function executionNotice(value){
    const parsed=window.spicifySmartSearch.parse(value);
    if(parsed.invalid.length){empty.textContent=local('Un filtre est invalide.','A filter is invalid.');return;}
    if(parsed.filters.some(item=>item.field==='lyrics')){
      const state=window.spicifyLyricsSearch?.status();
      empty.textContent=state==='loading'?local('Lecture de l’index de paroles…','Loading lyric index…'):
        state==='unavailable'?local('Impossible d’ouvrir l’index de paroles.','Could not open the lyric index.'):
        local('Recherche dans les paroles importées ou déjà affichées depuis la bibliothèque.','Searches imported lyrics and lyrics previously displayed from the library.');
      return;
    }
    if(parsed.filters.some(item=>item.field==='state'&&item.value==='unplayed')){
      empty.textContent=local('Résultats d’après les écoutes connues sur cet appareil.','Results use known plays on this device.');return;
    }
    if(parsed.filters.some(item=>item.field==='similar')){
      empty.textContent=local('Similarité basée sur les genres renseignés.','Similarity uses available genre tags.');return;
    }
    if(parsed.filters.some(item=>item.field==='mood')){
      empty.textContent=local('Ambiance estimée à partir du tempo disponible.','Mood estimated from available tempo.');return;
    }
    empty.textContent='';
  }
  function execute(query){
    search.value=query;
    search.dispatchEvent(new Event('input',{bubbles:true}));
    storeSearch(query,false);
    panel.close();
    $('collection-title').focus();
  }
  function renderLists(){
    for(const [container,pinned] of [[saved,true],[recent,false]]){
      const key=keyOf(pinned);
      container.replaceChildren(...stored(key).map(query=>{
        const row=element('li','','');
        row.append(button(query,()=>execute(query)),button(local('Retirer','Remove'),()=>{
          save(key,stored(key).filter(item=>item!==query));renderLists();
        }));
        return row;
      }));
      if(!container.childElementCount)container.append(element('li','studio-status',local('Aucune recherche.','No searches.')));
    }
  }
  panel.append(head,help,form,status,element('h3','',local('Recherches enregistrées','Saved searches')),saved,
    element('h3','',local('Recherches récentes','Recent searches')),recent);
  document.body.append(panel);
  $('collection-title').after(empty);
  const opener=$('smart-search-open');
  opener.onclick=()=>{
    form.reset();controls.get('text').value=search.value;
    status.textContent='';renderLists();panel.showModal();
  };
  opener.textContent=local('Filtres','Filters');
  search.addEventListener('keydown',event=>{if(event.key==='Enter')storeSearch(search.value,false);},true);
  window.addEventListener('spicify:premium-render',()=>executionNotice(search.value));
})();
