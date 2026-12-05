const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {test}=require('node:test');
const root=path.resolve(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');

test('Docker context includes runtime modules and package metadata',()=>{
  const config=read('.dockerignore').trim().split(/\r?\n/);
  assert.ok(config.includes('!server/src/*.js'));
  assert.ok(config.includes('!server/package.json'));
  assert.ok(config.includes('!public-music/.gitkeep'));
  assert.ok(fs.existsSync(path.join(root,'public-music/.gitkeep')));
  assert.ok(!config.includes('!public-music/**'));
  assert.ok(!config.some(line=>line.startsWith('!')&&line.includes('.env')));
  const docker=read('Dockerfile');
  assert.match(docker,/COPY server\/src \.\/src/);
  assert.match(docker,/COPY server\/package\.json \.\/package\.json/);
  assert.match(docker,/USER node/);
  assert.match(docker,/HEALTHCHECK.*\/api\/health/);
  for(const name of fs.readdirSync(path.join(root,'server/src'))){
    for(const [,dependency] of read('server/src/'+name).matchAll(/require\(['"]\.(\/[a-z\d-]+)['"]\)/gi)){
      assert.ok(fs.existsSync(path.join(root,'server/src',dependency.slice(1)+'.js')),name+' requires missing '+dependency);
    }
  }
});
