const assert = require('node:assert/strict');
const {once} = require('node:events');
const path = require('node:path');
const test = require('node:test');
const paths = [path.join(__dirname, '../server')];
const express = require(require.resolve('express',{paths}));
const Database = require(require.resolve('better-sqlite3',{paths}));
const mount = require('../server/src/connect');

test('Social profiles are private by default and relationships require consent', async () => {
  process.env.SPICIFY_REGISTRATION_MODE='open';
  const db=new Database(':memory:');
  const app=express();
  const catalogTrack={id:'public-track',title:'Catalogue',artist:'Artiste',album:'Album'};
  mount(app,express,{db,publicMode:false,publicTracks:async()=>[catalogTrack]});
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const post=async(route,body={},token)=>{
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/connect/'+route,{
      method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
      body:JSON.stringify(body)
    });
    return {status:response.status,data:await response.json()};
  };
  const register=async username=>(await post('register',{username,password:'A long fixture password 123!'})).data.token;
  const action=(token,handle,action)=>post('social/relationship',{handle,action},token);
  const find=(token,handle)=>post('social/find',{handle},token);
  try{
    const alice=await register('alice-test');
    const bob=await register('bob-test');
    const outsider=await register('outside-test');
    assert.ok(alice&&bob&&outsider);
    assert.equal((await post('social/me')).status,401);
    assert.equal((await find(alice,'bob-test')).status,404);
    assert.equal((await action(alice,'bob-test','request')).status,404);
    const card={bio:'Piano et jazz',color:'#aabbcc',discoverable:true};
    assert.equal((await post('social/profile',{...card,color:'red'},bob)).status,400);
    assert.equal((await post('social/profile',{...card,avatar:'data:image/png;base64,AAAA'},bob)).status,400);
    assert.equal((await post('social/profile',card,bob)).status,200);
    const discover=(await find(alice,'bob-test')).data.profile;
    assert.deepEqual(discover,{handle:'bob-test',name:'bob-test'});
    const requests=await Promise.all([action(alice,'bob-test','request'),action(alice,'bob-test','request')]);
    assert.deepEqual(requests.map(item=>item.status).sort(),[200,409]);
    assert.equal((await action(alice,'bob-test','accept')).status,409);
    assert.equal((await action(outsider,'bob-test','accept')).status,409);
    assert.equal((await post('social/me',{},bob)).data.relationships[0].state,'incoming');
    assert.equal((await action(bob,'alice-test','accept')).status,200);
    const friend=(await find(alice,'bob-test')).data.profile;
    assert.deepEqual(friend,{handle:'bob-test',name:'bob-test',bio:card.bio,color:card.color});
    assert.deepEqual((await find(outsider,'bob-test')).data.profile,discover);
    const avatar='data:image/jpeg;base64,/9j/AAAA';
    await post('social/profile',{...card,avatar},bob);
    assert.equal((await find(alice,'bob-test')).data.profile.avatar,avatar);
    assert.equal((await find(outsider,'bob-test')).data.profile.avatar,undefined);
    assert.equal((await post('social/me',{},alice)).data.relationships[0].avatar,undefined);
    const play=id=>post('sync',{revision:-1,playback:{track:{id,title:'Private client title'},paused:false,queue:[]}},bob);
    const activity=async()=>(await post('social/me',{},alice)).data.relationships[0].activity;
    await play('public-track');
    assert.equal(await activity(),undefined);
    await post('social/profile',{...card,shareActivity:true},bob);
    assert.deepEqual(await activity(),catalogTrack);
    assert.equal((await find(outsider,'bob-test')).data.profile.activity,undefined);
    await play('private-track');
    assert.equal(await activity(),undefined);
    await play('public-track');
    await post('social/profile',{...card,shareActivity:true,privateSession:true},bob);
    assert.equal(await activity(),undefined);
    assert.equal((await action(bob,'alice-test','block')).status,200);
    assert.equal((await find(alice,'bob-test')).status,404);
    assert.equal((await action(alice,'bob-test','request')).status,404);
    assert.deepEqual((await post('social/me',{},alice)).data.relationships,[]);
    assert.equal((await post('social/me',{},bob)).data.relationships[0].state,'blocked');
    assert.equal((await action(bob,'alice-test','unblock')).status,200);
    assert.equal((await action(alice,'bob-test','request')).status,200);
    const deletion=await post('account-delete',{password:'A long fixture password 123!',confirmation:'bob-test'},bob);
    assert.equal(deletion.status,200);
    assert.deepEqual((await post('social/me',{},alice)).data.relationships,[]);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM spicify_social_pairs').get().count,0);
  }finally{
    await new Promise(resolve=>server.close(resolve));
    db.close();
  }
});
