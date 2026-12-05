(()=>{
  const copy=(fr,en)=>uiLanguage==='en'?en:fr;
  const editor=element('details','lyric-editor','');
  const heading=element('summary','',copy('Synchroniser un fichier LRC local','Sync a local LRC file'));
  const instructions=element('p','',copy('Utilise un fichier de paroles que tu as le droit de modifier. Le brouillon reste sur cet appareil.',
    'Use a lyric file you have permission to edit. The draft stays on this device.'));
  const content=element('div','lyric-editor-fields','');
  const file=element('input','','');file.type='file';file.accept='.lrc';
  const edit=element('textarea','','');
  edit.rows=8;edit.maxLength=256*1024;edit.spellcheck=false;edit.wrap='off';
  edit.setAttribute('aria-label',copy('Contenu du fichier LRC','LRC contents'));
  const preview=element('p','lyric-editor-preview','');
  const status=element('p','lyric-editor-status','');
  status.setAttribute('role','status');
  const controls=element('div','lyric-editor-actions','');
  let track=null,ticket=0,history=[''],cursor=0,previewLines=[];
  function button(label,action){
    const node=element('button','',label);
    node.type='button';node.onclick=action;controls.append(node);return node;
  }
  function updateControls(){
    edit.disabled=file.disabled=!track;
    undo.disabled=cursor===0;redo.disabled=cursor===history.length-1;
    stamp.disabled=!track||!edit.value.trim();
    shiftBack.disabled=shiftAhead.disabled=save.disabled=download.disabled=!track||!window.spicifyLyricDraft.valid(edit.value);
  }
  function change(value,record=true){
    value=value.slice(0,edit.maxLength);
    if(record&&history[cursor]!==value){
      history=[...history.slice(0,cursor+1),value].slice(-30);
      cursor=history.length-1;
    }
    if(edit.value!==value)edit.value=value;
    previewLines=window.spicifyLyricDraft.lines(value);
    updateControls();updatePreview();
  }
  const undo=button(copy('Annuler','Undo'),()=>change(history[--cursor],false));
  const redo=button(copy('Rétablir','Redo'),()=>change(history[++cursor],false));
  const lineTime=/\[(\d+):([0-5]\d)(?:[.,:](\d{1,3}))?\]/g;
  function offset(source){return Number(source.match(/^\s*\[offset:\s*([+-]?\d+)\]/im)?.[1])||0;}
  function timestamp(position){
    const ms=Math.round(Math.max(0,position)*1000);
    return '['+String(Math.floor(ms/60000)).padStart(2,'0')+':'+String(Math.floor(ms/1000)%60).padStart(2,'0')+
      '.'+String(ms%1000).padStart(3,'0')+']';
  }
  const stamp=button(copy('Caler la ligne sur la lecture','Set line to playback position'),()=>{
    const caret=edit.selectionStart,text=edit.value;
    const before=caret===0?-1:text.lastIndexOf('\n',caret-1);
    const after=text.indexOf('\n',caret);
    const end=after<0?text.length:after;
    const line=text.slice(before+1,end).replace(lineTime,'').replace(/<\d+:[0-5]\d(?:[.,:]\d{1,3})?>/g,'');
    const code=timestamp(audio.currentTime+offset(text)/1000);
    change(text.slice(0,before+1)+code+line+text.slice(end));
    edit.focus();edit.setSelectionRange(before+1+code.length,before+1+code.length);
  });
  function shift(amount){
    const label='[offset:'+(offset(edit.value)-amount)+']';
    const pattern=/^[ \t]*\[offset:\s*[+-]?\d+\][ \t]*$/im;
    change(pattern.test(edit.value)?edit.value.replace(pattern,label):label+'\n'+edit.value);
  }
  const shiftBack=button(copy('Avancer de 250 ms','250 ms earlier'),()=>shift(-250));
  const shiftAhead=button(copy('Retarder de 250 ms','250 ms later'),()=>shift(250));
  const save=button(copy('Enregistrer sur cet appareil','Save on this device'),async()=>{
    const id=track?.id.replace(/^offline-/,'');
    if(!id)return;
    try{
      await window.spicifyLyricDraft.save(id,edit.value);
      if(track?.id.replace(/^offline-/,'')===id)status.textContent=copy('Paroles locales enregistrées.','Local lyrics saved.');
    }catch(error){status.textContent=error.message;}
  });
  const download=button(copy('Exporter mon fichier LRC','Export my LRC file'),()=>{
    const url=URL.createObjectURL(new Blob([edit.value],{type:'text/plain;charset=utf-8'}));
    const link=element('a','','');
    link.href=url;link.download=(track.title||'paroles').replace(/[\\/:*?"<>|]/g,'-')+'.lrc';
    link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  });
  function updatePreview(){
    if(!editor.open||!track)return;
    let active=null,best=-1;
    const position=audio.currentTime;
    for(const line of previewLines){
      if(line.time>position)break;
      if(line.time>=best){best=line.time;active=line.text;}
    }
    preview.textContent=active||copy('Aperçu de la ligne en cours','Current line preview');
  }
  async function load(){
    const request=++ticket;
    track=tracks().find(item=>item.id===current);
    file.value='';status.textContent='';history=[''];cursor=0;change('',false);
    if(!track||!editor.open)return;
    const text=await window.spicifyLyricDraft.read(track.id.replace(/^offline-/,'')).catch(()=>null);
    if(request!==ticket||!editor.open||edit.value)return;
    history=[typeof text==='string'?text:''];change(history[0],false);
  }
  file.onchange=async()=>{
    const source=file.files[0], request=ticket;
    if(!source)return;
    try{
      if(source.size>256*1024)throw Error();
      const text=await source.text();
      if(request!==ticket)return;
      if(!window.spicifyLyricDraft.valid(text))throw Error();
      change(text);
      status.textContent=copy('Fichier LRC chargé dans le brouillon.','LRC file loaded into the draft.');
    }catch{
      if(request===ticket)status.textContent=copy('Choisis un fichier LRC synchronisé de 256 Kio maximum.','Choose a timed LRC file up to 256 KiB.');
    }
  };
  edit.oninput=()=>change(edit.value);
  editor.addEventListener('toggle',()=>{if(editor.open)void load();});
  window.addEventListener('spicify:lyrics-track',()=>{if(editor.open&&track?.id!==current)void load();});
  let lastPreview=0;
  window.addEventListener('spicify:mini-update',()=>{
    if(!editor.open||!$('lyrics-dialog').open||document.hidden||performance.now()-lastPreview<250)return;
    lastPreview=performance.now();updatePreview();
  });
  file.setAttribute('aria-label',copy('Importer un fichier LRC local','Import a local LRC file'));
  content.append(file,edit,preview,controls,status);editor.append(heading,instructions,content);
  $('lyrics-options').append(editor);
  updateControls();
})();
