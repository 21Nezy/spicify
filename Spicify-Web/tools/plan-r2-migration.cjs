const fs=require('node:fs/promises');
const {createReadStream}=require('node:fs');
const {createHash}=require('node:crypto');
const path=require('node:path');

async function main(){
 const [cataloguePath,sourcePath]=process.argv.slice(2);
 if(!cataloguePath||!sourcePath)throw Error('Usage: node tools/plan-r2-migration.cjs catalogue.json dossier-audio');
 const catalogue=JSON.parse(await fs.readFile(cataloguePath,'utf8'));
 if(!Array.isArray(catalogue))throw Error('Le catalogue doit être la liste JSON renvoyée par /api/tracks.');
 const root=await fs.realpath(sourcePath);
 const tracks=catalogue.filter(track=>track?.local===false&&track.managed!==true);
 const wanted=new Set(tracks.map(track=>track.filename));
 const candidates=new Map();
 async function scan(folder){
  for(const entry of await fs.readdir(folder,{withFileTypes:true})){
   const file=path.join(folder,entry.name);
   if(entry.isDirectory()&&!['_spicify-quality','_spicify-managed'].includes(entry.name))await scan(file);
   if(entry.isFile()&&wanted.has(entry.name)){
    const stat=await fs.stat(file);
    const files=candidates.get(entry.name)||[];
    files.push({file,size:stat.size});
    candidates.set(entry.name,files);
   }
  }
 }
 await scan(root);
 const digests=new Map();
 const seen=new Set();
 const ready=[],needsReview=[];
 for(const track of tracks){
  const {id,filename,size}=track;
  if(!/^[a-f0-9]{24}$/i.test(id||'')||seen.has(id)||!Number.isSafeInteger(size)||size<=0){
   needsReview.push({id,filename,reason:'invalid-or-duplicate-catalogue-entry'});
   continue;
  }
  seen.add(id);
  const matching=(candidates.get(filename)||[]).filter(file=>file.size===size);
  if(matching.length!==1){
   needsReview.push({id,filename,reason:matching.length?'ambiguous':'missing-or-size-mismatch'});
   continue;
  }
  const real=await fs.realpath(matching[0].file);
  const relative=path.relative(root,real);
  if(relative.startsWith('..'+path.sep)||relative==='..'||path.isAbsolute(relative)){
   needsReview.push({id,filename,reason:'outside-library'});continue;
  }
  const hash=createHash('sha256');
  let bytes=0;
  for await(const chunk of createReadStream(real)){hash.update(chunk);bytes+=chunk.length;}
  if(bytes!==size){needsReview.push({id,filename,reason:'size-changed-during-read'});continue;}
  const sha256=hash.digest('hex');
  const ids=digests.get(sha256)||[];
  ids.push(id);digests.set(sha256,ids);
  ready.push({id,file:relative,size,sha256,proposedObject:'spicify/audio/'+id+path.extname(filename).toLowerCase(),
   metadata:{title:track.title,artist:track.artist,album:track.album,albumArtist:track.albumArtist,guestArtists:track.guestArtists,
    genre:track.genre,year:track.year,trackNumber:track.trackNumber,discNumber:track.discNumber,
    duration:track.duration,bpm:track.bpm,musicalKey:track.musicalKey,addedAt:track.addedAt,artwork:track.artwork}});
 }
 console.log(JSON.stringify({version:1,total:tracks.length,ready,needsReview,
  duplicateContent:[...digests].filter(([,ids])=>ids.length>1).map(([sha256,ids])=>({sha256,ids}))},null,2));
 if(needsReview.length)process.exitCode=2;
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
