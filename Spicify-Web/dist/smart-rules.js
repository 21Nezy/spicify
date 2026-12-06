((root)=>{
  const search=typeof module==='object'&&module.exports?require('./smart-search'):root.spicifySmartSearch;
  const keys=['include','either','exclude'];
  function parse(value){
    if(value===undefined||value===null)return {include:'',either:'',exclude:''};
    if(typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))return null;
    const config={};
    for(const key of keys){
      const input=value[key]??'';
      if(typeof input!=='string'||input.length>240)return null;
      const clauses=input.split('\n').map(line=>line.trim()).filter(Boolean);
      if(clauses.length>6||clauses.some(clause=>{
        const parsed=search.parse(clause);
        return parsed.invalid.length||parsed.filters.some(filter=>filter.field==='lyrics')||
          !parsed.filters.length&&!parsed.terms.length&&!parsed.order;
      }))return null;
      config[key]=clauses.join('\n');
    }
    return config;
  }
  function filter(library,value,getContext){
    const config=parse(value);
    if(!config)return [];
    const collect=text=>text.split('\n').filter(Boolean).map(clause=>{
      const query=search.parse(clause);
      const context=getContext(library,query);
      return new Set(search.search(library,query,context).map(track=>track.id));
    });
    const include=collect(config.include),either=collect(config.either),exclude=collect(config.exclude);
    return library.filter(track=>include.every(set=>set.has(track.id))&&
      (!either.length||either.some(set=>set.has(track.id)))&&!exclude.some(set=>set.has(track.id)));
  }
  const api=Object.freeze({parse,filter});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.spicifySmartRules=api;
})(globalThis);
