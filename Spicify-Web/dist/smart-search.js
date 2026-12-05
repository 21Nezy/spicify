((root)=>{
  const normalize=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/œ/g,'oe').replace(/æ/g,'ae').trim();
  const words=value=>normalize(value).match(/[\p{L}\p{N}]+/gu)||[];
  const metadataWords=/[\p{L}\p{N}]+/gu;
  const fields={
    title:'title',titre:'title',artist:'artist',artiste:'artist',album:'album',genre:'genre',
    year:'year',annee:'year',bpm:'bpm',duration:'duration',duree:'duration',
    key:'key',tonalite:'key',quality:'quality',qualite:'quality',is:'state',etat:'state',month:'month',mois:'month',
    plays:'plays',ecoutes:'plays',added:'added',ajout:'added',lyrics:'lyrics',paroles:'lyrics',mood:'mood',ambiance:'mood'
  };
  const naturalGenres=['hip hop','hip-hop','rap','jazz','rock','pop','classique','metal','reggae','soul','house','techno','blues','funk','r&b'];
  const stateValues={favorite:'favorite',favori:'favorite',downloaded:'downloaded',telecharge:'downloaded',
    unplayed:'unplayed',jamais:'unplayed',played:'played',ecoute:'played',rare:'rare'};
  const levels=['lossless','flac','alac','wav','aiff','mp3','aac','opus','ogg','vorbis'];
  function number(value,field){
    if(field==='duration'&&/^\d{1,3}:[0-5]\d$/.test(value)){
      const [minutes,seconds]=value.split(':').map(Number);
      return minutes*60+seconds;
    }
    return /^\d{1,6}(?:\.\d{1,2})?$/.test(value)?Number(value):NaN;
  }
  function numeric(value,field){
    const range=/^(.*?)\.\.(.+)$/.exec(value);
    if(range){
      const min=number(range[1],field),max=number(range[2],field);
      if(Number.isFinite(min)&&Number.isFinite(max)&&min<=max)return {field,op:'range',min,max};
      return null;
    }
    const match=/^(>=|<=|>|<|=)?(.+)$/.exec(value);
    const bound=match&&number(match[2],field);
    return Number.isFinite(bound)?{field,op:match[1]||'=',bound}:null;
  }
  const months=['janvier','fevrier','mars','avril','mai','juin','juillet','aout','septembre','octobre','novembre','decembre'];
  const englishMonths=['january','february','march','april','may','june','july','august','september','october','november','december'];
  function parse(input,now=new Date()){
    const filters=[],invalid=[];
    let order=null;
    let text=normalize(input).slice(0,240);
    text=text.replace(/(^|\s)([a-z]+):(?:"([^"]*)"|([^\s]+))/g,(token,space,key,quoted,bare)=>{
      if(!Object.hasOwn(fields,key))return token;
      const field=fields[key],value=(quoted??bare).trim();
      let filter;
      if(['bpm','year','duration','plays','added'].includes(field))filter=numeric(value,field);
      else if(field==='state')filter=Object.hasOwn(stateValues,value)?{field,value:stateValues[value]}:null;
      else if(field==='quality')filter=levels.includes(value)?{field,value}:null;
      else if(field==='mood')filter=['calm','calme','energy','energie'].includes(value)?
        {field,value:value.startsWith('calm')?'calm':'energy'}:null;
      else if(field==='month')filter=/^(?:19|20)\d{2}-(0[1-9]|1[0-2])$/.test(value)?{field,value}:null;
      else if(value)filter={field,value};
      if(filter)filters.push(filter);else invalid.push(key);
      return space;
    });
    const recognize=(pattern,fn)=>{text=text.replace(pattern,(...args)=>{fn(...args);return ' ';});};
    recognize(/(?:sortis? |sorties? |released )?\b(?:entre|between) ((?:19|20)\d{2}) (?:et|and) ((?:19|20)\d{2})\b/g,
      (match,min,max)=>{const range=numeric(min+'..'+max,'year');if(range)filters.push(range);else invalid.push('year');});
    recognize(/\b(?:des annees|annees|from the|from) ((?:19|20)\d0)s?\b/g,(_match,year)=>{
      filters.push({field:'year',op:'range',min:Number(year),max:Number(year)+9});
    });
    recognize(/\bbpm (superieur a|inferieur a|above|below|over|under|au moins|at least|>=|<=|>|<) (\d{1,3})\b/g,
      (_match,op,value)=>filters.push({field:'bpm',op:['au moins','at least','>='].includes(op)?'>=':
        ['superieur a','above','over','>'].includes(op)?'>':op==='<='?'<=':'<',bound:Number(value)}));
    recognize(/\b(?:jamais ecoutes?|jamais ecoutees?|never played|unplayed)\b/g,
      ()=>filters.push({field:'state',value:'unplayed'}));
    recognize(/\b(?:rarement ecoutes?|rarement ecoutees?|rarely played)\b/g,
      ()=>filters.push({field:'state',value:'rare'}));
    recognize(/\b(?:les plus ecoutes?|les plus ecoutees?|most played)\b/g,()=>{order='played';});
    if(order)recognize(/\b(?:en|in) ([a-z]+)(?: ((?:19|20)\d{2}))?\b/g,(match,name,year)=>{
      const month=1+Math.max(months.indexOf(name),englishMonths.indexOf(name));
      if(month){
        const selectedYear=year||now.getFullYear()-Number(month>now.getMonth()+1);
        filters.push({field:'month',value:selectedYear+'-'+String(month).padStart(2,'0')});
      }else invalid.push('month');
    });
    recognize(/\b(?:similaires? a|similar to)\s+([^,]+)$/,(_match,value)=>filters.push({field:'similar',value:value.trim()}));
    recognize(/\b(?:des |de la )?(?:musiques?|morceaux|titres|songs|tracks) (calmes?|energiques?|calm|energetic)(?: pour le soir| for the evening)?\b/g,
      (_match,mood)=>filters.push({field:'mood',value:mood.startsWith('calm')?'calm':'energy'}));
    if(filters.some(item=>['year','bpm','state','similar'].includes(item.field))||order){
      text=text.replace(/\b(?:de la musique|des morceaux|des titres|des musiques|de morceaux|mes musiques|mes titres|songs|tracks|music|que je n['’]ai|avec un|avec une|with a|du|des)\b/g,' ');
      const term=text.trim();
      if(naturalGenres.includes(term)){filters.push({field:'genre',value:term});text='';}
    }
    return {filters,terms:words(text).slice(0,10),order,invalid,personal:Boolean(order||filters.some(item=>['state','bpm','key','month','plays','added','lyrics','mood'].includes(item.field)))};
  }
  function near(a,b){
    if(a.length<4||b.length<3||Math.abs(a.length-b.length)>1)return false;
    if(a.length===b.length){
      let first=-1,second=-1;
      for(let i=0;i<a.length;i++){
        if(a[i]===b[i])continue;
        if(first<0)first=i;
        else if(second<0)second=i;
        else return false;
      }
      if(second<0)return true;
      return second===first+1&&a[first]===b[second]&&a[second]===b[first];
    }
    if(a.length>b.length)[a,b]=[b,a];
    let i=0;
    while(i<a.length&&a[i]===b[i])i++;
    return a.slice(i)===b.slice(i+1);
  }
  const metadata=new WeakMap();
  const commonLabels=new Map();
  function normalizedLabel(value){
    if(typeof value!=='string')return normalize(value);
    if(commonLabels.has(value))return commonLabels.get(value);
    const text=normalize(value);
    if(commonLabels.size>=4096)commonLabels.delete(commonLabels.keys().next().value);
    commonLabels.set(value,text);
    return text;
  }
  function lyricMatch(tokens,excerpt){
    const phrase=words(excerpt);
    if(!phrase.length||phrase.length>20)return false;
    for(let start=0;start+phrase.length<=tokens.length;start++){
      let differences=0;
      for(let index=0;index<phrase.length;index++){
        const token=tokens[start+index];
        if(phrase[index]===token)continue;
        if(++differences>1||phrase.length<3||!near(phrase[index],token)){differences=2;break;}
      }
      if(differences<=1)return true;
    }
    return false;
  }
  function index(track){
    if(metadata.has(track))return metadata.get(track);
    const title=normalize(track.title), artist=normalizedLabel(track.artist), album=normalizedLabel(track.album),genre=normalizedLabel(track.genre);
    const artistNames=artist?[artist]:[];
    if(Array.isArray(track.artists))for(const item of track.artists){
      const name=normalizedLabel(item?.name||item);
      if(name&&!artistNames.includes(name))artistNames.push(name);
    }
    const combinedArtist=artistNames.join(' '), full=[title,combinedArtist,album,genre].join(' ');
    const record={title,artist:combinedArtist,album,genre,artistNames,full,words:null};
    metadata.set(track,record);return record;
  }
  const present=(...values)=>values.find(value=>value!==null&&value!==''&&Number.isFinite(Number(value))&&Number(value)>0);
  function matchesNumber(filter,value){
    const n=Number(value);
    if(!Number.isFinite(n))return false;
    const {op,bound,min,max}=filter;
    if(op==='range')return n>=min&&n<=max;
    if(op==='>')return n>bound;
    if(op==='<')return n<bound;
    if(op==='>=')return n>=bound;
    if(op==='<=')return n<=bound;
    return n===bound;
  }
  function search(library,query,context={}){
    const {terms,filters,order,invalid}=typeof query==='string'?parse(query):query;
    if(invalid.length)return [];
    const month=filters.find(item=>item.field==='month')?.value;
    const plays=month?(id=>context.periodPlays?.(month,id)||0):(context.plays||(()=>0));
    const favorites=context.favorite||(()=>false),downloaded=context.downloaded||(()=>false);
    const artist=filters.find(filter=>filter.field==='similar')?.value;
    const genres=new Set();
    if(artist){
      for(const track of library){
        const row=index(track);
        if(row.artistNames.includes(artist))for(const genre of row.genre.split(/\s*[,;|]\s*/))if(genre)genres.add(genre);
      }
      if(!genres.size)return [];
    }
    function test(track,row,filter){
      const {field,value}=filter;
      if(field==='lyrics')return lyricMatch(context.lyrics?.(track.id)||[],value);
      if(field==='month')return plays(track.id)>0;
      if(field==='plays')return matchesNumber(filter,plays(track.id));
      if(field==='added'){
        const date=Date.parse(track.addedAt),now=context.now??Date.now();
        return date<=now&&matchesNumber(filter,Math.floor((now-date)/86400000));
      }
      if(field==='similar')return !row.artist.includes(value)&&row.genre.split(/\s*[,;|]\s*/).some(genre=>genres.has(genre));
      if(field==='state'){
        if(value==='favorite')return favorites(track.id);
        if(value==='downloaded')return downloaded(track.id);
        if(value==='unplayed')return plays(track.id)===0;
        if(value==='rare')return plays(track.id)<=2;
        return plays(track.id)>0;
      }
      const analysis=context.analysis?.(track.id);
      if(field==='mood'){
        const tempo=present(track.bpm,analysis?.bpm);
        return Boolean(tempo)&&(value==='calm'?tempo<=95:tempo>=125);
      }
      if(field==='bpm')return matchesNumber(filter,present(track.bpm,analysis?.bpm));
      if(field==='year'||field==='duration')return matchesNumber(filter,present(track[field]));
      if(field==='key')return normalize(track.musicalKey||analysis?.key)===value;
      if(field==='quality'){
        const format=normalize([track.audioInfo?.codec,track.audioInfo?.format,track.mime,track.filename?.split('.').at(-1)].filter(Boolean).join(' '));
        if(value==='lossless')return /\b(flac|alac|aiff|wav|pcm)\b/.test(format);
        if(value==='mp3'&&format.includes('audio/mpeg'))return true;
        return new RegExp('\\b'+value+'\\b').test(format);
      }
      return typeof row[field]==='string'&&row[field].includes(value);
    }
    const result=[];
    const phrase=terms.join(' ');
    for(let i=0;i<library.length;i++){
      const track=library[i],row=index(track);
      if(!filters.every(filter=>test(track,row,filter)))continue;
      const score=terms.reduce((sum,term)=>{
        if(sum<0)return -1;
        if(row.title.includes(term))return sum+8;
        if(row.artist.includes(term))return sum+6;
        if(row.full.includes(term))return sum+3;
        if(term.length<4)return -1;
        row.words||=[...new Set(row.full.match(metadataWords)||[])].slice(0,100);
        return row.words.some(word=>near(term,word))?sum+1:-1;
      },0);
      const count=order?plays(track.id):0;
      if(score>=0&&(!order||count>0))result.push({track,score:score+(phrase&&row.title===phrase?40:0),i,count});
    }
    if(order||terms.length)result.sort((a,b)=>b.count-a.count||b.score-a.score||a.i-b.i);
    return result.map(item=>item.track);
  }
  const api=Object.freeze({parse,search,lyricTokens:words});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.spicifySmartSearch=api;
})(globalThis);
