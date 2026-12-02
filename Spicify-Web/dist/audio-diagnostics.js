(() => {
  const lab=$('audio-lab');
  const panel=element('section','audio-diagnostics','');
  const info=element('pre','','');
  info.style.whiteSpace='pre-wrap';
  const toggle=element('button','','');
  const download=element('button','','Exporter le journal audio');
  const label=()=>toggle.textContent=audioDirectMode()?'Audio direct actif · Changer de mode':'Activer Audio Direct';
  label();
  toggle.onclick=()=>{
    const direct=!audioDirectMode();
    if(!confirm('Recharger Spicify pour changer le chemin audio ? La position sera conservée.'))return;
    rememberPosition();
    pausePlayback();
    save('audio-direct-mode',direct);
    if(typeof spicifyIOS!=='undefined'&&spicifyIOS)save('ios-direct-audio',direct);
    location.reload();
  };
  download.onclick=()=>{
    const blob=new Blob([JSON.stringify({version:1,events:audioRecovery.export(),state:audioRecovery.snapshot()},null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    const link=element('a','','');link.href=url;link.download='spicify-diagnostic-audio.json';
    link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  };
  panel.append(element('h3','','Diagnostic audio'),toggle,download,info);
  lab.append(panel);
  const entry=element('button','','Diagnostic audio');
  entry.type='button';
  entry.onclick=()=>{$('settings-dialog').close();$('open-audio-lab').click();};
  $('settings-dialog').querySelector('.profile-backup-slot')?.append(entry);
  let timer, revision=0, selected, metadata={};
  function update(){
    const track=deckTrack.get(audio);
    if(track!==selected){
      selected=track;metadata={};
      const request=++revision;
      soundEngine?.details(track).then(value=>{if(request===revision){metadata=value;if(lab.open)draw();}});
    }
    draw();
  }
  function draw(){
    const s=audioRecovery.snapshot();
    const last=audioRecovery.export().filter(item=>item.event==='media-error'||item.event==='recovery'||item.event==='unexpected-rate').slice(-5);
    info.textContent=[
      'État : '+s.state,'Codec : '+(metadata.codec||'—'),
      'Débit : '+(metadata.bitrate?Math.round(metadata.bitrate/1000)+' kb/s':'—'),
      'Fréquence du fichier : '+(metadata.sampleRate?metadata.sampleRate+' Hz':'—'),
      'AudioContext : '+s.context+(s.contextHz?' · '+s.contextHz+' Hz':''),
      'Vitesse : '+s.rate+'× · Hauteur préservée : '+(s.preservesPitch??'—'),
      'Chargement : '+(s.loadMs===null?'—':s.loadMs+' ms'),
      'Position : '+s.position.toFixed(2)+' s · Tampon : '+s.bufferedSeconds.toFixed(1)+' s ('+s.bufferAhead.toFixed(1)+' s devant)',
      'Sources actives : '+s.active,'Traitements : '+(s.effects.join(', ')||'aucun'),
      ...last.map(item=>item.at+' · '+item.event+' · '+(item.reason||item.kind||item.rate||''))
    ].join('\n');
  }
  new MutationObserver(()=>{
    clearInterval(timer);
    if(lab.open){update();timer=setInterval(update,1000);}
  }).observe(lab,{attributes:true,attributeFilter:['open']});
})();
