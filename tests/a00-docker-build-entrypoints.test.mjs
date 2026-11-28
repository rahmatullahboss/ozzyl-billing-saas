import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';

const root=resolve(new URL('..',import.meta.url).pathname);
const dockerfile=readFileSync(join(root,'Dockerfile.pilot'),'utf8');
const packageJson=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));

test('Docker production image includes every source-owned API bundle entrypoint',()=>{
 const api=packageJson.scripts['build:api'];
 const esbuild=api.split(' --bundle')[0];
 assert.ok(esbuild.startsWith('esbuild '));
 const args=esbuild.slice('esbuild '.length).split(/\s+/);
 for(const arg of args){
  const path=arg.includes('=')?arg.slice(arg.indexOf('=')+1):arg;
  assert.ok(existsSync(join(root,path)),'Required source must exist: '+path);
  if(path.startsWith('src/')){
   assert.match(dockerfile,/^COPY src \.\/src$/m);
  }else{
   assert.ok(dockerfile.includes('COPY '+path+' ./'+path)||
    dockerfile.includes('COPY '+path.split('/')[0]+' ./'+path.split('/')[0]),
    'Missing source-owned API bundle entrypoint from Docker builder: '+path);
  }
 }
});
test('Docker runtime imports the API bundle and preserves nonroot execution',()=>{
 assert.match(dockerfile,/^COPY --from=builder \/app\/dist \.\/dist$/m);
 assert.match(dockerfile,/^USER node$/m);
 assert.match(dockerfile,/^CMD \["node","dist\/server\/server\.js"\]$/m);
});
