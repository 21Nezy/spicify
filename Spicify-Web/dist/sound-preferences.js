(() => {
  const hz = [31,62,125,250,500,1000,2000,4000,8000,16000];
  const presets = {
    'Normal':[0,0,0,0,0,0,0,0,0,0],
    'Bass Boost':[5,5,4,2,0,0,0,0,0,0],
    'Bass Reducer':[-5,-5,-4,-2,0,0,0,0,0,0],
    'Hip-Hop':[4,4,2,0,-1,-1,0,1,2,2],
    'Rap':[3,4,2,0,-1,1,3,2,0,0],
    'Rock':[4,3,1,-1,-2,0,2,3,4,3],
    'Pop':[-1,0,1,2,3,3,2,1,-1,-1],
    'Jazz':[3,2,1,0,-1,0,1,2,3,2],
    'Classical':[2,2,1,0,0,0,0,1,2,3],
    'Electronic':[4,4,2,0,-2,-1,1,2,4,4],
    'Vocal':[-3,-2,-1,0,2,4,4,2,0,-1],
    'Acoustic':[2,1,0,1,2,2,1,2,2,1],
  };
  const enabled=$('eq-enabled'), preset=$('eq-preset'), leveling=$('volume-leveling');
  const graph=$('eq-graph'), brush=graph.getContext('2d');
  const Context=window.AudioContext || window.webkitAudioContext;
  const decks=[$('audio'),$('audio-spare')];
  const states=new Map();
  const infoCache=new Map();
  let context, building, analyser, dry, wet, filters, preamp, stereo, mono, panner, protectedPath, openPath;
  let labNodes, labDry, labWet, labGain, labRequested=false;
  const labDefaults=[80,250,1000,3500,10000].map((frequency,index)=>({type:index===0?'lowshelf':index===4?'highshelf':'peaking',frequency,gain:0,q:1}));
  const labTypes=['peaking','lowshelf','highshelf','lowpass','highpass','notch'];
  function labBands(values){
    return labDefaults.map((fallback,i)=>{
      const band=values?.[i] || fallback;
      return {type:labTypes.includes(band.type)?band.type:fallback.type,
        frequency:Math.max(20,Math.min(20000,Number(band.frequency)||fallback.frequency)),
        gain:Math.max(-12,Math.min(12,Number(band.gain)||0)),
        q:Math.max(.1,Math.min(16,Number(band.q)||1))};
    });
  }
  settings.parametricBands=labBands(settings.parametricBands);
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,Number(n)||0));
  const bilingual=(fr,en)=>uiLanguage==='en'?en:fr;
  const dB=n=>(n>0?'+':'')+n+' dB';
  const imported=Array.isArray(settings.eqBands)?settings.eqBands:[];
  const oldHz=[60,150,400,1000,2400,15000];
  function migrateBands(values){
    return hz.map(frequency=>{
      const upper=oldHz.findIndex(value=>value>=frequency);
      if(upper===0)return clamp(values[0],-6,6);
      if(upper<0)return clamp(values[5],-6,6);
      const ratio=Math.log(frequency/oldHz[upper-1])/Math.log(oldHz[upper]/oldHz[upper-1]);
      return Math.round(clamp((Number(values[upper-1])||0)*(1-ratio)+(Number(values[upper])||0)*ratio,-6,6));
    });
  }
  settings.eqBands=imported.length===6?migrateBands(imported):hz.map((_,i)=>clamp(imported[i],-6,6));
  settings.eqPreamp=clamp(settings.eqPreamp,-12,0);
  settings.balance=clamp(settings.balance,-1,1);
  settings.eqProfiles=Array.isArray(settings.eqProfiles)?settings.eqProfiles.filter(profile=>profile&&typeof profile.name==='string'&&Array.isArray(profile.bands)):[];
  const selectedProfile=()=>settings.eqProfiles.find(profile=>profile.id===preset.value);
  const wantsAudio=()=>Boolean(labRequested||settings.parametricEnabled||settings.eqEnabled||settings.volumeLeveling||settings.mono||settings.balance||settings.protectPeaks||settings.visualizer!=='off'&&settings.visualizer);
  function details(track){
    const base={duration:track?.duration,size:track?.size,mime:track?.mime};
    if(track?.audioInfo)return Promise.resolve({...base,...track.audioInfo});
    if(!track || track.local&&!track.id.startsWith('offline-'))return Promise.resolve(base);
    const id=track.id.replace(/^offline-/,'');
    const encoding=track.playbackEncoding || 'original';
    const key=id+':'+encoding;
    if(infoCache.has(key))return infoCache.get(key);
    const pending=fetch('/api/tracks/'+encodeURIComponent(id)+'/audio-info?quality='+encodeURIComponent(encoding),{signal:AbortSignal.timeout(9000)})
      .then(response=>{if(!response.ok)throw Error();return response.json();})
      .then(value=>({...base,...value})).catch(()=>{infoCache.delete(key);return base;});
    if(infoCache.size>=160)infoCache.delete(infoCache.keys().next().value);
    infoCache.set(key,pending);
    return pending;
  }
  const ramp=(param,value)=>{
    const now=context.currentTime;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(value,now,.018);
  };
  function normalizeDeck(state){
    if(!state||!context)return;
    const gain=settings.volumeLeveling ? clamp(state.replayGain,-24,0) : 0;
    ramp(state.replay.gain,10**(gain/20));
  }
  function trackChanged(deck,track){
    const state=states.get(deck);
    if(!state)return;
    state.track=track;
    state.replayGain=0;
    normalizeDeck(state);
    if(!track || !settings.volumeLeveling)return;
    details(track).then(info=>{
      if(state.track!==track)return;
      state.replayGain=info.replayGain;
      normalizeDeck(state);
    });
  }
  function configure(){
    if(!filters)return;
    for(const [index,filter] of filters.entries())ramp(filter.gain,settings.eqBands[index]);
    // Budget headroom explicitly. Adjacent octave filters overlap slightly.
    const boost=Math.max(0,...settings.eqBands);
    ramp(preamp.gain,10**((settings.eqPreamp-(boost?boost+1:0))/20));
    ramp(dry.gain,settings.eqEnabled?0:1);
    ramp(wet.gain,settings.eqEnabled?1:0);
    const on=Boolean(settings.parametricEnabled);
    const boostBudget=settings.parametricBands.reduce((sum,band)=>sum+(['peaking','lowshelf','highshelf'].includes(band.type)?Math.max(0,band.gain):0)+(['lowpass','highpass'].includes(band.type)?Math.max(0,Math.min(12,20*Math.log10(band.q))):0),0);
    for(const [i,node] of labNodes.entries()){
      const band=settings.parametricBands[i];
      if(node.type!==band.type)node.type=band.type;
      ramp(node.frequency,Math.min(band.frequency,context.sampleRate*.48));
      if(band.type==='lowpass'||band.type==='highpass')ramp(node.Q,Math.min(12,20*Math.log10(band.q)));
      else ramp(node.Q,band.q);
      ramp(node.gain,band.gain);
    }
    ramp(labGain.gain,10**(-boostBudget/20));
    ramp(labWet.gain,on?1:0);ramp(labDry.gain,on?0:1);
    ramp(stereo.gain,settings.mono?0:1);
    ramp(mono.gain,settings.mono?1:0);
    if(panner)ramp(panner.pan,settings.balance);
    ramp(protectedPath.gain,settings.protectPeaks?1:0);
    ramp(openPath.gain,settings.protectPeaks?0:1);
    for(const state of states.values())normalizeDeck(state);
  }
  const status=$('eq-status');
  function showState(){
    if(!soundEngine?.supported && !Context?.prototype.createMediaElementSource)status.textContent=bilingual('Traitement audio indisponible. Lecture directe.','Audio processing unavailable. Direct playback.');
    else if(context?.state==='interrupted')status.textContent=bilingual('Le système a interrompu le son. Appuie sur Lecture pour reprendre.','System audio was interrupted. Press Play to resume.');
    else if(context?.state==='running')status.textContent=bilingual('Moteur audio actif','Audio engine active');
    else if(wantsAudio())status.textContent=bilingual('Lance un titre pour activer le traitement audio.','Play a song to enable audio processing.');
    else status.textContent='';
  }
  function connectGraph(next){
    const input=next.createGain();
    preamp=next.createGain();
    dry=next.createGain(); wet=next.createGain();
    const equalized=next.createGain();
    filters=hz.map((frequency,i)=>{
      const filter=next.createBiquadFilter();
      filter.type=i===0?'lowshelf':i===hz.length-1?'highshelf':'peaking';
      filter.frequency.value=Math.min(frequency,next.sampleRate*.48);
      filter.Q.value=1;
      filter.gain.value=settings.eqBands[i];
      return filter;
    });
    input.connect(dry).connect(equalized);
    let cursor=input.connect(preamp);
    for(const filter of filters)cursor=cursor.connect(filter);
    cursor.connect(wet).connect(equalized);
    const parametricOut=next.createGain();
    labDry=next.createGain();labWet=next.createGain();labGain=next.createGain();
    labDry.gain.value=settings.parametricEnabled?0:1;labWet.gain.value=settings.parametricEnabled?1:0;
    labNodes=labDefaults.map(()=>next.createBiquadFilter());
    equalized.connect(labDry).connect(parametricOut);
    let parametric=equalized.connect(labGain);
    for(const filter of labNodes)parametric=parametric.connect(filter);
    parametric.connect(labWet).connect(parametricOut);
    stereo=next.createGain(); mono=next.createGain();
    mono.channelCount=1; mono.channelCountMode='explicit'; mono.channelInterpretation='speakers';
    const spatial=next.createGain();
    parametricOut.connect(stereo).connect(spatial);
    parametricOut.connect(mono).connect(spatial);
    panner=next.createStereoPanner?.();
    const output=panner?spatial.connect(panner):spatial;
    const compressor=next.createDynamicsCompressor();
    compressor.threshold.value=-2;compressor.knee.value=0;compressor.ratio.value=16;
    compressor.attack.value=.003;compressor.release.value=.12;
    protectedPath=next.createGain();openPath=next.createGain();
    analyser=next.createAnalyser();
    analyser.fftSize=1024;
    output.connect(compressor).connect(protectedPath).connect(analyser);
    output.connect(openPath).connect(analyser);
    analyser.connect(next.destination);
    dry.gain.value=settings.eqEnabled?0:1;wet.gain.value=settings.eqEnabled?1:0;
    stereo.gain.value=settings.mono?0:1;mono.gain.value=settings.mono?1:0;
    protectedPath.gain.value=settings.protectPeaks?1:0;openPath.gain.value=settings.protectPeaks?0:1;
    context=next;
    configure();
    for(const deck of decks){
      const replay=next.createGain(), volume=next.createGain();
      volume.gain.value=deckVolume.get(deck) ?? deck.volume;
      next.createMediaElementSource(deck).connect(replay).connect(volume).connect(input);
      states.set(deck,{replay,volume});
      deck.volume=1;
      trackChanged(deck,deckTrack.get(deck));
    }
    context.addEventListener('statechange',()=>{showState();draw();window.dispatchEvent(new Event('spicify:audio-state'));});
    window.dispatchEvent(new Event('spicify:audio-state'));
    showState();draw();
  }
  function prepareAudio(){
    if(!Context || !wantsAudio()&&!context)return;
    if(context){if(context.state!=='running')context.resume().catch(showState);return;}
    if(building){building.resume().catch(showState);return;}
    let next;
    try{
      if(!Context.prototype.createMediaElementSource)return;
      next=new Context();
      building=next;
      next.resume().then(()=>{
        if(next.state!=='running')throw Error();
        // Keep the native audio path when any loaded URL is cross-origin.
        for(const deck of decks){
          if(deck.src&&!['blob:',location.protocol].includes(new URL(deck.src).protocol))throw Error();
          if(deck.src&&!deck.src.startsWith('blob:')&&new URL(deck.src).origin!==location.origin)throw Error();
        }
        connectGraph(next);
      }).catch(()=>{
        if(!context)next.close().catch(()=>{});
        status.textContent=bilingual('Traitement indisponible ici. Lecture directe.','Processing unavailable here. Direct playback.');
      }).finally(()=>{building=false;});
    }catch{building=false;showState();}
  }
  soundEngine={
    details,trackChanged,prepare:prepareAudio,
    configure, get analyser(){return analyser;},
    get context(){return context;},
    get parametricDefaults(){return labBands();},
    get parametricTypes(){return [...labTypes];},
    get supported(){return Boolean(Context?.prototype.createMediaElementSource);},
    requestLab(active){labRequested=active;if(active)prepareAudio();},
    applyLabBands(values){settings.parametricBands=labBands(values);configure();},
    refreshEq(){update();},
    parametricResponse(frequencies){
      if(!labNodes || !settings.parametricEnabled)return null;
      const response=combinedResponse(labNodes,frequencies);
      return response.map(value=>value*labGain.gain.value);
    },
    setVolume(deck,value){
      const state=states.get(deck);
      if(!state)return false;
      ramp(state.volume.gain,clamp(value,0,1));
      return true;
    },
    response(frequencies){
      if(!filters||!settings.eqEnabled)return null;
      return combinedResponse(filters,frequencies);
    },
  };
  function combinedResponse(nodes,frequencies){
      const bins=new Float32Array(frequencies.length), phase=new Float32Array(frequencies.length);
      const response=new Float32Array(frequencies.length).fill(1);
      const valid=Float32Array.from(frequencies,f=>Math.min(f,context.sampleRate*.49));
      for(const filter of nodes){
        filter.getFrequencyResponse(valid,bins,phase);
        for(let i=0;i<bins.length;i++)response[i]*=bins[i];
      }
      return response;
  }
  window.addEventListener('spicify:prepare-audio',prepareAudio);
  window.addEventListener('pageshow',()=>{if(!audio.paused&&context)prepareAudio();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!audio.paused&&context)prepareAudio();});
  for(const deck of decks)deck.addEventListener('play',prepareAudio);

  const controls=hz.map((frequency,index)=>{
    const name=frequency<1000?frequency+' Hz':frequency/1000+' kHz';
    const label=element('label','eq-band',''),slider=document.createElement('input'),value=element('output','','');
    slider.type='range';slider.min=-6;slider.max=6;slider.step=1;slider.setAttribute('aria-label',name);
    slider.oninput=()=>{settings.eqBands[index]=Number(slider.value);update();};
    label.append(element('span','',name),slider,value);$('eq-bands').append(label);
    return {slider,value};
  });
  const graphFrequencies=Float32Array.from({length:160},(_,i)=>31*(16000/31)**(i/159));
  function draw(){
    if(!brush)return;
    const {width:w,height:h}=graph;
    const x=i=>30+i*(w-60)/9;
    const y=g=>h/2-g*(h-35)/17;
    brush.clearRect(0,0,w,h);
    brush.beginPath();brush.strokeStyle='#80808e52';brush.lineWidth=1;
    brush.moveTo(20,y(0));brush.lineTo(w-20,y(0));
    for(let i=0;i<hz.length;i++){brush.moveTo(x(i),12);brush.lineTo(x(i),h-12);}
    brush.stroke();
    const response=soundEngine.response(graphFrequencies);
    const accent=getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
    brush.strokeStyle=settings.eqEnabled?accent:'#8b8b97';brush.lineWidth=2.5;
    brush.beginPath();
    if(response){
      response.forEach((value,i)=>brush[i?'lineTo':'moveTo'](30+i*(w-60)/(response.length-1),y(20*Math.log10(Math.max(.001,value)))));
    }else{
      const gains=settings.eqEnabled?settings.eqBands:Array(10).fill(0);
      gains.forEach((gain,i)=>brush[i?'lineTo':'moveTo'](x(i),y(gain)));
    }
    brush.stroke();
    brush.fillStyle=brush.strokeStyle;
    settings.eqBands.forEach((gain,i)=>{brush.beginPath();brush.arc(x(i),y(gain),4,0,Math.PI*2);brush.fill();});
  }
  let dragBand;
  function adjustGraph(event){
    const {width,height,left,top}=graph.getBoundingClientRect();
    const x=(event.clientX-left)*graph.width/width;
    const y=(event.clientY-top)*graph.height/height;
    if(dragBand===undefined)dragBand=clamp(Math.round((x-30)*9/(graph.width-60)),0,9);
    settings.eqBands[dragBand]=clamp(Math.round((graph.height/2-y)*17/(graph.height-35)),-6,6);
    update();
  }
  graph.onpointerdown=event=>{
    if(!settings.eqEnabled||event.button!==0)return;
    graph.setPointerCapture(event.pointerId);adjustGraph(event);
  };
  graph.onpointermove=event=>{if(dragBand!==undefined)adjustGraph(event);};
  graph.onlostpointercapture=()=>{dragBand=undefined;};
  let activeCustom;
  function syncProfiles(){
    const values=Object.entries(presets).map(([name])=>new Option(name,name));
    for(const profile of settings.eqProfiles)values.push(new Option(profile.name,profile.id));
    values.push(new Option(t('Personnalisée'),'custom'));
    preset.replaceChildren(...values);
  }
  function update(){
    enabled.checked=Boolean(settings.eqEnabled);
    leveling.checked=Boolean(settings.volumeLeveling);
    preset.value=activeCustom || Object.keys(presets).find(name=>presets[name].every((n,i)=>n===settings.eqBands[i])) || 'custom';
    controls.forEach(({slider,value},i)=>{
      slider.disabled=!settings.eqEnabled||!Context;slider.value=settings.eqBands[i];
      value.textContent=dB(settings.eqBands[i]);slider.setAttribute('aria-valuetext',value.textContent);
    });
    $('eq-preamp').value=settings.eqPreamp;$('eq-preamp-value').textContent=dB(settings.eqPreamp);
    $('eq-update-profile').disabled=$('eq-delete-profile').disabled=!selectedProfile();
    configure();draw();save('settings',settings);showState();
  }
  enabled.disabled=leveling.disabled=!Context;
  enabled.onchange=()=>{settings.eqEnabled=enabled.checked;update();prepareAudio();};
  leveling.onchange=()=>{
    settings.volumeLeveling=leveling.checked;
    for(const deck of decks)trackChanged(deck,deckTrack.get(deck));
    update();prepareAudio();
  };
  $('eq-preamp').oninput=()=>{settings.eqPreamp=Number($('eq-preamp').value);update();};
  preset.onchange=()=>{
    const profile=selectedProfile();activeCustom=profile?.id;
    if(profile){
      settings.eqBands=hz.map((_,i)=>clamp(profile.bands[i],-6,6));
      settings.eqPreamp=clamp(profile.preamp,-12,0);
      $('eq-profile-name').value=profile.name;
    }else if(presets[preset.value]){
      settings.eqBands=[...presets[preset.value]];settings.eqPreamp=0;
    }
    if(preset.value!=='custom'&&Context)settings.eqEnabled=true;
    update();prepareAudio();
  };
  const profileName=()=>$('eq-profile-name').value.trim().slice(0,40);
  $('eq-new-profile').onclick=()=>{
    const name=profileName();
    if(!name){$('eq-profile-name').focus();return;}
    if(settings.eqProfiles.length>=30){notice(bilingual('Limite de 30 profils EQ.','Limit of 30 EQ profiles.'));return;}
    activeCustom='eq-'+crypto.randomUUID();
    settings.eqProfiles.push({id:activeCustom,name,bands:[...settings.eqBands],preamp:settings.eqPreamp});
    syncProfiles();update();
  };
  $('eq-update-profile').onclick=()=>{
    const profile=selectedProfile(),name=profileName();
    if(!profile||!name)return;
    Object.assign(profile,{name,bands:[...settings.eqBands],preamp:settings.eqPreamp});
    syncProfiles();update();
  };
  $('eq-delete-profile').onclick=()=>{
    const profile=selectedProfile();
    if(!profile)return;
    settings.eqProfiles=settings.eqProfiles.filter(item=>item!==profile);activeCustom=null;
    $('eq-profile-name').value='';syncProfiles();update();
  };
  $('eq-reset').onclick=()=>{activeCustom=null;settings.eqBands=[...presets.Normal];settings.eqPreamp=0;update();};
  for(const id of ['accent','custom-accent','theme','accent-enabled']){
    $(id).addEventListener('change',()=>requestAnimationFrame(draw));
  }
  const zooms=[70,80,90,100,110,120,130];
  const zoomButtons=zooms.map(value=>{
    const button=element('button','zoom-step',value+' %');
    button.onclick=()=>applyZoom(value);
    $('zoom-options').append(button);return button;
  });
  function applyZoom(value){
    settings.zoom=zooms.includes(value)?value:100;
    document.documentElement.style.setProperty('--interface-zoom',String(settings.zoom/100));
    zoomButtons.forEach((button,i)=>button.setAttribute('aria-pressed',String(zooms[i]===settings.zoom)));
    save('settings',settings);
  }
  $('zoom-reset').onclick=()=>applyZoom(100);
  applyZoom(settings.zoom);syncProfiles();update();
})();
