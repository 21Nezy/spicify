const Module=require('node:module'),fs=require('node:fs'),path=require('node:path');
const {Readable}=require('node:stream');
const old=Module._load,root=process.env.MOCK_CLOUD;
const dbFile=path.join(root,'catalog.json');
function records(){return fs.existsSync(dbFile)?JSON.parse(fs.readFileSync(dbFile,'utf8')):{};}
let tail=Promise.resolve();
class Client{
 async query(sql,args=[]){
  if(sql.includes('pg_advisory_xact_lock')){
   const prior=tail;tail=new Promise(resolve=>{this.unlock=resolve;});
   await prior;this.values=records();return {};
  }
  if(sql==='COMMIT'){
   if(fs.existsSync(path.join(root,'fail-commit')))throw Error('fixture commit failure');
   fs.writeFileSync(dbFile,JSON.stringify(this.values));return {};
  }
  if(sql==='BEGIN'||sql==='ROLLBACK'||sql.startsWith('CREATE TABLE'))return {};
  const values=this.values||records();
  if(sql.startsWith('SELECT data')){
   if(process.env.SPICIFY_COUNT_CATALOG==='1'&&!args.length)process.send?.({type:'catalog-read'});
   return {rows:(args.length?[values[args[0]]].filter(Boolean):Object.values(values)).map(data=>({data}))};
  }
  if(sql.startsWith('INSERT INTO')){
   if(fs.existsSync(path.join(root,'fail-db')))throw Error('fixture write failure');
   values[args[0]]=JSON.parse(args[2]);
  }
  if(sql.startsWith('DELETE FROM'))delete values[args[0]];
  return {rows:[]};
 }
 release(){this.unlock?.();}
}
class Pool extends Client{
 on(){}
 async connect(){return new Client();}
}
const Command=kind=>class{constructor(input){this.kind=kind;this.input=input;}};
const aws={
 PutObjectCommand:Command('put'),GetObjectCommand:Command('get'),HeadObjectCommand:Command('get'),DeleteObjectCommand:Command('delete'),ListObjectsV2Command:Command('list'),
 S3Client:class{constructor(config){this.config=config;} async send(command){
  if(command.kind==='list'){
   const {Prefix,MaxKeys,ContinuationToken}=command.input, directory=path.join(root,Prefix);
   const names=fs.existsSync(directory)?fs.readdirSync(directory).sort():[];
   const start=Number(ContinuationToken||0),selected=names.slice(start,start+MaxKeys);
   return {Contents:selected.map(name=>{
    const stat=fs.statSync(path.join(directory,name));
    return {Key:Prefix+name,Size:stat.size,LastModified:stat.mtime};
   }),NextContinuationToken:start+selected.length<names.length?String(start+selected.length):undefined};
  }
  const {Key,Body,Range}=command.input,filename=path.join(root,Key);
  if(command.kind==='put'){
   if(Key.includes('/covers/')&&fs.existsSync(path.join(root,'fail-cover')))throw Error('fixture cover failure');
   fs.mkdirSync(path.dirname(filename),{recursive:true});
   const parts=[];
   if(Buffer.isBuffer(Body))parts.push(Body);else for await(const part of Body)parts.push(part);
   fs.writeFileSync(filename,Buffer.concat(parts));return {};
  }
  if(command.kind==='delete'){fs.unlinkSync(filename);return {};}
  const bytes=fs.readFileSync(filename);
  if(Range){const [,a,b]=Range.match(/bytes=(\d+)-(\d+)/)||[];const start=Number(a),end=Number(b);return {ContentLength:end-start+1,ContentRange:'bytes '+start+'-'+end+'/'+bytes.length,Body:Readable.from(bytes.subarray(start,end+1))};}
  return {ContentLength:bytes.length,Body:Readable.from(bytes)};
 }}
};
Module._load=function(name,...args){if(name==='pg')return {Pool};if(name==='@aws-sdk/client-s3')return aws;
 if(name==='@aws-sdk/s3-request-presigner')return {getSignedUrl:async(client,command,{expiresIn})=>{
  require('node:assert/strict').equal(client.config.forcePathStyle,true);
  return client.config.endpoint+'/'+command.input.Bucket+'/'+command.input.Key+
   '?X-Amz-Signature=synthetic-fixture&X-Amz-Expires='+expiresIn;
 }};return old.call(this,name,...args);};
