const assert=require('node:assert/strict');
const test=require('node:test');
const {parse,search}=require('../dist/smart-search');
const tracks=[
  {id:'a',title:'Étoile nocturne',artist:'Cœur Bleu',album:'Nuit',genre:'Jazz',year:2017,bpm:125,duration:190,filename:'a.flac'},
  {id:'b',title:'Étoile',artist:'Autre artiste',album:'Aube',genre:'Jazz',year:2021,duration:150,filename:'b.mp3'},
  {id:'c',title:'Jour simple',artist:'Cœur Bleu',album:'Matin',genre:'Rock',year:2015,bpm:98,duration:120},
  {id:'d',title:'Bruit',artist:'Inconnu',filename:'d.ogg'},
  {id:'e',title:'Réveil',artist:'Trio',album:'Aube',genre:'Jazz',year:2016,bpm:130,duration:45,filename:'e.wav'}
];
const ids=items=>items.map(item=>item.id);

test('Prioritizes exact titles and handles accents, partial words and ordinary typos',()=>{
  assert.deepEqual(ids(search(tracks,'etoile')),['b','a']);
  assert.deepEqual(ids(search(tracks,'etoile notcurne')),['a']);
  assert.deepEqual(ids(search(tracks,'coeur ble')),['a','c']);
  assert.deepEqual(ids(search(tracks,'xyz')),[]);
});
test('Combines confirmed metadata and excludes unknown values',()=>{
  assert.deepEqual(ids(search(tracks,'genre:jazz year:2015..2020 bpm:>120 duration:<3:30 quality:lossless')),['a','e']);
  assert.deepEqual(ids(search(tracks,'artiste:"Cœur Bleu" album:Nuit')),['a']);
  assert.deepEqual(ids(search(tracks,'bpm:>=120')),['a','e']);
  assert.deepEqual(ids(search(tracks,'bpm:<2')),[]);
  assert.deepEqual(ids(search(tracks,'bpm:nope')),[]);
  assert.deepEqual(parse('year:2020..2015').invalid,['year']);
  assert.deepEqual(ids(search(tracks,'tonalite:"c minor"',{analysis:id=>id==='a'?{key:'C minor'}:null})),['a']);
});
test('Understands date, tempo and listening phrases without guessing missing data',()=>{
  assert.deepEqual(ids(search(tracks,'du jazz des années 2010')),['a','e']);
  assert.deepEqual(ids(search(tracks,'des morceaux sortis entre 2015 et 2020')),['a','c','e']);
  assert.deepEqual(ids(search(tracks,'des morceaux avec un BPM supérieur à 120')),['a','e']);
  assert.deepEqual(ids(search(tracks,'des morceaux similaires à Cœur Bleu')),['b','e']);
  assert.deepEqual(ids(search(tracks,'des morceaux similaires à Artiste absent')),[]);
  assert.deepEqual(ids(search(tracks,'des musiques calmes pour le soir',{analysis:id=>id==='b'?{bpm:83}:null})),['b']);
  assert.deepEqual(ids(search(tracks,'ambiance:energie genre:jazz')),['a','e']);
  const context={plays:id=>({a:5,c:2}[id]||0),favorite:id=>id==='c',downloaded:id=>id==='d'};
  assert.deepEqual(ids(search(tracks,"des titres que je n’ai jamais écoutés",context)),['b','d','e']);
  assert.deepEqual(ids(search(tracks,'is:favorite rarement écoutés',context)),['c']);
  assert.deepEqual(ids(search(tracks,'is:downloaded',context)),['d']);
  const parsed=parse('mes titres les plus écoutés en novembre',new Date(2026,11,4));
  assert.deepEqual(parsed.filters,[{field:'month',value:'2026-11'}]);
  assert.deepEqual(ids(search(tracks,parsed,{periodPlays:(month,id)=>month==='2026-11'?({c:9,a:2}[id]||0):0})),['c','a']);
});
test('Finds the expected track in 10,000 indexed records',()=>{
  const large=Array.from({length:10000},(_,i)=>
    ({id:String(i),title:i===8302?'Une étoile nocturne':'Song '+i,artist:'Artist '+i%50,genre:'Jazz',year:2016,bpm:128}));
  const started=performance.now();
  assert.deepEqual(ids(search(large,'etoile notcurne bpm:>120')),['8302']);
  const cold=Math.round(performance.now()-started);
  const warm=performance.now();
  assert.deepEqual(ids(search(large,'artist:"artist 2" etoile')),['8302']);
  console.log({tracks:large.length,coldMs:cold,warmMs:Math.round(performance.now()-warm)});
});
