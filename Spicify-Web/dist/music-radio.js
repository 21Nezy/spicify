((root)=>{
  const normalize=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase();
  const idOf=track=>String(track.id).replace(/^offline-/,'');
  const known=value=>/^(artiste inconnu|unknown artist|album inconnu|unknown album)$/.test(value)?'':value;
  const artistNames=track=>[track.artist,...(Array.isArray(track.artists)?track.artists.map(item=>item?.name||item):[])]
    .map(name=>known(normalize(name))).filter(Boolean);
  const genres=track=>normalize(track.genre).split(/[,;|]/).map(value=>value.trim()).filter(Boolean);
  const album=track=>{
    const name=known(normalize(track.album));
    if(!name)return '';
    return track.albumId||name+'|'+normalize(track.albumArtist||track.artist);
  };
  const tempo=value=>Number.isFinite(Number(value))&&Number(value)>=35&&Number(value)<=300?Number(value):0;
  function acousticFit(first,second){
    if(!first||!second||!Number.isFinite(first.centroid)||!Number.isFinite(second.centroid)||
      first.centroid<=0||second.centroid<=0||!Number.isFinite(first.lufs)||!Number.isFinite(second.lufs))return 0;
    const difference=Math.abs(Math.log2(first.centroid/second.centroid))*.6+Math.abs(first.lufs-second.lufs)/24;
    return Math.max(0,1-difference);
  }
  function plan(library,seeds,context={}){
    const targetArtists=new Set(),targetAlbums=new Set(),targetGenres=new Set(),targetTempos=[];
    const excluded=new Set([...seeds.map(idOf),...(context.played||[])]);
    const profiles=seeds.slice(0,40).map(track=>context.analysis?.(track)).filter(Boolean);
    for(const seed of seeds){
      for(const value of artistNames(seed))targetArtists.add(value);
      if(album(seed))targetAlbums.add(album(seed));
      for(const value of genres(seed))targetGenres.add(value);
      const bpm=tempo(context.tempo?.(seed)??seed.bpm);
      if(bpm)targetTempos.push(bpm);
    }
    if(context.genre)targetGenres.add(normalize(context.genre));
    const candidates=new Map();
    for(const track of library){
      const id=idOf(track);
      if(excluded.has(id)||context.exclude?.(track)||context.offline&&!track.local)continue;
      const details=[];
      let relevance=0;
      if(targetAlbums.has(album(track))){details.push('album');relevance+=6;}
      if(artistNames(track).some(name=>targetArtists.has(name))){details.push('artist');relevance+=4;}
      if(genres(track).some(genre=>targetGenres.has(genre))){details.push('genre');relevance+=3;}
      const bpm=tempo(context.tempo?.(track)??track.bpm);
      if(bpm&&targetTempos.some(value=>Math.abs(value-bpm)<=12)){details.push('tempo');relevance+=2;}
      const measured=profiles.length&&context.analysis(track);
      if(measured&&profiles.some(profile=>acousticFit(profile,measured)>=.75)){details.push('acoustic');relevance+=2;}
      if(bpm&&(context.mood==='calm'&&bpm<=95||context.mood==='energy'&&bpm>=125)){
        details.push(context.mood);relevance+=3;
      }
      if(!details.length)continue;
      const preference=context.personal?.(track)||0;
      const score=relevance+Math.min(1,Math.max(-1,preference/8))-(context.recent?.has(id)?2:0);
      if(!candidates.has(id)||candidates.get(id).track.local&&!track.local)candidates.set(id,{track,score,details});
    }
    const sorted=[...candidates.values()].sort((a,b)=>b.score-a.score||String(a.track.id).localeCompare(String(b.track.id)));
    const result=[];
    while(sorted.length&&result.length<(context.limit||40)){
      const last=result.at(-1),lastArtist=last&&artistNames(last.track)[0];
      let index=lastArtist?sorted.findIndex(item=>artistNames(item.track)[0]!==lastArtist&&item.score>=sorted[0].score-2):0;
      if(index<0)index=0;
      result.push(sorted.splice(index,1)[0]);
    }
    return result;
  }
  function facets(library){
    const byGenre=new Map(),byDecade=new Map();
    for(const track of library){
      for(const key of new Set(genres(track))){
        const group=byGenre.get(key)||[];
        group.push(track);byGenre.set(key,group);
      }
      const year=Number(track.year);
      if(Number.isInteger(year)&&year>=1900&&year<=new Date().getFullYear()){
        const key=Math.floor(year/10)*10;
        const group=byDecade.get(key)||[];
        group.push(track);byDecade.set(key,group);
      }
    }
    return {byGenre,byDecade};
  }
  function relatedArtists(groups,anchor){
    const seedTracks=new Set(anchor.tracks.map(idOf));
    const seedGenres=new Set(anchor.tracks.flatMap(genres));
    return groups.filter(group=>group.id!==anchor.id).map(group=>{
      const joint=[...new Set(group.tracks.map(idOf).filter(id=>seedTracks.has(id)))].length;
      const shared=[...new Set(group.tracks.flatMap(genres).filter(genre=>seedGenres.has(genre)))];
      return {group,joint,shared};
    }).filter(item=>item.joint||item.shared.length).sort((a,b)=>
      b.joint-a.joint||b.shared.length-a.shared.length||a.group.name.localeCompare(b.group.name)).slice(0,8);
  }
  const api=Object.freeze({plan,facets,relatedArtists,acousticFit});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.spicifyMusicRadio=api;
})(globalThis);
