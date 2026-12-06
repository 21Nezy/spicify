(() => {
  const keys=['settings','lyrics-ui','lyrics-offsets','audio-equipment','look-customization','favorites-order','pinned-playlists','recent-playlists',
    'recap-days','insight-hours','intelligence-rules','intelligence-audio','device-listens','notifications','panel-library-width','panel-now-width','panel-library-collapsed','panel-now-collapsed','position'];
  function saveJson(filename,data){
    const href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const link=document.createElement('a');
    link.href=href;link.download=filename;document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(href),1000);
  }
  async function readJson(file){
    if(file.size>8*1024*1024)throw Error('Sauvegarde trop volumineuse. Maximum 8 Mio.');
    try{
      const data=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
      if(!data||typeof data!=='object'||Array.isArray(data))throw Error();
      return data;
    }catch{throw Error('Le fichier de sauvegarde est illisible.');}
  }
  async function download(){
    window.dispatchEvent(new Event('spicify:flush-insights'));
    const profile={format:'spicify-profile',version:1,
      preferences:Object.fromEntries([...keys,...window.spicifyStudioPreferences.keys].flatMap(key=>
        localStorage.getItem(storagePrefix+key)===null&&!keys.includes(key)?[]:[[key,read(key,null)]])),
      playlists:playlists.filter(list=>list.id.startsWith('playlist-')),
      favorites:[...favorites],history,
      server:window.privateApiReady?await api('/api/profile-backup'):null};
    profile.language=localStorage.getItem('ma-musique-language');
    saveJson('spicify-profil-'+new Date().toISOString().slice(0,10)+'.json',profile);
  }
  const stringIds=(items,max)=>Array.isArray(items)?items.filter(id=>typeof id==='string'&&id.length>0&&id.length<=120).slice(0,max):[];
  const validCover=cover=>typeof cover==='string'&&cover.length<=56000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(cover)?cover:null;
  function mergePlaylist(items){
    const byId=new Map(playlists.filter(list=>list.id.startsWith('playlist-')).map(list=>[list.id,list]));
    for(const entry of items.slice(0,500)){
      if(!entry||typeof entry.name!=='string'||!entry.name.trim()||typeof entry.id!=='string'||!/^playlist-[\w-]{1,110}$/.test(entry.id)||byId.has(entry.id))continue;
      byId.set(entry.id,{id:entry.id,name:entry.name.trim().slice(0,80),ids:[...new Set(stringIds(entry.ids,500))],cover:validCover(entry.cover)});
    }
    return [...byId.values()];
  }
  function mergeNumbers(current,incoming){
    const result=Object.create(null);
    const entries=[...Object.entries(current||{}),...Object.entries(incoming||{})].slice(0,40000);
    for(const [key,value] of entries)if(/^[\w-]{1,120}$/.test(key)&&Number.isFinite(value)&&value>=0)result[key]=Math.max(result[key]||0,value);
    return result;
  }
  function mergeRecap(current,incoming){
    const result=Object.create(null);
    for(const [day,values] of [...Object.entries(current||{}),...Object.entries(incoming||{})].slice(0,2000)){
      if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!values||typeof values!=='object')continue;
      const map=result[day]||=Object.create(null);
      for(const [id,value] of Object.entries(values).slice(0,2000)){
        if(!/^[\w-]{1,120}$/.test(id)||typeof value?.title!=='string'||typeof value.artist!=='string')continue;
        if(!Number.isFinite(value.plays)||!Number.isFinite(value.duration))continue;
        const old=map[id];
        map[id]={title:value.title.slice(0,200),artist:value.artist.slice(0,200),
          album:typeof value.album==='string'&&value.album?value.album.slice(0,200):old?.album||'',
          genre:typeof value.genre==='string'&&value.genre?value.genre.slice(0,200):old?.genre||'',
          plays:Math.max(old?.plays||0,value.plays),duration:Math.max(old?.duration||0,value.duration),
          skips:Math.max(old?.skips||0,Number.isFinite(value.skips)?value.skips:0)};
      }
    }
    return result;
  }
  function mergeHours(current,incoming){
    const result=Object.create(null);
    for(const [day,bins] of [...Object.entries(current||{}),...Object.entries(incoming||{})].slice(0,4000)){
      if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Array.isArray(bins)||bins.length!==24)continue;
      const old=result[day]||[];
      result[day]=bins.map((value,hour)=>Math.max(old[hour]||0,Number.isFinite(value)?Math.min(86400,value):0));
    }
    return result;
  }
  function mergeRules(current,incoming){
    const map=new Map();
    for(const rule of [...current,...(Array.isArray(incoming)?incoming:[])].slice(0,200)){
      if(typeof rule?.id!=='string'||rule.id.length>64||typeof rule.name!=='string'||!rule.name.trim()||map.has(rule.id))continue;
      const text=(key,max)=>typeof rule[key]==='string'?rule[key].slice(0,max):'';
      const n=(key,max)=>Number.isFinite(rule[key])?Math.max(0,Math.min(max,rule[key])):0;
      map.set(rule.id,{id:rule.id,name:text('name',60),artist:text('artist',80),genre:text('genre',80),min:n('min',300),max:n('max',300),
        limit:n('limit',99)||25,listen:text('listen',10),sort:text('sort',10),
        conditions:window.spicifySmartRules.parse(rule.conditions)||undefined});
    }
    return [...map.values()].slice(0,100);
  }
  function mergeAnalysis(current,incoming){
    const result=Object.create(null);
    for(const [id,data] of [...Object.entries(incoming||{}),...Object.entries(current||{})].slice(0,1200)){
      if(!/^[\w-]{1,120}$/.test(id)||!data||!Number.isFinite(data.seconds)||data.seconds<0||data.seconds>90)continue;
      result[id]=Object.fromEntries(['size','rms','peak','crest','seconds','bpm','dynamicRange','centroid','lufs'].map(key=>[key,Number.isFinite(data[key])?data[key]:null]));
      if(typeof data.key==='string'&&/^[A-G]#? (?:major|minor)$/.test(data.key))result[id].key=data.key;
      if(data.method===2)result[id].method=2;
    }
    return Object.fromEntries(Object.entries(result).slice(-600));
  }
  function mergedSettings(input){
    const previous=read('settings',{});
    if(!input||typeof input!=='object')return previous;
    const merged={...previous};
    const safeScalars=['volume','autoplay','accent','accentEnabled','shuffle','repeat','theme','motion','sort','crossfade','gapless',
      'volumeLeveling','mono','balance','protectPeaks','visualizer','eqEnabled','eqPreamp','zoom','dynamicColors','density','libraryIcons','networkProfile','parametricEnabled','intelligentDj'];
    for(const key of safeScalars){
      const value=input[key];
      if(['boolean','string','number'].includes(typeof value)&&String(value).length<80)merged[key]=value;
    }
    if(!/^#[\da-f]{6}$/i.test(merged.accent||''))merged.accent=previous.accent||'#a78bfa';
    const volume=Number(merged.volume);merged.volume=Number.isFinite(volume)?Math.max(0,Math.min(1,volume)):1;
    for(const key of ['eqBands','eqProfiles','parametricBands'])
      if(Array.isArray(input[key])&&input[key].length<=30)merged[key]=input[key];
    if(input.sourceQuality&&typeof input.sourceQuality==='object')merged.sourceQuality=Object.fromEntries(['wifi','mobile','download']
      .filter(key=>['auto','original','aac96','aac128','aac256','mp3320','flac'].includes(input.sourceQuality[key])).map(key=>[key,input.sourceQuality[key]]));
    return merged;
  }
  function mergeEquipment(current,incoming){
    const entries=new Map();
    for(const row of [...(Array.isArray(current)?current:[]),...(Array.isArray(incoming)?incoming:[])]){
      if(typeof row?.id!=='string'||typeof row.name!=='string'||!Array.isArray(row.bands)||!Array.isArray(row.eq)||row.eq.length!==10||entries.has(row.id))continue;
      entries.set(row.id,{...row,preamp:Math.max(-12,Math.min(0,Number(row.preamp)||0))});
    }
    return [...entries.values()].slice(0,30);
  }
  async function restore(file){
    const data=await readJson(file);
    if(data.format!=='spicify-profile'||data.version!==1||!Array.isArray(data.playlists)||!data.preferences||typeof data.preferences!=='object')
      throw Error('Format de sauvegarde Spicify non reconnu.');
    if(window.spicifyDesktop&&Array.isArray(data.trackReferences)){
      const signature=track=>JSON.stringify([track.title,track.artist,track.album].map(value=>String(value||'').trim().normalize('NFC').toLowerCase()));
      const index=new Map(), mapping=new Map();
      for(const track of tracks()){
        const key=signature(track);
        const candidates=index.get(key)||[];
        candidates.push(track);index.set(key,candidates);
      }
      for(const reference of data.trackReferences.slice(0,10000)){
        if(!reference||typeof reference.id!=='string')continue;
        const candidates=(index.get(signature(reference))||[]).filter(track=>!reference.duration||!track.duration||Math.abs(track.duration-reference.duration)<=2);
        if(candidates.length===1)mapping.set(reference.id,candidates[0].id);
      }
      const remap=id=>mapping.get(id)||id;
      const server=data.server||{};
      data.favorites=[...data.favorites||[],...server.favorites||[]].map(remap);
      data.history=[...data.history||[],...(Array.isArray(server.history)?server.history.map(item=>item?.track_id).filter(Boolean):[])].map(remap);
      data.playlists=[...data.playlists,...(Array.isArray(server.playlists)?server.playlists.filter(list=>typeof list?.id==='string').map(list=>({...list,id:'playlist-'+list.id})):[])]
        .map(list=>list&&({...list,ids:Array.isArray(list.ids)?list.ids.map(remap):[]}));
      const position=data.preferences.position;
      if(position?.id)position.id=remap(position.id);
    }
    if(window.privateApiReady&&data.server)await api('/api/profile-backup',{method:'POST',body:JSON.stringify(data.server)});
    window.dispatchEvent(new Event('spicify:before-track-change'));
    const input=data.preferences;
    const values={
      playlists:[...playlists.filter(list=>!list.id.startsWith('playlist-')),...mergePlaylist(data.playlists)],
      favorites:[...new Set([...favorites,...stringIds(data.favorites,10000)])],
      history:[...new Set([...history,...stringIds(data.history,200)])].slice(0,200),
      settings:mergedSettings(input.settings),
      'recap-days':mergeRecap(read('recap-days',{}),input['recap-days']),
      'insight-hours':mergeHours(read('insight-hours',{}),input['insight-hours']),
      'intelligence-rules':mergeRules(read('intelligence-rules',[]),input['intelligence-rules']),
      'intelligence-audio':mergeAnalysis(read('intelligence-audio',{}),input['intelligence-audio']),
      'device-listens':mergeNumbers(read('device-listens',{}),input['device-listens']),
      'audio-equipment':mergeEquipment(read('audio-equipment',[]),input['audio-equipment']),
    };
    for(const key of ['favorites-order','pinned-playlists','recent-playlists'])
      values[key]=[...new Set([...stringIds(read(key,[]),10000),...stringIds(input[key],10000)])];
    for(const key of ['lyrics-ui','lyrics-offsets','look-customization'])
      if(input[key]&&typeof input[key]==='object'&&!Array.isArray(input[key]))values[key]={...read(key,{}),...input[key]};
    for(const key of ['notifications','panel-library-collapsed','panel-now-collapsed'])if(typeof input[key]==='boolean')values[key]=input[key];
    for(const key of ['panel-library-width','panel-now-width'])if(Number.isFinite(input[key]))values[key]=Math.max(0,Math.min(1000,input[key]));
    for(const key of window.spicifyStudioPreferences.keys){
      if(!Object.hasOwn(input,key)||localStorage.getItem(storagePrefix+key)!==null)continue;
      const valid=window.spicifyStudioPreferences.validate(key,input[key]);
      if(valid!==undefined)values[key]=valid;
    }
    const position=input.position;
    if(typeof position?.id==='string'&&Number.isFinite(position.seconds))values.position={id:position.id,seconds:Math.max(0,position.seconds)};
    const changes=Object.entries(values).map(([key,value])=>[storagePrefix+key,JSON.stringify(value)]);
    if(['fr','en'].includes(data.language))changes.push(['ma-musique-language',data.language]);
    const old=changes.map(([key])=>[key,localStorage.getItem(key)]);
    try{for(const [key,value] of changes)localStorage.setItem(key,value);}
    catch{
      for(const [key,value] of old)try{if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value);}catch{}
      throw Error('Le navigateur ne peut pas enregistrer cette sauvegarde.');
    }
    // Refresh in-memory state before normal playback event handlers can write older values back.
    restoringProfile=true;
    location.reload();
  }
  window.spicifyBackup={download,restore,readJson,saveJson};
  const slot=document.querySelector('.profile-backup-slot');
  if(slot){
    const exportButton=element('button','','Sauvegarder mon profil');exportButton.type='button';
    exportButton.onclick=()=>download().catch(error=>notice(error.message));
    const label=element('label','library-file-action','Restaurer mon profil');
    const importInput=element('input','','');importInput.type='file';importInput.accept='.json,application/json';importInput.className='visually-hidden';
    importInput.onchange=async()=>{
      const file=importInput.files[0];importInput.value='';
      if(!file||!confirm('Fusionner cette sauvegarde avec tes données actuelles ?'))return;
      try{await restore(file);}catch(error){notice(error.message);}
    };
    label.append(importInput);slot.append(exportButton,label);
  }
})();
