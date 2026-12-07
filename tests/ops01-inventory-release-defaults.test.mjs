import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

// Read-only synthetic config rendering. Never load the live .env or start services.
const cleanEnv={PATH:process.env.PATH,HOME:process.env.HOME};
const fake={RESEND_API_KEY:'synthetic-not-a-real-key',RESEND_FROM:'QA <qa@example.invalid>',
 BILLING_DB_OWNER_PASSWORD:'qa-owner',BILLING_DB_APP_PASSWORD:'qa-app',
 BILLING_PUBLIC_ORIGIN:'https://qa.example.invalid',BILLING_TUNNEL_CREDENTIAL_FILE:'/tmp/qa-no-file.json',
 BILLING_AUTH_SESSION_DATABASE_URL:'postgres://qa:qa@postgres/qa',
 BILLING_AUTH_CONTROL_DATABASE_URL:'postgres://qa:qa@postgres/qa',
 BILLING_CONSENT_WRITER_DATABASE_URL:'postgres://qa:qa@postgres/qa',
 PILOT_DB_OWNER_PASSWORD:'qa-owner',PILOT_DB_APP_PASSWORD:'qa-app',
 PILOT_APP_ORIGIN:'https://qa.example.invalid'};
const run=(command,args,env)=>{
 const result=spawnSync(command,args,{env,encoding:'utf8',timeout:25000,maxBuffer:2*1024*1024});
 assert.equal(result.status,0,'synthetic config resolution failed: '+command);
 return JSON.parse(result.stdout.trim());
};
const keys=['VITE_ENABLE_G07_CYCLE_COUNT','VITE_ENABLE_G08_PRODUCT_VARIANTS'];
for(const [file,prefix] of [['compose.yml','BILLING'],['compose.pilot.yml','PILOT']]){
 test(file+' renders system-wide by default and explicit switches remain effective',()=>{
  const render=extra=>run('docker',['compose','--env-file','/dev/null','-f',file,'--profile','setup','config','--format','json'],{...cleanEnv,...fake,...extra});
  const validate=(cfg,g07,g08,rollout)=>{
   const app=cfg.services.app, m=cfg.services.migrate;
   assert.equal(app.environment.OZZYL_INVENTORY_ROLLOUT,rollout);
   assert.equal(app.environment.ENABLE_G07_CYCLE_COUNT,g07);
   assert.equal(app.environment.ENABLE_G08_PRODUCT_VARIANTS,g08);
   for(const svc of [app,m]){
    assert.equal(svc.build.args[keys[0]],g07);
    assert.equal(svc.build.args[keys[1]],g08);
   }
   assert.equal(app.environment.OZZYL_G07_PILOT_SHOPS,'');
   assert.equal(app.environment.OZZYL_G08_PILOT_SHOPS,'');
   assert.ok(!Object.hasOwn(app.environment,'DATABASE_OWNER_URL'));
  };
  const defaults=render({});
  validate(defaults,'true','true','ALL_SHOPS');
  const writer='postgres://qa-writer:synthetic@postgres/qa';
  const explicit=render({[prefix+'_G07_CYCLE_COUNT_ENABLED']:'false',
   [prefix+'_INVENTORY_ROLLOUT']:'BOUNDED',[prefix+'_COMMERCE_CAPABILITY_DATABASE_URL']:writer});
  validate(explicit,'false','true','BOUNDED');
  assert.equal(explicit.services.app.environment.COMMERCE_CAPABILITY_DATABASE_URL,writer);
  const independent=render({[prefix+'_G08_PRODUCT_VARIANTS_ENABLED']:'false'});
  validate(independent,'true','false','ALL_SHOPS');
 });
}
test('actual Vite build config defaults ON for standard web/Capacitor builds; explicit false is respected',()=>{
 const resolve=extra=>run(process.execPath,['--input-type=module','-e',
  "import {resolveConfig} from 'vite'; const c=await resolveConfig({},'build','production'); console.log(JSON.stringify(c.define));"],{...cleanEnv,...extra});
 const read=c=>keys.map(k=>JSON.parse(c['import.meta.env.'+k]));
 assert.deepEqual(read(resolve({})),['true','true']);
 assert.deepEqual(read(resolve({[keys[0]]:'false'})),['false','true']);
 assert.deepEqual(read(resolve({[keys[1]]:'false'})),['true','false']);
});
