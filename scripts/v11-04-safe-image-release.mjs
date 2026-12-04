/**
 * V11-04 image-only release of reviewed source. Existing production Compose
 * configuration is authoritative. Never prints environment values or tokens.
 * Dry run by default; --deploy requires explicit operator flag and pcare host.
 */
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {hostname} from 'node:os';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';

const base=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const proposed='ozzyl-billing:v11-04-a71beaf-20261204';
const expectedSha='a71beafddd7ac34dc9e98c300dfcd1e6c8256534';
const override=base+'/ops/releases/v11-04-a71beaf.image.yml';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const mode=process.argv[2]??'--dry-run';
assert.ok(mode==='--dry-run'||mode==='--deploy','Unsupported release mode');
assert.equal(hostname(),'pcare','Authorized host required');
assert.ok(!process.env.GITHUB_ACTIONS&&!process.env.CODESPACES,'No remote CI releases');
if(mode==='--deploy')assert.equal(process.env.OZZYL_V11_04_DEPLOY,'YES','Explicit deploy flag required');
let derivedEnv=process.env;
function cmd(args,timeout=60000){
  const result=spawnSync('docker',args,{cwd:base,env:derivedEnv,encoding:'utf8',timeout,maxBuffer:5*1024*1024});
  if(result.status!==0||result.error)throw Error('Docker '+args[0]+' failed ('+String(result.error?.code??result.status)+')');
  return result.stdout.trim();
}
function inspect(){
  return JSON.parse(cmd(['inspect','ozzyl-billing-app-1']))[0];
}
const live=inspect();
const previousImage=live.Config.Image;
const currentProject=live.Config.Labels?.['com.docker.compose.project'];
const paths=(live.Config.Labels?.['com.docker.compose.project.config_files']??'').split(',');
assert.equal(currentProject,'ozzyl-billing');
assert.ok(paths.length>=8,'Existing multi-overlay release contract missing');
assert.ok(paths.every(p=>p.startsWith('/data/pos/')||p.startsWith('/opt/ozzyl-pos/releases/')));
assert.ok(paths.every(existsSync)&&existsSync(envFile)&&existsSync(override));
const currentVars=Object.fromEntries(live.Config.Env.map(kv=>{
  const i=kv.indexOf('=');return [kv.slice(0,i),kv.slice(i+1)];
}));
derivedEnv={...process.env};
for(const [name,value] of Object.entries(currentVars)){
  derivedEnv[name]=value;
  derivedEnv['BILLING_'+name]=value;
}
derivedEnv.BILLING_PUBLIC_ORIGIN=currentVars.APP_ORIGIN;
const args=['compose','--env-file',envFile,...paths.flatMap(p=>['-f',p])];
const old=JSON.parse(cmd([...args,'config','--format','json']));
const proposedArgs=['compose','--env-file',envFile,...paths.flatMap(p=>['-f',p]),'-f',override];
const next=JSON.parse(cmd([...proposedArgs,'config','--format','json']));
assert.equal(old.name,currentProject);
assert.equal(old.services.app.image,previousImage,'Running app does not match effective Compose image');
assert.equal(next.services.app.image,proposed);
const expected=structuredClone(old);expected.services.app.image=proposed;
assert.deepEqual(next,expected,'Release would alter more than app image');
const envExpected=old.services.app.environment??{};
const drift=Object.entries(envExpected).filter(([k,v])=>String(currentVars[k]??'')!==String(v??''));
assert.equal(drift.length,0,'Current app environment differs from production Compose');
const target=JSON.parse(cmd(['image','inspect',proposed]))[0];
assert.equal(target.Config.Labels?.['org.opencontainers.image.revision'],expectedSha);
const previous=JSON.parse(cmd(['image','inspect',previousImage]))[0];
assert.equal(previous.Id,live.Image,'Rollback image must still exist locally');
assert.equal(live.State.Health?.Status,'healthy','Current app health must pass preflight');
const pg=JSON.parse(cmd(['inspect','ozzyl-billing-postgres-1']))[0];
assert.equal(pg.State.Health?.Status,'healthy','PostgreSQL health must pass preflight');

async function ready(){
  const controller=new AbortController();
  const delay=setTimeout(()=>controller.abort(),2000);
  try{const response=await fetch('http://127.0.0.1:18788/api/ready',{signal:controller.signal});return response.ok;}
  catch{return false;}
  finally{clearTimeout(delay);}
}
assert.ok(await ready(),'Original API not ready; release blocked');
let altered=false;
let rolledBack=false;
if(mode==='--deploy'){
  try{
    altered=true;
    cmd([...proposedArgs,'up','-d','--no-deps','--no-build','app'],95000);
    let health=false;
    for(let i=0;i<45;i++){
      const updated=inspect();
      if(updated.Config.Image===proposed&&updated.State.Health?.Status==='healthy'&&await ready()){
        health=true;break;
      }
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    assert.ok(health,'New app failed live readiness');
    const after=inspect();
    assert.equal(after.Config.Image,proposed);
    assert.equal(after.Config.Labels?.['com.docker.compose.project'],'ozzyl-billing');
    assert.equal(JSON.parse(cmd(['inspect','ozzyl-billing-postgres-1']))[0].Id,pg.Id,'Postgres restarted unexpectedly');
    console.log(JSON.stringify({status:'V11_04_IMAGE_ONLY_RELEASE_PASS',sourceSha:expectedSha,
      previousImage,newImage:proposed,appHealthy:true,otherComposeFieldsUnchanged:true,
      postgresContainerUnchanged:true,migrationRun:false,changedProduction:true}));
  }catch(error){
    if(altered){
      try{
        cmd([...args,'up','-d','--no-deps','--no-build','app'],95000);
        for(let i=0;i<40;i++){
          if(inspect().Config.Image===previousImage&&inspect().State.Health?.Status==='healthy'&&await ready()){
            rolledBack=true;break;
          }
          await new Promise(resolve=>setTimeout(resolve,1000));
        }
      }catch{/** report hold; do not conceal rollback failure */}
    }
    console.error(JSON.stringify({status:'V11_04_RELEASE_HOLD',reason:String(error.message).slice(0,250),
      rollbackHealthy:rolledBack}));
    process.exitCode=1;
  }
}else{
  console.log(JSON.stringify({status:'V11_04_IMAGE_ONLY_DRY_RUN_PASS',sourceSha:expectedSha,
    previousImage,newImage:proposed,existingOverlays:paths.length,
    environmentParity:true,otherComposeFieldsUnchanged:true,postgresHealthy:true,
    productionModified:false}));
}
