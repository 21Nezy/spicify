function audioDirectMode(){
  return read('audio-direct-mode',false) || (typeof iosDirectAudio==='function' && iosDirectAudio());
}

// The media element remains the source of truth for time, buffering and playback.
const audioRecovery=(()=>{
  const journal=[];
  const totals={interruptions:0,errors:0,recoveries:0};
  let state='idle', intent=false, started=0, loadMs=null, attempts=0, position=0, progressAt=0, suspendedAt, watching, sourceReady=false;
  const now=()=>performance.now();
  function log(event,values={}){
    journal.push({at:new Date().toISOString(),event,...values});
    if(journal.length>120)journal.shift();
  }
  function resetProgress(){position=audio.currentTime||0;progressAt=now();}
  function select(recovery=false,paused=false){
    intent=!paused;sourceReady=false;started=now();loadMs=null;state='loading';
    suspendedAt=null;
    if(!recovery)attempts=0;
    resetProgress();log(recovery?'source-reload':'source-selected');
  }
  function demand(value){intent=value;resetProgress();if(!value)state='paused';}
  function failed(error,code){
    intent=false;state='error';totals.errors++;
    log('media-error',{kind:['NotAllowedError','NotSupportedError','TimeoutError','AbortError','Error'].includes(error?.name)?error.name:'MediaError',
      code:Number.isInteger(code)?code:null});
  }
  function event(deck,name){
    if(deck!==audio)return;
    if(['playing','seeked','seeking'].includes(name))resetProgress();
    if(name==='loadedmetadata')sourceReady=true;
    if(name==='playing'&&loadMs===null&&started)loadMs=Math.round(now()-started);
    if(name==='ratechange'&&Math.abs(deck.playbackRate-1)>.001){
      log('unexpected-rate',{rate:deck.playbackRate,defaultRate:deck.defaultPlaybackRate});
      if(intent&&!document.hidden)recover('unexpected-rate');
    }
    if(name==='waiting'&&intent&&sourceReady){if(state!=='buffering')totals.interruptions++;state='buffering';}
    refresh();
  }
  function refresh(){
    if(!current){state='idle';return;}
    if(failedLoad){state='error';return;}
    if(audio.ended){state='ended';return;}
    if(audio.seeking){state='seeking';return;}
    if(!intent||audio.paused){state=intent&&pendingResume===playbackRequest?'loading':'paused';return;}
    state=playbackIsActive()?'playing':sourceReady?'buffering':'loading';
  }
  function recover(reason){
    if(!intent||document.hidden||audio.ended||audio.seeking||attempts>=1||transition)return false;
    const track=tracks().find(item=>item.id===current);
    if(!track)return false;
    attempts++;totals.recoveries++;
    const offset=Math.max(0,audio.currentTime||0);
    log('recovery',{reason,position:Math.round(offset*100)/100});
    // Reload on the same deck. A suspended graph is asked to resume before play.
    playTrack(track,offset,{recovery:true,original:reason==='decode'});
    return true;
  }
  function monitor(){
    if(!intent||!current||document.hidden||audio.ended||audio.seeking||failedLoad){resetProgress();return;}
    const graph=soundEngine?.context;
    if(graph?.state==='interrupted'||(typeof spicifyIOS!=='undefined'&&spicifyIOS&&navigator.audioSession?.state==='interrupted')){resetProgress();return;}
    if(graph?.state==='suspended'){
      suspendedAt??=now();
      if(now()-suspendedAt<6000)return;
    }else{
      suspendedAt=null;
      if(Math.abs(audio.currentTime-position)>.025){resetProgress();return;}
      if(now()-progressAt<12000)return;
    }
    if(audio.paused&&state==='paused')return;
    if(recover(graph&&graph.state!=='running'?'context-suspended':'no-progress'))return;
    if(!transition&&pendingResume!==playbackRequest&&activeLoad)playbackFailure(tracks().find(item=>item.id===current),audio,activeLoad.signal,
      {recovery:true},new DOMException('Lecture bloquée','TimeoutError'));
  }
  function observe(){
    for(const deck of [audio,spareAudio])for(const name of ['loadedmetadata','playing','waiting','pause','seeking','seeked','ended','ratechange'])
      deck.addEventListener(name,()=>event(deck,name));
    const reset=()=>{suspendedAt=null;resetProgress();refresh();};
    document.addEventListener('visibilitychange',()=>{
      reset();
      if(document.hidden){clearInterval(watching);watching=null;}
      else if(!watching)watching=setInterval(monitor,2000);
    });
    window.addEventListener('pageshow',reset);
    window.addEventListener('spicify:audio-state',()=>{log('context',{state:soundEngine?.context?.state||'direct'});refresh();});
    if(!document.hidden)watching=setInterval(monitor,2000);
  }
  function snapshot(){
    refresh();
    const ranges=Array.from({length:audio.buffered.length},(_,i)=>[audio.buffered.start(i),audio.buffered.end(i)]);
    const context=soundEngine?.context;
    const loading=typeof preparedNext!=='undefined'?preparedNext?.deck:null;
    let preloadedSeconds=0;
    if(loading)for(let i=0;i<loading.buffered.length;i++)preloadedSeconds+=loading.buffered.end(i)-loading.buffered.start(i);
    const effects=context?.state==='running'?
      [['Égaliseur',settings.eqEnabled],['Normalisation',settings.volumeLeveling],['Paramétrique',settings.parametricEnabled],['Mono',settings.mono],['Balance',settings.balance],['Protection de crête',settings.protectPeaks]].filter(([,on])=>on).map(([name])=>name):[];
    if(transition?.started)effects.push('Crossfade');
    return {state,loadMs,position:audio.currentTime,rate:audio.playbackRate,defaultRate:audio.defaultPlaybackRate,
      preservesPitch:audio.preservesPitch??audio.webkitPreservesPitch??null,context:context?.state||'direct',contextHz:context?.sampleRate||null,
      bufferedSeconds:ranges.reduce((sum,[from,to])=>sum+to-from,0),bufferAhead:Math.max(0,(ranges.find(([a,b])=>audio.currentTime>=a&&audio.currentTime<=b)?.[1]??audio.currentTime)-audio.currentTime),
      active:[audio,spareAudio].filter(deck=>!deck.paused&&!deck.ended).length,attempts,effects,preloadedSeconds,totals:{...totals},online:navigator.onLine,connection:navigator.connection?.effectiveType||null};
  }
  return {select,demand,failed,event,observe,recover,snapshot,wantsPlayback:()=>intent,export:()=>journal.slice()};
})();
