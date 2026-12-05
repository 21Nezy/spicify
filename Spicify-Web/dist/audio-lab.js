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
  const {toLufs:lufs,absoluteGate,gatedLoudness,kWeighting}=window.spicifyLoudness;
  const format=(value,suffix)=>Number.isFinite(value)?value.toFixed(1)+' '+suffix:'—';
  const recent=[];
  // About one hour at 100 ms hops, with a bounded measurement history.
  const observedPower=[];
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
        set('integrated',format(gatedLoudness(observedPower),'LUFS'));
      }
    }
    if(recent.length>=30)set('short',format(lufs(mean(recent,'energy')),'LUFS'));
  };
  // ITU-R BS.1770 K-weighting coefficients at 48 kHz, transformed for the output sample rate.
  function kWeight(context,input){
    const [[shelfB,shelfA],[passB,passA]]=kWeighting(context.sampleRate);
    const shelf=context.createIIRFilter(shelfB,shelfA), highpass=context.createIIRFilter(passB,passA);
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
  for(const [id,fr,en] of [
    ['pulse','Pulsations','Pulse'],['particles','Particules','Particles'],['aurora','Aurore','Aurora'],
    ['tunnel','Tunnel','Tunnel'],['vinyl','Vinyle','Vinyl'],['ambient','Ambiance','Ambient'],
    ['neon','Néon','Neon'],['galaxy','Galaxie','Galaxy']
  ])view.add(new Option(local(fr,en),id));
  const tint = element('input','','');
  tint.type='color';
  const customTint=element('input','','');
  customTint.type='checkbox';
  const sensitivity=element('input','','');
  sensitivity.type='range';sensitivity.min=50;sensitivity.max=150;sensitivity.step=5;
  const speed=element('select','','');
  speed.add(new Option(local('Économie · 15 i/s','Power saving · 15 FPS'),'15'));
  speed.add(new Option('30 FPS','30'));
  speed.add(new Option(local('Fluidité élevée · 60 i/s','High smoothness · 60 FPS'),'60'));
  const visualSchema=window.spicifyStudioPreferences;
  const effectRanges=visualSchema.visualizerEffects;
  let effects=Object.fromEntries(Object.entries(effectRanges).map(([key,[,,initial]])=>[key,initial]));
  const effectFields=element('div','studio-fields','');
  const effectInputs={};
  function loadVisual(value=read('studio-visualizer',null)){
    const visual=visualSchema.validate('studio-visualizer',value);
    view.value=visual?.mode||'spectrum';
    tint.value=visual?.tint||'#a78bfa';
    customTint.checked=visual?.customTint===true;
    tint.disabled=!customTint.checked;
    sensitivity.value=visual?.sensitivity??100;
    speed.value=String(visual?.fps??15);
    effects=Object.fromEntries(Object.entries(effectRanges).map(([key,[,,initial]])=>[key,visual?.effects?.[key]??initial]));
    for(const [key,input] of Object.entries(effectInputs))input.value=effects[key];
  }
  loadVisual();
  function visualField(caption, control) {
    const field=element('label','studio-field',caption);
    field.append(control);
    return field;
  }
  const visualControls=element('div','studio-fields','');
  const automatic=element('input','','');automatic.type='checkbox';
  automatic.checked=read('visualizer-auto-genre',false)===true;
  visualControls.append(visualField(local('Couleur personnalisée','Custom color'),customTint),
    visualField(local('Couleur','Color'),tint),
    visualField(local('Sensibilité','Sensitivity'),sensitivity),
    visualField(local('Fluidité','Frame rate'),speed),
    visualField(local('Choisir selon le genre indiqué','Choose by tagged genre'),automatic));
  automatic.onchange=()=>save('visualizer-auto-genre',automatic.checked);
  const projection=element('button','','');projection.type='button';
  function setProjection(active){
    dialog.classList.toggle('visual-projection',active);
    projection.setAttribute('aria-pressed',String(active));
    projection.textContent=active?local('Quitter la projection','Exit projection'):local('Projection plein écran','Fullscreen projection');
  }
  projection.onclick=async()=>{
    const active=!dialog.classList.contains('visual-projection');
    setProjection(active);
    try{
      if(active)await dialog.requestFullscreen?.();
      else if(!active&&document.fullscreenElement===dialog)await document.exitFullscreen();
    }catch{}
  };
  let nativeProjection=false;
  document.addEventListener('fullscreenchange',()=>{
    if(document.fullscreenElement===dialog)nativeProjection=true;
    else if(nativeProjection){nativeProjection=false;setProjection(false);}
  });
  setProjection(false);
  function saveVisual(){
    tint.disabled=!customTint.checked;
    save('studio-visualizer',visualSettings());
  }
  const visualSettings=()=>({mode:view.value,tint:tint.value,customTint:customTint.checked,
    sensitivity:Number(sensitivity.value),fps:Number(speed.value),effects:{...effects}});
  for(const [key,fr,en] of [
    ['smoothing','Lissage','Smoothing'],['intensity','Intensité','Intensity'],['particles','Particules','Particles'],
    ['speed','Vitesse','Speed'],['scale','Échelle','Scale'],['opacity','Opacité','Opacity'],
    ['bass','Réactivité des basses','Bass response'],['mids','Réactivité des médiums','Mid response'],['treble','Réactivité des aigus','Treble response']
  ]){
    const [min,max]=effectRanges[key],input=element('input','','');
    input.type='range';input.min=min;input.max=max;input.step=1;input.value=effects[key];
    input.oninput=()=>{effects[key]=Number(input.value);};
    input.onchange=saveVisual;
    effectInputs[key]=input;
    effectFields.append(visualField(local(fr,en),input));
  }
  const advanced=element('details','studio-utility','');
  advanced.append(element('summary','',local('Réglages du visualiseur','Visualizer settings')),effectFields);
  const profileKey='studio-visualizer-profiles';
  const visualProfiles=()=>visualSchema.validate(profileKey,read(profileKey,[]))||[];
  const visualSelect=element('select','','');
  visualSelect.setAttribute('aria-label',local('Profils de visualiseur','Visualizer profiles'));
  const visualName=element('input','','');visualName.maxLength=40;
  visualName.setAttribute('aria-label',local('Nom du profil visuel','Visual profile name'));
  visualName.placeholder=local('Nom du profil visuel','Visual profile name');
  const visualStatus=element('p','studio-status','');visualStatus.setAttribute('role','status');
  function listVisualProfiles(index){
    visualSelect.replaceChildren(new Option(local('Choisir un profil','Choose a profile'),''),
      ...visualProfiles().map((entry,i)=>new Option(entry.name,String(i))));
    visualSelect.value=index===undefined?'':String(index);
  }
  const profileButton=(text,handler)=>{
    const node=element('button','',text);node.type='button';node.onclick=handler;return node;
  };
  const visualTools=element('div','studio-toolbar','');
  visualTools.append(visualSelect,visualName,
    profileButton(local('Enregistrer','Save'),()=>{
      const entries=visualProfiles(),name=visualName.value.trim();
      if(!name||entries.length>=12||entries.some(entry=>entry.name.toLowerCase()===name.toLowerCase())){
        visualStatus.textContent=local('Choisis un nom unique. Limite de 12 profils.','Choose a unique name. Limit of 12 profiles.');
        return;
      }
      entries.push({name,visualizer:visualSettings()});save(profileKey,entries);
      listVisualProfiles(entries.length-1);visualName.value='';
      visualStatus.textContent=local('Profil enregistré.','Profile saved.');
    }),
    profileButton(local('Supprimer','Delete'),()=>{
      const entries=visualProfiles();
      if(!visualSelect.value||!entries[Number(visualSelect.value)]||!confirm(local('Supprimer ce profil ?','Delete this profile?')))return;
      entries.splice(Number(visualSelect.value),1);save(profileKey,entries);listVisualProfiles();
      visualStatus.textContent=local('Profil supprimé.','Profile deleted.');
    }));
  visualSelect.onchange=()=>{
    const entry=visualSelect.value===''?null:visualProfiles()[Number(visualSelect.value)];
    if(entry){loadVisual(entry.visualizer);saveVisual();}
  };
  listVisualProfiles();
  advanced.append(visualTools,visualStatus);
  for(const control of [view,tint,customTint,sensitivity,speed])control.addEventListener('change',saveVisual);
  window.addEventListener('spicify:studio-sync',event=>{
    if(event.detail.includes('studio-visualizer'))loadVisual();
    if(event.detail.includes(profileKey))listVisualProfiles();
  });
  signal.append(projection,view,visualControls,signalCanvas,advanced,metrics,reset,element('p','settings-note',local(
    'Mesure après traitement et réglage du volume. Les crêtes sont mesurées aux échantillons. Le compteur de clipping indique les échantillons atteignant 0 dBFS.',
    'Measured after processing and volume. Peaks are sample peaks. The clipping counter shows samples that reach 0 dBFS.')));
  const brush=signalCanvas.getContext('2d');
  let signalData;
  const bands=new Float32Array(80);
  const drawingMotion=matchMedia('(prefers-reduced-motion: reduce)');
  let visualTrackGenre='',previousVisual='';
  window.addEventListener('spicify:lyrics-track',({detail:track})=>{visualTrackGenre=String(track?.genre||'');});
  function chosenVisual(){
    if(!automatic.checked)return view.value;
    const genre=normalize(visualTrackGenre);
    if(/\b(jazz|soul|ambient|classique|classical)\b/.test(genre))return 'aurora';
    if(/\b(techno|house|electronic|electronique|dance)\b/.test(genre))return 'tunnel';
    if(/\b(rock|metal|punk)\b/.test(genre))return 'neon';
    if(/\b(hip hop|hip-hop|rap|trap)\b/.test(genre))return 'pulse';
    return view.value;
  }
  function drawEffect(mode,w,h,color,offset){
    const average=(from,to)=>{
      let sum=0;
      for(let i=from;i<to;i++)sum+=bands[i];
      return sum/(to-from);
    };
    const low=average(0,22), mid=average(22,53), high=average(53,80);
    const radius=h*.42*effects.scale/100;
    brush.save();
    brush.translate(w/2,h/2);
    brush.lineWidth=2;
    if(mode==='pulse'||mode==='ambient'){
      const spread=mode==='ambient'?Math.max(w,h)*.47:radius*(.5+low);
      const glow=brush.createRadialGradient(0,0,0,0,0,Math.max(1,spread));
      glow.addColorStop(0,color);glow.addColorStop(1,'transparent');
      brush.globalAlpha=low*.62+mid*.28;
      brush.fillStyle=glow;
      brush.fillRect(-w/2,-h/2,w,h);
    }else if(mode==='vinyl'||mode==='tunnel'){
      for(let i=1;i<=12;i++){
        const band=bands[Math.min(79,(i-1)*6)];
        const size=radius*i/12;
        const angle=mode==='tunnel'?offset+i*.2:i*.25;
        const drift=mode==='tunnel'?i*2.2:0;
        brush.globalAlpha=band*.7+i/95;
        brush.beginPath();
        brush.arc(Math.cos(angle)*drift,Math.sin(angle)*drift,size+band*6,offset+i*.12,offset+i*.12+Math.PI*(mode==='vinyl'?1.68:2));
        brush.stroke();
      }
    }else if(mode==='aurora'||mode==='neon'){
      for(let layer=0;layer<3;layer++){
        brush.beginPath();
        brush.globalAlpha=.22+layer*.21;
        brush.lineWidth=mode==='aurora'?3+layer*2:2+layer*2;
        for(let i=0;i<80;i++){
          const x=(i/79-.5)*w*.94;
          const y=Math.sin(i*.17+offset+layer*.9)*bands[i]*radius*(.8+layer*.15);
          if(!i)brush.moveTo(x,y);else brush.lineTo(x,y);
        }
        brush.stroke();
      }
    }else if(mode==='particles'||mode==='galaxy'){
      const orbit=mode==='galaxy';
      for(let i=0;i<effects.particles;i++){
        const band=bands[Math.floor(i*bands.length/effects.particles)], phase=i*2.399963+offset*(orbit?.8:.25);
        const distance=(i%19)/19*radius*(1+band*.35);
        const x=Math.cos(phase)*distance*(orbit?2.55:1.55);
        const y=Math.sin(phase)*distance;
        brush.globalAlpha=band*.8+high*.12;
        brush.beginPath();brush.arc(x,y,1+band*(orbit?3.5:5),0,Math.PI*2);brush.fill();
      }
    }
    brush.restore();
  }
  function paintSignal(now){
    const analyser=soundEngine.analyser;
    if(!brush||!analyser)return;
    const {width:w,height:h}=signalCanvas;
    const mode=chosenVisual();
    if(mode!==previousVisual){
      previousVisual=mode;
      signalCanvas.dataset.visualMode=mode;
      if(!drawingMotion.matches&&settings.motion!==false)signalCanvas.animate([{opacity:.4},{opacity:effects.opacity/100}],
        {duration:280,easing:'ease-out'});
    }
    const wave=mode==='wave'||mode==='minimal';
    const circular=mode==='circle';
    const strength=Number(sensitivity.value)*effects.intensity/10_000;
    const count=wave?analyser.fftSize:analyser.frequencyBinCount;
    if(signalData?.length!==count)signalData=new Uint8Array(count);
    brush.clearRect(0,0,w,h);
    signalCanvas.style.opacity=String(effects.opacity/100);
    const accent=customTint.checked?tint.value:getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()||'#a78bfa';
    brush.fillStyle=brush.strokeStyle=accent;
    if(wave){
      analyser.getByteTimeDomainData(signalData);
      brush.lineWidth=2;brush.beginPath();
      const amplitude=mode==='minimal'?0.45:1;
      signalData.forEach((value,i)=>brush[i?'lineTo':'moveTo'](i*w/(count-1),h/2+(value-128)*h/280*strength*amplitude));
      brush.stroke();
    }else{
      analyser.getByteFrequencyData(signalData);
      for(let i=0;i<bands.length;i++){
        const start=Math.floor((count*.9)**(i/bands.length))-1,end=Math.ceil((count*.9)**((i+1)/bands.length));
        let level=0;
        for(let j=start;j<end;j++)level=Math.max(level,signalData[j]||0);
        const response=i<22?effects.bass:i<53?effects.mids:effects.treble;
        const target=Math.min(1,level*strength*response/25_500);
        bands[i]+=(target-bands[i])*(1-effects.smoothing/100);
      }
      if(!['spectrum','circle'].includes(mode)){
        const phase=drawingMotion.matches||settings.motion===false?0:now*effects.speed/180_000;
        drawEffect(mode,w,h,accent,phase);
        return;
      }
      for(let i=0;i<bands.length;i++){
        const ratio=bands[i];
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

  let peakBuffer;
  function draw(now){
    frame=0;
    if(!wanted||!dialog.open||document.hidden)return;
    frame=requestAnimationFrame(draw);
    const fps=drawingMotion.matches||settings.motion===false?8:Math.min(Number(speed.value),innerWidth<760?30:60);
    if(now-lastDraw<1000/fps)return;
    lastDraw=now;
    if(drawCurve){paintCurve();drawCurve=false;}
    if(soundEngine.context?.state!=='running')return;
    if(!audio.paused||signalData){
      paintSignal(now);
      if(audio.paused)signalData=undefined;
    }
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
  dialog.addEventListener('close',()=>{
    wanted=false;soundEngine.requestLab(false);sync();
    setProjection(false);
    if(document.fullscreenElement===dialog)document.exitFullscreen().catch(()=>{});
  });
})();
