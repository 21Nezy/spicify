self.onmessage = ({data:{channels,rate}}) => {
  const samples=channels[0].length;
  const frameSize=Math.max(1,Math.round(rate/100));
  const rmsLow=[], rmsHigh=[];
  const lows=channels.map(()=>0);
  let lowEnergy=0, highEnergy=0, total=0, peak=0;
  const smoothing=1-Math.exp(-2*Math.PI*180/rate);
  for(let i=0;i<samples;i++){
    let frameLow=0, frameHigh=0;
    for(let index=0;index<channels.length;index++){
      const sample=channels[index][i];
      peak=Math.max(peak,Math.abs(sample));
      total+=sample*sample;
      const low=lows[index]+=smoothing*(sample-lows[index]);
      const residual=sample-low;
      frameLow+=low*low;
      frameHigh+=residual*residual;
    }
    lowEnergy+=frameLow;
    highEnergy+=frameHigh;
    if((i+1)%frameSize===0){
      rmsLow.push(Math.sqrt(lowEnergy/(frameSize*channels.length)));
      rmsHigh.push(Math.sqrt(highEnergy/(frameSize*channels.length)));
      lowEnergy=0;highEnergy=0;
    }
  }
  const rms=Math.sqrt(total/(samples*channels.length));
  const db=value=>value>0?20*Math.log10(value):null;
  self.postMessage({rms:db(rms),peak:db(peak),crest:rms>0?db(peak/rms):null,
    seconds:samples/rate,bpm:estimateTempo(rmsLow,rmsHigh,rate/frameSize)});
};

function estimateTempo(low, high, framesPerSecond) {
  if(low.length<framesPerSecond*8)return null;
  function flux(values) {
    const onset=values.map((value,i)=>i?Math.max(0,value-values[i-1]):0);
    const max=Math.max(...onset);
    return max>.001?onset.map(x=>Math.max(0,x/max-.08)):onset.map(()=>0);
  }
  const bass=flux(low), treble=flux(high);
  const signal=bass.map((value,i)=>value*.65+treble[i]*.35);
  const mean=signal.reduce((sum,value)=>sum+value,0)/signal.length;
  if(signal.filter((x,i)=>x>.1&&x>=signal[i-1]&&x>signal[i+1]).length<6)return null;
  const center=signal.map(value=>value-mean);
  function correlation(lag) {
    let product=0,a=0,b=0;
    for(let i=lag;i<center.length;i++){
      const first=center[i], second=center[i-lag];
      product+=first*second;a+=first*first;b+=second*second;
    }
    return a*b>0?product/Math.sqrt(a*b):0;
  }
  const min=Math.round(framesPerSecond*60/200), max=Math.round(framesPerSecond*60/65);
  const scores=new Map();
  for(let lag=min-1;lag<=max+1;lag++)scores.set(lag,correlation(lag));
  let best;
  for(let lag=min;lag<=max;lag++){
    const confidence=scores.get(lag);
    if(confidence<.26||confidence<scores.get(lag-1)||confidence<scores.get(lag+1))continue;
    const tempo=60*framesPerSecond/lag;
    const score=confidence+.15*correlation(2*lag)-.15*Math.abs(Math.log(tempo/120));
    if(!best||score>best.score)best={tempo,score};
  }
  return best?Math.round(best.tempo):null;
}
