const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const express=require(require.resolve('express',{paths:[require('node:path').join(__dirname,'../server')]}));
const Database=require(require.resolve('better-sqlite3',{paths:[require('node:path').join(__dirname,'../server')]}));
const mount=require('../server/src/connect');
const totp=require('../server/src/totp');

function decode32(encoded){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
 let value=0,bits=0;
 const bytes=[];
 for(const letter of encoded){
  value=(value<<5)|alphabet.indexOf(letter);
  bits+=5;
  if(bits>=8){bytes.push((value>>>(bits-8))&255);bits-=8;}
 }
 return Buffer.from(bytes);
}
async function withServer(db,run){
 const app=express();mount(app,express,{db,publicMode:false});
 const server=await new Promise(resolve=>{const target=app.listen(0,'127.0.0.1',()=>resolve(target));});
 try{
  const request=async(route,body={},token)=>{
   const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/connect/'+route,{
    method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)
   });
   return {status:response.status,data:await response.json()};
  };
  await run(request);
 }finally{await new Promise(resolve=>server.close(resolve));}
}
(async()=>{
 const seed=Buffer.from('12345678901234567890');
 assert.equal(totp.codeAt(seed,1,8),'94287082');
 assert.deepEqual(decode32(totp.base32(seed)),seed);
 const key=crypto.randomBytes(32);
 const cipher=totp.seal(key,'account-a',seed);
 assert.deepEqual(totp.open(key,'account-a',cipher),seed);
 assert.throws(()=>totp.open(key,'account-b',cipher));
 process.env.SPICIFY_TOTP_KEY=key.toString('base64url');
 process.env.SPICIFY_REGISTRATION_MODE='open';
 const db=new Database(':memory:');
 const input={username:'test-listener',password:'Password test long 2026!'};
 let recovery,sharedSecret,userId,loginCode;
 try{
  await withServer(db,async api=>{
   const created=await api('register',input);
   assert.equal(created.status,201);
   const token=created.data.token;
   userId=token.split('.')[0];
   const older=(await api('login',input)).data.token;
   assert.equal((await api('account-totp-start',{password:input.password})).status,401);
   assert.equal((await api('account-totp-start',{password:'incorrect'},token)).status,401);
   const setup=await api('account-totp-start',{password:input.password},token);
   assert.equal(setup.status,200);
   assert.match(setup.data.qr,/^data:image\/png;base64,/);
   sharedSecret=decode32(setup.data.secret);
   assert.ok(!db.prepare('SELECT data FROM connect_accounts WHERE id=?').get(userId).data.includes(setup.data.secret));
   assert.equal((await api('account-totp-confirm',{password:input.password,activationCode:'invalid'},token)).status,401);
   const step=Math.floor(Date.now()/30_000);
   const activated=await api('account-totp-confirm',{password:input.password,activationCode:totp.codeAt(sharedSecret,step-1)},token);
   assert.equal(activated.status,200);
   recovery=activated.data.codes;
   assert.equal(new Set(recovery).size,10);
   assert.equal((await api('account',{},older)).status,401);
   assert.equal((await api('account',{},token)).data.profile.mfaEnabled,true);
   const result=await api('login',input);
   assert.equal(result.status,202);
   assert.deepEqual(result.data,{requiresTotp:true});
   const freshStep=Math.floor(Date.now()/30_000);
   loginCode=totp.codeAt(sharedSecret,freshStep);
   assert.equal((await api('login',{...input,securityCode:loginCode})).status,200);
   assert.equal((await api('login',{...input,securityCode:loginCode})).status,401);
   const twice=await Promise.all(recovery.slice(0,2).map(()=>api('login',{...input,securityCode:recovery[0]})));
   assert.deepEqual(twice.map(item=>item.status).sort(),[200,401]);
   assert.equal((await api('account-export',{password:input.password},token)).status,401);
   const exported=await api('account-export',{password:input.password,securityCode:recovery[1]},token);
   assert.equal(exported.status,200);
   const publicData=JSON.stringify(exported.data);
   assert.ok(!publicData.includes(setup.data.secret)&&!publicData.includes(recovery[1])&&!publicData.includes(token));
  });
  await withServer(db,async api=>{
   assert.equal((await api('login',input)).status,202);
   for(let i=0;i<5;i++)await api('login',{...input,securityCode:'invalid'});
   assert.equal((await api('login',{...input,securityCode:recovery[2]})).status,429);
   const row=db.prepare('SELECT data FROM connect_accounts WHERE id=?').get(userId);
   const doc=JSON.parse(row.data);
   doc.mfa.lockedUntil=Date.now()-1;
   db.prepare('UPDATE connect_accounts SET data=? WHERE id=?').run(JSON.stringify(doc),userId);
   const fresh=await api('login',{...input,securityCode:recovery[2]});
   assert.equal(fresh.status,200);
   assert.equal((await api('account-totp-disable',{password:input.password},fresh.data.token)).status,401);
   assert.equal((await api('account-totp-disable',{password:input.password,securityCode:recovery[3]},fresh.data.token)).status,200);
   assert.equal((await api('account',{},fresh.data.token)).data.profile.mfaEnabled,false);
   assert.equal((await api('login',input)).status,200);
  });
 }finally{db.close();}
 console.log('RFC 6238, QR, chiffrement, activation, reprise de session, blocage, usage unique et désactivation vérifiés.');
})().catch(error=>{console.error(error);process.exitCode=1;});
