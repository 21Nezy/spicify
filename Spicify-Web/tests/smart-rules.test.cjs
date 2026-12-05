const test=require('node:test');
const assert=require('node:assert/strict');
const {filter,parse}=require('../dist/smart-rules');
const sample=[
  {id:'a',genre:'Rap',year:2017},{id:'b',genre:'Jazz',year:2018},
  {id:'c',genre:'Rap',year:2019},{id:'d',genre:'Rock',year:2018}
];
const context=()=>({plays:id=>id==='c'?11:0});
test('Combines AND, OR and NOT and preserves older rules',()=>{
  assert.deepEqual(filter(sample,{include:'year:2015..2020',either:'genre:rap\ngenre:jazz',exclude:'plays:>10'},context).map(x=>x.id),['a','b']);
  assert.deepEqual(filter(sample,undefined,context),sample);
  assert.equal(parse({include:'bpm:?' }),null);
  assert.equal(parse({either:'a\nb\nc\nd\ne\nf\ng'}),null);
});
