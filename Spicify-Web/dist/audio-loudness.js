((root)=>{
  const absoluteGate=10**((-70+.691)/10);
  const toLufs=power=>power>0?-.691+10*Math.log10(power):null;
  function gatedLoudness(blocks){
    const active=blocks.filter(power=>power>=absoluteGate);
    if(!active.length)return null;
    const mean=values=>values.reduce((sum,value)=>sum+value,0)/values.length;
    const threshold=mean(active)*.1;
    return toLufs(mean(active.filter(power=>power>=threshold)));
  }
  function kWeighting(sampleRate){
    const ratio=(48000-sampleRate)/(48000+sampleRate);
    const remap=([a,b,c])=>[
      a+b*ratio+c*ratio*ratio,
      2*a*ratio+b*(1+ratio*ratio)+2*c*ratio,
      a*ratio*ratio+b*ratio+c
    ];
    return [
      [[1.53512485958697,-2.69169618940638,1.19839281085285],[1,-1.69065929318241,.73248077421585]],
      [[1,-2,1],[1,-1.99004745483398,.99007225036621]]
    ].map(([b,a])=>[remap(b),remap(a)]);
  }
  root.spicifyLoudness=Object.freeze({absoluteGate,toLufs,gatedLoudness,kWeighting});
})(globalThis);
