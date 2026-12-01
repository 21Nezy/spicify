class SpicifyMeter extends AudioWorkletProcessor {
  constructor() {
    super();
    this.blockSize=Math.round(sampleRate/10);
    this.remaining=this.blockSize;
    this.clear();
    this.port.onmessage=event=>{if(event.data==='reset'){this.remaining=this.blockSize;this.clear();}};
  }
  clear(){
    this.left=0;this.right=0;this.cross=0;this.kEnergy=0;this.peak=0;this.clips=0;
  }
  process(inputs){
    const raw=inputs[0], weighted=inputs[1];
    if(!raw?.[0]||!weighted?.[0])return true;
    const left=raw[0],right=raw[1], kLeft=weighted[0], kRight=weighted[1];
    for(let i=0;i<left.length;i++){
      const l=left[i],r=right?.[i]??l,peak=Math.max(Math.abs(l),Math.abs(r));
      this.left+=l*l; this.right+=r*r; this.cross+=l*r;
      const kl=kLeft[i],kr=kRight?.[i]??0;
      this.kEnergy+=kl*kl+kr*kr;
      this.peak=Math.max(this.peak,peak);
      if(peak>=1)this.clips++;
      if(--this.remaining===0){
        this.port.postMessage({left:this.left/this.blockSize,right:this.right/this.blockSize,cross:this.cross/this.blockSize,
          energy:this.kEnergy/this.blockSize,peak:this.peak,clips:this.clips,channels:raw.length});
        this.remaining=this.blockSize;this.clear();
      }
    }
    return true;
  }
}
registerProcessor('spicify-meter',SpicifyMeter);
