const {randomUUID}=require('node:crypto');
const {performance}=require('node:perf_hooks');

module.exports=function operations(release){
 const durations=[],errors=[],outcomes=new Map();
 let requests=0;
 const network={r2ViaRender:{audio:0,covers:0},r2Links:{audio:0,covers:0},notModified:0};
 const version=/^[a-f0-9]{7,64}$/i.test(process.env.RENDER_GIT_COMMIT||'')?process.env.RENDER_GIT_COMMIT:null;
 function failure(category,status,requestId){
  const entry={at:new Date().toISOString(),category,status,requestId:requestId||null,version};
  errors.push(entry);
  if(errors.length>32)errors.shift();
  console.error(JSON.stringify(entry));
 }
 function middleware(req,res,next){
  const id=randomUUID(),started=performance.now();
  res.set('X-Request-Id',id);
  res.once('finish',()=>{
   requests++;
   if(res.statusCode===304)network.notModified++;
   durations.push(performance.now()-started);
   if(durations.length>256)durations.shift();
   if(res.statusCode>=500)failure('http',res.statusCode,id);
  });
  next();
 }
 function observation(name,ok){
  const previous=outcomes.get(name)||{ok:0,failed:0};
  previous[ok?'ok':'failed']++;
  previous.lastOK=ok;
  previous.at=new Date().toISOString();
  outcomes.set(name,previous);
 }
 function snapshot(){
  const ordered=durations.slice().sort((a,b)=>a-b);
  const cpu=process.cpuUsage();
  return {release,version,uptimeSeconds:Math.floor(process.uptime()),memoryBytes:process.memoryUsage().rss,
   cpuMilliseconds:Math.round((cpu.system+cpu.user)/1000),requests,samples:ordered.length,
   latencyMs:ordered.length?Math.round(ordered[Math.floor((ordered.length-1)*.95)]):null,
   network:structuredClone(network),backends:Object.fromEntries(outcomes),errors:errors.slice()};
 }
 return {middleware,observation,snapshot,
  mediaBytes(kind,count){if(Object.hasOwn(network.r2ViaRender,kind))network.r2ViaRender[kind]+=count;},
  mediaTicket(kind){if(Object.hasOwn(network.r2Links,kind))network.r2Links[kind]++;}
 };
};
