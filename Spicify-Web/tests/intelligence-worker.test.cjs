const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {test}=require('node:test');

const source=fs.readFileSync(path.resolve(__dirname,'../dist/intelligence-worker.js'),'utf8');
const loudness=fs.readFileSync(path.resolve(__dirname,'../dist/audio-loudness.js'),'utf8');
const rate=11025;
function analyze(channel,otherChannel){
  let result;
  const context=vm.createContext({postMessage:value=>{result=value;}});
  context.self=context;
  context.importScripts=()=>vm.runInContext(loudness,context);
  vm.runInContext(source,context);
  context.onmessage({data:{channels:otherChannel?[channel,otherChannel]:[channel],rate}});
  return result;
}
function tone(seconds,note){
  const frequency=440*2**((note-69)/12);
  return Float32Array.from({length:rate*seconds},(_,i)=>.3*Math.sin(2*Math.PI*frequency*i/rate));
}
test('silence and an isolated note have no inferred key',()=>{
  const silence=analyze(new Float32Array(rate*2));
  assert.equal(silence.key,null);
  assert.equal(silence.centroid,null);
  assert.equal(silence.rms,null);
  assert.equal(silence.lufs,null);
  const note=tone(2,69);
  const stereo=analyze(note,note.map(value=>-value));
  assert.equal(stereo.key,null);
  assert.ok(Math.abs(stereo.centroid-440)<1);
});
test('gated loudness agrees with a 997 Hz reference and adds stereo power',()=>{
  const mono=Float32Array.from({length:rate*3},(_,i)=>
    i<rate*2?.1*Math.sin(2*Math.PI*997*i/rate):0);
  const quiet=analyze(mono);
  const stereo=analyze(mono,mono);
  assert.ok(Math.abs(quiet.lufs+23.01)<.7,quiet.lufs);
  assert.ok(Math.abs(stereo.lufs-quiet.lufs-3.01)<.03,stereo.lufs);
});
test('the third of a synthetic triad changes the inferred mode',()=>{
  function triad(third){
    const root=tone(4,60), middle=tone(4,third), fifth=tone(4,67);
    return root.map((value,i)=>value+.62*middle[i]+.73*fifth[i]);
  }
  assert.equal(analyze(triad(64)).key,'C major');
  assert.equal(analyze(triad(63)).key,'C minor');
});
test('measures variation of actual levels and preserves crest measurements',()=>{
  const signal=tone(4,69).map((value,i)=>i<rate*2?value:value*.1);
  const result=analyze(signal);
  assert.ok(Math.abs(result.dynamicRange-20)<1);
  assert.ok(result.peak>result.rms);
  assert.equal(result.seconds,4);
});
