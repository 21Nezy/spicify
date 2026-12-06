importScripts('./audio-loudness.js?v=1');

self.onmessage = ({data:{channels,rate,completeChannels=true}}) => {
  const samples=channels[0].length;
  const frameSize=Math.max(1,Math.round(rate/100));
  const rmsLow=[], rmsHigh=[], active=[];
  const lows=channels.map(()=>0);
  let lowEnergy=0, highEnergy=0, frameEnergy=0, total=0, peak=0;
  const smoothing=1-Math.exp(-2*Math.PI*180/rate);
  for(let i=0;i<samples;i++){
    let frameLow=0, frameHigh=0;
    for(let index=0;index<channels.length;index++){
      const sample=channels[index][i];
      peak=Math.max(peak,Math.abs(sample));
      total+=sample*sample;
      frameEnergy+=sample*sample;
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
      const level=Math.sqrt(frameEnergy/(frameSize*channels.length));
      if(level>.001)active.push(level);
      lowEnergy=0;highEnergy=0;frameEnergy=0;
    }
  }
  const rms=Math.sqrt(total/(samples*channels.length));
  const db=value=>value>0?20*Math.log10(value):null;
  active.sort((a,b)=>a-b);
  const dynamicRange=active.length>100?db(active[Math.floor(active.length*.95)]/active[Math.floor(active.length*.1)]):null;
  const lufs=completeChannels?measureLoudness(channels,rate,samples):null;
  self.postMessage({rms:db(rms),peak:db(peak),crest:rms>0?db(peak/rms):null,dynamicRange,lufs,
    seconds:samples/rate,bpm:estimateTempo(rmsLow,rmsHigh,rate/frameSize),...analyzeSpectrum(channels,rate,samples)});
};

function filterSample([b,a],state,input){
  const output=(b[0]*input+state[0])/a[0];
  state[0]=b[1]*input-a[1]*output+state[1];
  state[1]=b[2]*input-a[2]*output;
  return output;
}

function measureLoudness(channels,rate,samples){
  const {kWeighting,gatedLoudness}=self.spicifyLoudness;
  const [shelf,highpass]=kWeighting(rate);
  const states=channels.map(()=>[[0,0],[0,0]]);
  const energies=[0], boundaries=[0];
  let sum=0, hop=1, boundary=Math.round(rate/10);
  for(let i=0;i<samples;i++){
    for(let n=0;n<channels.length;n++){
      const sample=filterSample(highpass,states[n][1],filterSample(shelf,states[n][0],channels[n][i]));
      sum+=sample*sample;
    }
    if(i+1===boundary){
      energies.push(sum);boundaries.push(boundary);
      boundary=Math.round(++hop*rate/10);
    }
  }
  return gatedLoudness(energies.slice(4).map((energy,index)=>(energy-energies[index])/(boundaries[index+4]-boundaries[index])));
}

function transform(real,imaginary) {
  const size=real.length;
  for(let i=1,j=0;i<size;i++){
    let bit=size>>1;
    for(;j&bit;bit>>=1)j^=bit;
    j^=bit;
    if(i<j)[real[i],real[j]]=[real[j],real[i]];
  }
  for(let width=2;width<=size;width*=2){
    const half=width/2;
    for(let k=0;k<half;k++){
      const phase=-2*Math.PI*k/width, x=Math.cos(phase), y=Math.sin(phase);
      for(let i=k;i<size;i+=width){
        const j=i+half, a=real[j]*x-imaginary[j]*y, b=real[j]*y+imaginary[j]*x;
        real[j]=real[i]-a;imaginary[j]=imaginary[i]-b;
        real[i]+=a;imaginary[i]+=b;
      }
    }
  }
}

function analyzeSpectrum(channels,rate,samples) {
  const size=8192, chroma=new Float64Array(12);
  const real=new Float64Array(size), imaginary=new Float64Array(size), power=new Float64Array(size/2);
  const window=real.map((_,i)=>.5-.5*Math.cos(2*Math.PI*i/(size-1)));
  const frames=Math.min(48,Math.floor(samples/size));
  let total=0, weighted=0;
  for(let frame=0;frame<frames;frame++){
    const start=Math.floor(frame*(samples-size)/Math.max(1,frames-1));
    power.fill(0);
    for(const channel of channels){
      for(let i=0;i<size;i++)real[i]=channel[start+i]*window[i];
      imaginary.fill(0);
      transform(real,imaginary);
      for(let i=1;i<power.length;i++)power[i]+=real[i]**2+imaginary[i]**2;
    }
    const peak=Math.max(...power);
    for(let i=1;i<power.length-1;i++){
      total+=power[i];weighted+=power[i]*i*rate/size;
      const hz=i*rate/size;
      if(hz<55||hz>1600||power[i]<peak*.015||power[i]<=power[i-1]||power[i]<=power[i+1])continue;
      const [left,mid,right]=[power[i-1],power[i],power[i+1]].map(value=>Math.log(Math.max(value,1e-12)));
      const bin=i+.5*(left-right)/(left-2*mid+right);
      const midi=69+12*Math.log2(bin*rate/size/440);
      const note=Math.round(midi);
      if(Math.abs(midi-note)<.32)chroma[note%12]+=Math.sqrt(power[i]);
    }
  }
  return {centroid:total>0?weighted/total:null,key:estimateKey(chroma)};
}

function estimateKey(chroma){
  if(chroma.filter(value=>value>Math.max(...chroma)*.12).length<3)return null;
  const names=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  // Compare the measured pitch classes against major and minor tonal profiles.
  const profiles={
    major:[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],
    minor:[6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17]
  };
  const center=values=>{
    const mean=values.reduce((sum,value)=>sum+value,0)/values.length;
    return values.map(value=>value-mean);
  };
  const measured=center(chroma), magnitude=Math.hypot(...measured);
  if(!magnitude)return null;
  const matches=[];
  for(const [mode,profile] of Object.entries(profiles)){
    const template=center(profile), norm=Math.hypot(...template)*magnitude;
    for(let root=0;root<12;root++){
      const score=template.reduce((sum,value,index)=>sum+value*measured[(index+root)%12],0)/norm;
      matches.push({key:names[root]+' '+mode,score});
    }
  }
  matches.sort((a,b)=>b.score-a.score);
  return matches[0].score>=.55&&matches[0].score-matches[1].score>=.065?matches[0].key:null;
}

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
