const test=require('node:test');
const assert=require('node:assert/strict');
const {plan,facets}=require('../dist/music-radio');
const seed={id:'seed',artist:'Étoile',album:'Nuit',genre:'Jazz',bpm:110};
const records=[
  seed,{...seed,id:'offline-seed',local:true},
  {id:'same',artist:'Etoile',album:'Nuit',genre:'jazz',bpm:111,year:2013},
  {id:'genre',artist:'Les Vagues',genre:'Jazz; Soul',year:1999},
  {id:'temp',artist:'Tempo',bpm:120,year:2014},
  {id:'offline-temp',artist:'Tempo',bpm:120,local:true,year:2014},
  {id:'missing',artist:'Inconnu',year:0}
];
test('Radio explains matches and excludes seeds, duplicate downloads, and unrelated tracks',()=>{
  const result=plan(records,[seed]);
  assert.deepEqual(result.map(entry=>entry.track.id),['same','genre','temp']);
  assert.deepEqual(result[0].details,['album','artist','genre','tempo']);
  assert.deepEqual(result[2].details,['tempo']);
  assert.deepEqual(plan(records,[{id:'unknown'}]),[]);
  assert.deepEqual(plan(records,[seed],{offline:true}).map(entry=>entry.track.id),['offline-temp']);
});
test('A genre station and exploration use available genre/year tags',()=>{
  assert.deepEqual(plan(records,[],{genre:'Jazz'}).map(item=>item.track.id),['genre','same','seed']);
  const groups=facets(records.slice(2));
  assert.equal(groups.byGenre.get('soul').length,1);
  assert.equal(groups.byDecade.get(2010).length,3);
  assert.equal(groups.byDecade.has(0),false);
});
