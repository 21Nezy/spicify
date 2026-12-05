const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {performance}=require('node:perf_hooks');

const root=path.resolve(__dirname,'..');
const target=process.env.SPICIFY_BENCH_ROOT?path.resolve(process.env.SPICIFY_BENCH_ROOT):root;
const {search}=require(path.join(target,'dist/smart-search'));
const round=ms=>Math.round(ms*10)/10;
const median=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)];
function synthetic(count){
  return Array.from({length:count},(_,index)=>({
    id:'track-'+index,title:index===count-1?'Signal nocturne':'Morceau '+index,
    artist:'Artiste '+index%600,album:'Album '+index%800,genre:index%3===0?'Jazz':'Rock',
    duration:160+index%100,bpm:140,year:2015+index%10
  }));
}
function searchMeasurements(){
  return [500,1000,5000,10000,50000].map(count=>{
    const records=synthetic(count), expected=records.at(-1).id;
    let start=performance.now();
    assert.equal(search(records,'signal noctunre bpm:>120')[0]?.id,expected);
    const cold=performance.now()-start,times=[];
    for(let i=0;i<8;i++){
      start=performance.now();
      assert.equal(search(records,'signal noctunre bpm:>120')[0]?.id,expected);
      times.push(performance.now()-start);
    }
    return {tracks:count,coldMs:round(cold),warmMedianMs:round(median(times))};
  });
}
async function catalogueMeasurements(count=5000){
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'spicify-catalogue-bench-'));
  fs.writeFileSync(path.join(scratch,'catalog.json'),JSON.stringify(Object.fromEntries(synthetic(count).map(track=>
    [track.id,{...track,managed:true,published:true,filename:track.id+'.wav',size:3200000,audio:track.id+'.wav',cover:null}]))));
  const started=performance.now();
  const proc=spawn(process.execPath,['--require',path.join(root,'tests/cloud.fixture.cjs'),'src/server.js'],{
    cwd:path.join(target,'server'),env:{...process.env,PORT:'0',SPICIFY_PUBLIC:'1',SPICIFY_DESKTOP:'0',SPICIFY_PUBLIC_HOST:'127.0.0.1',
      SPICIFY_PUBLIC_DATA:path.join(scratch,'data'),SPICIFY_PUBLIC_MUSIC:path.join(scratch,'music'),AUTO_SCAN:'false',
      SPICIFY_COUNT_CATALOG:'1',MOCK_CLOUD:scratch,SPICIFY_PUBLIC_ORIGIN:'https://demo.example',
      SPICIFY_ADMIN_PASSWORD:'fixture-password-not-production',SPICIFY_ADMIN_SECRET:'fixture-secret-at-least-thirty-two-characters',
      SPICIFY_R2_BUCKET:'fixture',SPICIFY_R2_ACCOUNT_ID:'a'.repeat(32),SPICIFY_R2_ACCESS_KEY_ID:'fixture',
      SPICIFY_R2_SECRET_ACCESS_KEY:'fixture',SPICIFY_DATABASE_URL:'postgres://fixture'},
    stdio:['ignore','pipe','pipe','ipc'],windowsHide:true
  });
  let reads=0;
  proc.on('message',entry=>{if(entry?.type==='catalog-read')reads++;});
  try{
    let log='';
    const url=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error(log||'Timed out waiting for fixture server')),12000);
      proc.once('error',error=>{clearTimeout(timer);reject(error);});
      proc.once('exit',()=>{clearTimeout(timer);reject(Error(log));});
      proc.stderr.on('data',bytes=>{log+=bytes;});
      proc.stdout.on('data',bytes=>{
        log+=bytes;
        const address=log.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
        if(address&&log.includes('Bibliothèque analysée')){clearTimeout(timer);resolve(address);}
      });
    });
    const startup=performance.now()-started;
    const request=(headers={})=>fetch(url+'/api/tracks',{headers});
    const coldStarted=performance.now(), first=await request();
    assert.equal(first.status,200);
    const body=await first.text(), cold=performance.now()-coldStarted;
    assert.equal(JSON.parse(body).length,count);
    const validator=first.headers.get('etag');
    let conditional=[],burstStart=performance.now();
    await Promise.all(Array.from({length:8},async()=>{
      const start=performance.now(),response=await request({'If-None-Match':validator,'Cache-Control':'max-age=0'});
      assert.equal(response.status,304);
      conditional.push(performance.now()-start);
    }));
    return {tracks:count,serverStartupMs:round(startup),coldCatalogueMs:round(cold),catalogueBytes:Buffer.byteLength(body),
      conditionalMedianMs:round(median(conditional)),burstMs:round(performance.now()-burstStart),catalogueReads:reads};
  }finally{proc.kill();}
}
(async()=>console.log(JSON.stringify({search:searchMeasurements(),catalogue:await catalogueMeasurements()},null,2)))()
  .catch(error=>{console.error(error);process.exitCode=1;});
