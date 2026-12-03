(() => {
  const local=(fr,en)=>uiLanguage==='en'?en:fr;
  const dialog=$('audio-lab');
  const root=$('lab-content');
  const open=$('open-audio-lab');
  const status=element('p','settings-note','');
  status.setAttribute('role','status');
  const meterNames={
    momentary:'LUFS M · 400 ms', short:'LUFS S · 3 s', integrated:'LUFS I · '+local('≤ 1 h','≤ 1 h'),
    peak:local('Crête échantillon','Sample peak'), clipping:'Clipping', crest:local('Facteur de crête','Crest factor'),
    left:local('Gauche · RMS','Left · RMS'), right:local('Droite · RMS','Right · RMS'), correlation:local('Corrélation stéréo','Stereo correlation'),
  };
  const metrics=element('dl','lab-metrics','');
  const outputs=new Map();
  for(const [key,name] of Object.entries(meterNames)){
    const card=element('div','','');
    const output=element('dd','','—');
    card.append(element('dt','',name),output);metrics.append(card);outputs.set(key,output);
  }
  const set=(name,value)=>{const output=outputs.get(name);if(output.textContent!==value)output.textContent=value;};
  const dB=(value,scale=20)=>value>0?scale*Math.log10(value):null;
  const lufs=power=>power>0?-0.691+10*Math.log10(power):null;
  const format=(value,suffix)=>Number.isFinite(value)?value.toFixed(1)+' '+suffix:'—';
  const recent=[];
  // About one hour at 100 ms hops, with a bounded measurement history.
  const observedPower=[];
  const absoluteGate=10**((-70+.691)/10);
  let clipCount=0, frame=0, lastDraw=0, lastIntegrated=0, meter, meterGraph, buildingMeter, wanted=false;
  let usingFallback=false;
  const reset=element('button','','');
  reset.type='button';reset.textContent=local('Réinitialiser la mesure','Reset measurement');
  function resetMeasurements(){
    recent.length=0;observedPower.length=0;clipCount=0;lastIntegrated=0;
    for(const key of outputs.keys())set(key,'—');
    meter?.port.postMessage('reset');
  }
  reset.onclick=resetMeasurements;
  window.addEventListener('spicify:before-track-change',()=>{if(wanted)resetMeasurements();});
  const capture=(sample)=>{
    if(!wanted||document.hidden||audio.paused||!sample.channels)return;
    clipCount+=sample.clips;
    recent.push(sample);
    if(recent.length>30)recent.shift();
    const mean=(values,key)=>values.reduce((sum,value)=>sum+value[key],0)/values.length;
    const window=recent.slice(-4);
    const left=mean(window,'left'),right=mean(window,'right');
    const peak=Math.max(...window.map(value=>value.peak));
    const rms=Math.sqrt((left+right)/2);
    set('peak',format(dB(peak),'dBFS'));
    set('clipping',String(clipCount));
    set('left',format(dB(left,10),'dBFS'));set('right',sample.channels>1?format(dB(right,10),'dBFS'):'—');
    set('crest',format(peak&&rms?20*Math.log10(peak/rms):null,'dB'));
    set('correlation',sample.channels>1&&left&&right?Math.max(-1,Math.min(1,mean(window,'cross')/Math.sqrt(left*right))).toFixed(2):'—');
    if(recent.length>=4){
      const power=mean(window,'energy');
      set('momentary',format(lufs(power),'LUFS'));
      if(power>=absoluteGate)observedPower.push(power);
      if(observedPower.length>=36000)observedPower.splice(0,600);
      const now=performance.now();
      if(now-lastIntegrated>=700&&observedPower.length){
        lastIntegrated=now;
        const threshold=observedPower.reduce((a,b)=>a+b,0)/observedPower.length*.1;
        let sum=0,count=0;
        for(const power of observedPower){if(power>=threshold){sum+=power;count++;}}
        set('integrated',format(lufs(count?sum/count:0),'LUFS'));
      }
    }
    if(recent.length>=30)set('short',format(lufs(mean(recent,'energy')),'LUFS'));
  };
  // ITU-R BS.1770 K-weighting coefficients at 48 kHz, transformed for the output sample rate.
  function kWeight(context,input){
    const ratio=(48000-context.sampleRate)/(48000+context.sampleRate);
    function remap([a,b,c]){
      const r=ratio;
      return [a+b*r+c*r*r,2*a*r+b*(1+r*r)+2*c*r,a*r*r+b*r+c];
    }
    const shelf=context.createIIRFilter(
      remap([1.53512485958697,-2.69169618940638,1.19839281085285]),
      remap([1,-1.69065929318241,.73248077421585])
    );
    const highpass=context.createIIRFilter(remap([1,-2,1]),remap([1,-1.99004745483398,.99007225036621]));
    shelf.connect(highpass);
    return {shelf,highpass,input};
  }
  async function connectMeter(){
    const context=soundEngine.context, input=soundEngine.analyser;
    if(!wanted||document.hidden||!context||!input||meterGraph||buildingMeter||usingFallback)return;
    if(!context.audioWorklet||!context.createIIRFilter||!window.AudioWorkletNode){
      usingFallback=true;return;
    }
    buildingMeter=true;
    try{
      if(!meter){
        await context.audioWorklet.addModule('./audio-meter-worklet.js?v=1');
        meter=new AudioWorkletNode(context,'spicify-meter',{numberOfInputs:2,numberOfOutputs:1,outputChannelCount:[1]});
        meter.port.onmessage=event=>capture(event.data);
      }
      if(!wanted||document.hidden)return;
      const graph=kWeight(context,input);
      const silent=context.createGain();silent.gain.value=0;
      graph.silent=silent;
      input.connect(meter,0,0);
      input.connect(graph.shelf);
      graph.highpass.connect(meter,0,1);
      meter.connect(silent).connect(context.destination);
      meterGraph=graph;
    }catch{usingFallback=true;}
    finally{buildingMeter=false;}
  }
  function disconnectMeter(){
    if(!meterGraph)return;
    const {input,shelf,highpass,silent}=meterGraph;
    input.disconnect(meter);
    input.disconnect(shelf);
    highpass.disconnect();shelf.disconnect();
    meter.disconnect(silent);silent.disconnect();
    meterGraph=null;
  }

  function box(title){
    const panel=element('section','lab-card','');
    panel.append(element('h3','',title));
    return panel;
  }
  const signal=box(local('Signal de sortie','Output signal'));
  const signalCanvas=element('canvas','lab-canvas','');
  signalCanvas.width=920;signalCanvas.height=180;
  signalCanvas.setAttribute('aria-label',local('Spectre ou forme d’onde du signal','Output spectrum or waveform'));
  const view=element('select','','');
  view.setAttribute('aria-label',local('Visualisation du signal','Signal visualization'));
  view.add(new Option(local('Spectre','Spectrum'),'spectrum'));
  view.add(new Option(local('Forme d’onde','Waveform'),'wave'));
  view.add(new Option(local('Spectre circulaire','Circular spectrum'),'circle'));
  view.add(new Option(local('Onde minimale','Minimal waveform'),'minimal'));
  const visual = read('studio-visualizer', {});
  if ([...view.options].some(option=>option.value===visual?.mode)) view.value=visual.mode;
  const tint = element('input','','');
  tint.type='color';
  tint.value=/^#[0-9a-f]{6}$/i.test(visual?.tint||'')?visual.tint:'#a78bfa';
  const customTint=element('input','','');
  customTint.type='checkbox';customTint.checked=visual?.customTint===true;
  const sensitivity=element('input','','');
  sensitivity.type='range';sensitivity.min=50;sensitivity.max=150;sensitivity.step=5;
  sensitivity.value=Number.isFinite(visual?.sensitivity)?visual.sensitivity:100;
  const speed=element('select','','');
  speed.add(new Option(local('Économie · 15 i/s','Power saving · 15 FPS'),'15'));
  speed.add(new Option('30 FPS','30'));
  speed.value=visual?.fps===30?'30':'15';
  function visualField(caption, control) {
    const field=element('label','studio-field',caption);
    field.append(control);
    return field;
  }
  const visualControls=element('div','studio-fields','');
  visualControls.append(visualField(local('Couleur personnalisée','Custom color'),customTint),
    visualField(local('Couleur','Color'),tint),
    visualField(local('Sensibilité','Sensitivity'),sensitivity),
    visualField(local('Fluidité','Frame rate'),speed));
  function saveVisual(){
    tint.disabled=!customTint.checked;
    save('studio-visualizer',{mode:view.value,tint:tint.value,customTint:customTint.checked,
      sensitivity:Number(sensitivity.value),fps:Number(speed.value)});
  }
  tint.disabled=!customTint.checked;
  for(const control of [view,tint,customTint,sensitivity,speed])control.addEventListener('change',saveVisual);
  signal.append(view,visualControls,signalCanvas,metrics,reset,element('p','settings-note',local(
    'Mesure après traitement et réglage du volume. Les crêtes sont mesurées aux échantillons. Le compteur de clipping indique les échantillons atteignant 0 dBFS.',
    'Measured after processing and volume. Peaks are sample peaks. The clipping counter shows samples that reach 0 dBFS.')));
  const brush=signalCanvas.getContext('2d');
  let signalData;
  function paintSignal(){
    const analyser=soundEngine.analyser;
    if(!brush||!analyser)return;
    const {width:w,height:h}=signalCanvas;
    const wave=view.value==='wave'||view.value==='minimal';
    const circular=view.value==='circle';
    const strength=Number(sensitivity.value)/100;
    const count=wave?analyser.fftSize:analyser.frequencyBinCount;
    if(signalData?.length!==count)signalData=new Uint8Array(count);
    brush.clearRect(0,0,w,h);
    const accent=customTint.checked?tint.value:getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()||'#a78bfa';
    brush.fillStyle=brush.strokeStyle=accent;
    if(wave){
      analyser.getByteTimeDomainData(signalData);
      brush.lineWidth=2;brush.beginPath();
      const amplitude=view.value==='minimal'?0.45:1;
      signalData.forEach((value,i)=>brush[i?'lineTo':'moveTo'](i*w/(count-1),h/2+(value-128)*h/280*strength*amplitude));
      brush.stroke();
    }else{
      analyser.getByteFrequencyData(signalData);
      for(let i=0;i<80;i++){
        const start=Math.floor((count*.9)**(i/80))-1,end=Math.ceil((count*.9)**((i+1)/80));
        let level=0;
        for(let j=start;j<end;j++)level=Math.max(level,signalData[j]||0);
        const ratio=Math.min(1,level*strength/255);
        if(circular){
          const angle=i*2*Math.PI/80-Math.PI/2;
          const x=Math.cos(angle),y=Math.sin(angle),radius=h*.23,reach=radius+ratio*h*.24;
          brush.lineWidth=2;
          brush.beginPath();brush.moveTo(w/2+x*radius,h/2+y*radius);
          brush.lineTo(w/2+x*reach,h/2+y*reach);brush.stroke();
        }else{
          const bar=ratio*h;brush.fillRect(i*w/80,h-bar,w/80-2,bar);
        }
      }
    }
  }

  const eq=box(local('Égaliseur paramétrique','Parametric equalizer'));
  const fieldset=element('div','lab-bands','');
  const parametric=element('input','','');
  parametric.type='checkbox';parametric.checked=Boolean(settings.parametricEnabled);
  const stateField=element('label','lab-switch','');
  stateField.append(parametric,element('span','',local('Activer le paramétrique','Enable parametric EQ')));
  const curve=element('canvas','lab-canvas','');
  curve.width=920;curve.height=130;
  curve.setAttribute('aria-label',local('Réponse fréquentielle du paramétrique','Parametric EQ frequency response'));
  const curveBrush=curve.getContext('2d');
  const points=Float32Array.from({length:180},(_,i)=>20*1000**(i/179));
  let drawCurve=true;
  const savedNotice=()=>notice(local('Réglage audio enregistré','Audio setting saved'));
  const typeNames={
    peaking:local('Cloche','Bell'),lowshelf:local('Plateau grave','Low shelf'),highshelf:local('Plateau aigu','High shelf'),
    lowpass:local('Passe-bas','Low-pass'),highpass:local('Passe-haut','High-pass'),notch:local('Coupe-bande','Notch'),
  };
  function renderBands(){
    fieldset.replaceChildren();
    settings.parametricBands.forEach((band,index)=>{
      const row=element('div','lab-band','');
      row.append(element('strong','','#'+(index+1)));
      const type=element('select','','');
      type.setAttribute('aria-label',local('Type de filtre','Filter type')+' '+(index+1));
      for(const value of soundEngine.parametricTypes)type.add(new Option(typeNames[value],value));
      type.value=band.type;
      type.onchange=()=>{updateBand(index,'type',type.value);renderBands();};
      row.append(type);
      for(const [key,name,min,max,step] of [['frequency','Hz',20,20000,1],['gain','dB',-12,12,.5],['q','Q',.1,16,.1]]){
        const input=element('input','',''); input.type='number'; input.min=min;input.max=max;input.step=step;input.value=band[key];
        if(key==='gain')input.disabled=!['peaking','lowshelf','highshelf'].includes(band.type);
        if(key==='q')input.disabled=['lowshelf','highshelf'].includes(band.type);
        input.onchange=()=>{updateBand(index,key,input.valueAsNumber);input.value=settings.parametricBands[index][key];};
        const field=element('label','','');field.append(element('span','',name),input);row.append(field);
      }
      fieldset.append(row);
    });
  }
  function updateBand(index,key,value){
    const bands=settings.parametricBands.map((band,i)=>i===index?{...band,[key]:value}:band);
    soundEngine.applyLabBands(bands);save('settings',settings);drawCurve=true;
  }
  function paintCurve(){
    if(!curveBrush)return;
    const {width:w,height:h}=curve;
    const response=soundEngine.parametricResponse(points);
    curveBrush.clearRect(0,0,w,h);
    curveBrush.strokeStyle='#7d7a8a';curveBrush.lineWidth=1;curveBrush.beginPath();
    curveBrush.moveTo(0,h/2);curveBrush.lineTo(w,h/2);curveBrush.stroke();
    if(!response)return;
    curveBrush.strokeStyle=getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()||'#a78bfa';
    curveBrush.lineWidth=2;curveBrush.beginPath();
    response.forEach((value,index)=>{
      const gain=Math.max(-20,Math.min(20,20*Math.log10(Math.max(value,.00001))));
      curveBrush[index?'lineTo':'moveTo'](index*w/(response.length-1),h/2-gain*h/42);
    });
    curveBrush.stroke();
  }
  parametric.onchange=()=>{
    settings.parametricEnabled=parametric.checked;save('settings',settings);
    soundEngine.configure();soundEngine.prepare();drawCurve=true;
  };
  const resetEq=element('button','',local('Remettre à plat','Reset filters'));
  resetEq.type='button';
  resetEq.onclick=()=>{soundEngine.applyLabBands(soundEngine.parametricDefaults);save('settings',settings);renderBands();drawCurve=true;};
  parametric.disabled=!soundEngine.supported;
  renderBands();eq.append(stateField,curve,fieldset,resetEq);
  const devices=box(local('Profils par équipement','Equipment profiles'));
  const name=element('input','','');
  name.placeholder=local('Nom du casque ou des enceintes','Headphone or speaker name');
  name.setAttribute('aria-label',name.placeholder);name.maxLength=50;
  const list=element('select','','');
  list.setAttribute('aria-label',local('Profil audio','Audio profile'));
  let profiles=read('audio-equipment',[]);
  if(!Array.isArray(profiles))profiles=[];
  const selected=()=>profiles.find(profile=>profile.id===list.value);
  const buttons=element('div','lab-actions','');
  function action(fr,en,run){
    const button=element('button','',local(fr,en));
    button.type='button';button.onclick=run;buttons.append(button);return button;
  }
  function snapshot(id){
    return {id,name:name.value.trim(),bands:settings.parametricBands.map(band=>({...band})),
      enabled:Boolean(settings.parametricEnabled),eq:[...settings.eqBands],eqEnabled:Boolean(settings.eqEnabled),preamp:settings.eqPreamp};
  }
  function refreshProfiles(id){
    list.replaceChildren(new Option(local('Choisir un profil','Select a profile'),''),
      ...profiles.map(profile=>new Option(profile.name,profile.id)));
    list.value=id || '';
    update.disabled=apply.disabled=remove.disabled=!selected();
  }
  action('Créer','Create',()=>{
    if(!name.value.trim()){name.focus();return;}
    if(profiles.length>=30){notice(local('Limite de 30 profils audio.','Limit of 30 audio profiles.'));return;}
    const item=snapshot(crypto.randomUUID());
    profiles.push(item);save('audio-equipment',profiles);refreshProfiles(item.id);savedNotice();
  });
  const apply=action('Appliquer','Apply',()=>{
    const item=selected();
    if(!item)return;
    soundEngine.applyLabBands(item.bands);
    parametric.checked=settings.parametricEnabled=item.enabled;
    settings.eqBands=item.eq.map(value=>Math.max(-6,Math.min(6,Number(value)||0)));
    settings.eqEnabled=item.eqEnabled;settings.eqPreamp=item.preamp;
    soundEngine.refreshEq();soundEngine.prepare();renderBands();drawCurve=true;
    notice(local('Profil audio appliqué','Audio profile applied'));
  });
  const update=action('Mettre à jour / renommer','Update / rename',()=>{
    const item=selected();
    if(!item||!name.value.trim())return;
    Object.assign(item,snapshot(item.id));save('audio-equipment',profiles);refreshProfiles(item.id);savedNotice();
  });
  const remove=action('Supprimer','Delete',()=>{
    const item=selected();
    if(!item)return;
    profiles=profiles.filter(profile=>profile!==item);save('audio-equipment',profiles);name.value='';refreshProfiles();
  });
  list.onchange=()=>{const item=selected();name.value=item?.name||'';refreshProfiles(list.value);};
  refreshProfiles();
  devices.append(list,name,buttons,element('p','settings-note',local(
    'Un profil enregistre les deux égaliseurs et la préamplification. Ton volume reste au niveau choisi.',
    'A profile saves both equalizers and the preamp. Your selected volume stays the same.')));
  root.append(status,signal,eq,devices);

  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let peakBuffer;
  function draw(now){
    frame=0;
    if(!wanted||!dialog.open||document.hidden)return;
    frame=requestAnimationFrame(draw);
    const fps=reducedMotion.matches||settings.motion===false?8:Number(speed.value);
    if(now-lastDraw<1000/fps)return;
    lastDraw=now;
    if(drawCurve){paintCurve();drawCurve=false;}
    if(soundEngine.context?.state!=='running')return;
    paintSignal();
    if(usingFallback&&soundEngine.analyser&&!audio.paused){
      const analyser=soundEngine.analyser;
      if(peakBuffer?.length!==analyser.fftSize)peakBuffer=new Float32Array(analyser.fftSize);
      const buffer=peakBuffer;
      analyser.getFloatTimeDomainData(buffer);
      let peak=0,sum=0;
      for(const sample of buffer){peak=Math.max(peak,Math.abs(sample));sum+=sample*sample;}
      set('peak',format(dB(peak),'dBFS'));
      set('crest',format(peak?dB(peak/Math.sqrt(sum/buffer.length)):null,'dB'));
    }
  }
  function refreshStatus(){
    status.textContent=!soundEngine.supported
      ?local('Traitement audio non pris en charge. La lecture directe reste disponible.','Audio processing is unsupported. Direct playback is available.')
      :soundEngine.context?.state==='running'
      ?usingFallback?local('Mesure LUFS et stéréo indisponible sur ce navigateur.','LUFS and stereo metering are unavailable in this browser.')
        :local('Signal du lecteur · mesure en direct','Player signal · live measurement')
      :local('Lance un titre ou appuie sur Activer l’analyse.','Play a song or use Enable analysis.');
  }
  const start=element('button','','');
  start.type='button';start.textContent=local('Activer l’analyse','Enable analysis');
  start.onclick=()=>{soundEngine.requestLab(true);sync();};
  root.prepend(start);
  function sync(){
    if(!wanted||document.hidden){
      cancelAnimationFrame(frame);frame=0;disconnectMeter();return;
    }
    start.hidden=Boolean(soundEngine.context?.state==='running'||!soundEngine.supported);
    refreshStatus();
    connectMeter().then(refreshStatus);
    if(!frame)frame=requestAnimationFrame(draw);
  }
  open.onclick=()=>{
    if(dialog.open)return;
    dialog.showModal();wanted=true;drawCurve=true;
    soundEngine.requestLab(true);sync();
  };
  window.addEventListener('spicify:audio-state',()=>{drawCurve=true;sync();});
  document.addEventListener('visibilitychange',sync);
  dialog.addEventListener('close',()=>{wanted=false;soundEngine.requestLab(false);sync();});
})();
