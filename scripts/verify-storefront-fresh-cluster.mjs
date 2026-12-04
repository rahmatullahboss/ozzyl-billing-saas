import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import pg from 'pg';
import assert from 'node:assert/strict';
if(process.env.NODE_ENV==='production')throw Error('LOCAL_QA_ONLY');
const name='ozzyl-storefront-publish-fresh-qa';
const owner=randomBytes(24).toString('hex'),app=randomBytes(24).toString('hex');
let started=false;
function docker(args,env=process.env){
  const r=spawnSync('docker',args,{env,encoding:'utf8',timeout:30000});
  if(r.status!==0)throw Error('DOCKER_QA_COMMAND_FAILED: '+args[0]);
  return r.stdout.trim();
}
try{
  docker(['run','--detach','--rm','--pull=never','--name',name,'--label','ozzyl.qa=storefront-publication-disposable','-p','127.0.0.1:55998:5432','--tmpfs','/var/lib/postgresql:rw,size=1536m','-e','POSTGRES_USER=ozzyl_owner','-e','POSTGRES_PASSWORD','postgres:18-alpine'],{...process.env,POSTGRES_PASSWORD:owner});
  started=true;
  const ownerUrl='postgres://ozzyl_owner:'+owner+'@127.0.0.1:55998/postgres';
  const appUrl='postgres://ozzyl_app:'+app+'@127.0.0.1:55998/postgres';
  let ready=false;
  for(let i=0;i<60;i++){
    const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:750});
    try{await c.connect();const r=await c.query('SHOW server_version_num');assert.equal(Math.floor(Number(r.rows[0].server_version_num)/10000),18);ready=true;break;}
    catch{}finally{await c.end().catch(()=>{});}
    await new Promise(r=>setTimeout(r,250));
  }
  if(!ready)throw Error('FRESH_CLUSTER_NOT_READY');
  const result=spawnSync(process.execPath,['--import','tsx','scripts/verify-storefront-disposable-qa.ts'],{env:{...process.env,NODE_ENV:'test',OZZYL_STOREFRONT_FRESH_CLUSTER:'YES',DATABASE_URL:appUrl,DATABASE_OWNER_URL:ownerUrl,DATABASE_APP_PASSWORD:app},stdio:'inherit',timeout:105000});
  if(result.status!==0)throw Error('FRESH_STOREFRONT_QA_FAILED');
}finally{if(started)docker(['stop',name]);}
