const assert = require('node:assert/strict');
const {once} = require('node:events');
const path = require('node:path');
const test = require('node:test');
const paths = [path.join(__dirname, '../server')];
const express = require(require.resolve('express',{paths}));
const Database = require(require.resolve('better-sqlite3',{paths}));
const connect = require('../server/src/connect');

const theme = {
  bg:'#111111', panel:'#222222', raised:'#333333', ink:'#eeeeee', muted:'#aaaaaa',
  accent:'#ccddee', font:'rounded', radius:16, scale:100
};
const desktop = {
  order:['pinned','resume','recent','mixes','discover','recommend'],
  hidden:['recommend'], left:280, right:340
};
const mobile = {...desktop, left:0, right:0, hidden:['recent']};
const visual = {mode:'circle', tint:'#445566', customTint:true, sensitivity:100, fps:15};

test('Studio preferences are validated and isolated by Connect account', async () => {
  process.env.SPICIFY_REGISTRATION_MODE = 'open';
  const db = new Database(':memory:');
  const app = express();
  connect(app, express, {db, publicMode:false});
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  async function post(route, body, token) {
    const response = await fetch('http://127.0.0.1:'+server.address().port+'/api/connect/'+route, {
      method:'POST', headers:{'Content-Type':'application/json', ...(token?{Authorization:'Bearer '+token}:{})},
      body:JSON.stringify(body)
    });
    return {status:response.status, data:await response.json()};
  }
  const sync = (token, preferences, revision = -1) =>
    post('sync', {revision, changes:{preferences}}, token);
  try {
    const identity = {username:'studio-owner', password:'Local Studio test 2026!'};
    const {status, data:{token,deviceId:desktopId}} = await post('register', identity);
    assert.equal(status, 201);
    const {token:second,deviceId:mobileId} = (await post('login', {...identity, deviceName:'Mobile test'})).data;
    const other = (await post('register', {...identity, username:'studio-other'})).data.token;
    const preferences = {
      'studio-active':{value:theme}, 'studio-layout':{value:desktop},
      'studio-layout-mobile':{value:mobile}, 'studio-visualizer':{value:visual},
      'studio-layout-profiles':{value:[{name:'Grand écran', layout:desktop}]},
      'studio-themes':{value:[{name:'Minuit', theme}]}, accent:'#334455'
    };
    const saved = await sync(token, preferences);
    assert.equal(saved.status, 200);
    assert.equal(saved.data.studioPreferences, true);
    assert.deepEqual(saved.data.state.preferences, preferences);
    const received = await sync(second);
    assert.deepEqual(received.data.state.preferences, preferences);
    assert.equal((await sync(second, undefined, received.data.revision)).data.state, null);
    assert.deepEqual((await sync(other)).data.state.preferences, {});
    assert.equal((await sync(undefined, preferences)).status, 401);
    const invalid = await sync(second, {
      'studio-active':{value:{...theme, accent:'red'}},
      'studio-layout':{value:{...desktop, left:2000}},
      'studio-layout-mobile':{value:{...mobile, order:Array(6).fill('resume')}},
      'studio-visualizer':{value:{...visual, fps:600}},
      'studio-themes':{value:Array(25).fill({name:'Test', theme})}
    });
    assert.deepEqual(invalid.data.state.preferences, preferences);
    const reset = await sync(second, {'studio-active':{value:null}});
    assert.deepEqual(reset.data.state.preferences, {...preferences, 'studio-active':{value:null}});

    const track={id:'fixture',title:'Signal de test',duration:60};
    const playback={track,position:12,paused:false,queue:[]};
    const source=await post('sync',{revision:-1,playback},token);
    assert.equal(source.data.activeDevice,desktopId);
    assert.equal((await post('command',{target:mobileId,kind:'transfer'},other)).status,409);
    assert.equal((await post('command',{target:mobileId,kind:'transfer'},token)).status,200);
    const incoming=await sync(second);
    const command=incoming.data.commands.find(item=>item.kind==='transfer');
    assert.equal(command.value.track.id,track.id);
    const transferred=await post('sync',{revision:-1,playback,acks:[{id:command.id,ok:true}]},second);
    assert.equal(transferred.data.activeDevice,mobileId);
    assert.equal(transferred.data.transfer,null);
    assert.equal((await sync(token)).data.commands.at(-1).kind,'pause');
    assert.deepEqual(transferred.data.state.preferences,reset.data.state.preferences);
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
});
