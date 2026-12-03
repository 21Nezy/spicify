const crypto=require('node:crypto');

const stepMillis=30_000;
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(bytes){
 let bits=0,value=0,output='';
 for(const byte of bytes){
  value=(value<<8)|byte;
  bits+=8;
  while(bits>=5){output+=alphabet[(value>>>(bits-5))&31];bits-=5;}
 }
 if(bits)output+=alphabet[(value<<(5-bits))&31];
 return output;
}
function configKey(encoded){
 if(typeof encoded!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(encoded))return null;
 const key=Buffer.from(encoded,'base64url');
 return key.length===32&&key.toString('base64url')===encoded?key:null;
}
function seal(key,id,secret){
 const iv=crypto.randomBytes(12);
 const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
 cipher.setAAD(Buffer.from('spicify-totp-v1:'+id));
 const body=Buffer.concat([cipher.update(secret),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),body]).toString('base64url');
}
function open(key,id,payload){
 const data=Buffer.from(payload,'base64url');
 if(data.length!==48)throw Error('Configuration TOTP illisible.');
 const decipher=crypto.createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
 decipher.setAAD(Buffer.from('spicify-totp-v1:'+id));
 decipher.setAuthTag(data.subarray(12,28));
 return Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]);
}
function codeAt(secret,step,digits=6){
 const counter=Buffer.alloc(8);
 counter.writeBigUInt64BE(BigInt(step));
 const hmac=crypto.createHmac('sha1',secret).update(counter).digest();
 const offset=hmac.at(-1)&15;
 return String((hmac.readUInt32BE(offset)&0x7fffffff)%10**digits).padStart(digits,'0');
}
function acceptedStep(secret,input,now,last=-1){
 if(typeof input!=='string'||!/^\d{6}$/.test(input))return null;
 const code=Buffer.from(input);
 const current=Math.floor(now/stepMillis);
 for(const step of [current,current-1,current+1]){
  if(step>=0&&step>last&&crypto.timingSafeEqual(Buffer.from(codeAt(secret,step)),code))return step;
 }
 return null;
}
function recoveryDigest(value){return crypto.createHash('sha256').update('spicify-recovery-v1:'+value).digest('hex');}
function recoveryCodes(){
 const codes=Array.from({length:10},()=>crypto.randomBytes(10).toString('hex').match(/.{5}/g).join('-'));
 return {codes,digests:codes.map(code=>recoveryDigest(code.replaceAll('-','')))};
}
function burnRecovery(digests,input){
 const normalized=typeof input==='string'&&input.length<=32?input.toLowerCase().replace(/[- ]/g,''):'';
 if(!/^[a-f0-9]{20}$/.test(normalized))return false;
 const digest=Buffer.from(recoveryDigest(normalized),'hex');
 const index=digests.findIndex(value=>/^[a-f0-9]{64}$/.test(value)&&crypto.timingSafeEqual(Buffer.from(value,'hex'),digest));
 if(index<0)return false;
 digests.splice(index,1);
 return true;
}
module.exports={base32,configKey,seal,open,codeAt,acceptedStep,recoveryCodes,burnRecovery};
