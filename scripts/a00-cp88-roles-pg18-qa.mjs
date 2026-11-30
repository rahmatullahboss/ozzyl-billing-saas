/**
 * A00 restricted recovery-role QA in a one-off, loopback-only PostgreSQL 18.
 * No production connections, archives, credentials, migration or R2 access.
 * Refuses CI/production, labels and destroys its own disposable Docker.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import pg from 'pg';
import {
  restrictedRestoreRoleBootstrapSql,
  verifyRestrictedRestoreRoleEvidence
} from './cp88-restored-role-bootstrap.mjs';

if(process.env.A00_CP88_ROLE_QA!=='YES'||process.env.CI||
   process.env.CI||process.env.CODESPACES||process.env.GITHUB_ACTIONS||process.env.NODE_ENV==='production')
  throw Error('A00_CP88_ROLE_DISPOSABLE_OPT_IN_REQUIRED');
const tag=randomBytes(5).toString('hex');
const name='ozzyl-a00-restore-roles-'+tag;
const db='ozzyl_a00_roles';
const ownerSecret=randomBytes(26).toString('hex');
let started=false,client;
function docker(args){
  const r=spawnSync('docker',args,{encoding:'utf8',timeout:40000});
  if(r.status!==0||r.error)
    throw Error('A00_CP88_ROLE_QA_DOCKER_FAILED_'+(r.error?.code??r.status));
  return r.stdout.trim();
}
try{
  docker(['run','--rm','-d','--pull=never','--name',name,
    '--label','ozzyl.qa=a00-cp88-role','--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=384m',
    '-e','POSTGRES_DB='+db,'-e','POSTGRES_PASSWORD='+ownerSecret,
    'postgres:18']);
  started=true;
  assert.equal(docker(['inspect','-f',
    '{{index .Config.Labels "ozzyl.qa"}}',name]),'a00-cp88-role');
  const match=/^127\.0\.0\.1:(\d+)$/m.exec(docker(['port',name,'5432/tcp']));
  assert.ok(match,'PG18 must bind loopback only');
  for(let i=0;i<70;i++){
    try{
      client=new pg.Client({host:'127.0.0.1',port:Number(match[1]),
        database:db,user:'postgres',password:ownerSecret,
        connectionTimeoutMillis:1000});
      await client.connect();break;
    }catch{
      await client?.end().catch(()=>{});
      client=null;await delay(170);
    }
  }
  assert.ok(client,'Disposable database must be available');
  const version=Number((await client.query('SHOW server_version_num')).rows[0].server_version_num);
  assert.ok(version>=180000&&version<190000);
  await client.query('CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE');
  await client.query(restrictedRestoreRoleBootstrapSql());
  const initial=await verifyRestrictedRestoreRoleEvidence(client);
  assert.equal(initial.verifiedRestrictedNoLoginGroups,6);
  let membershipDenied=false;
  try{
    await client.query('GRANT ozzyl_auth_control_writer TO ozzyl_app');
    await assert.rejects(verifyRestrictedRestoreRoleEvidence(client),
      /RESTORE_GROUP_UNAPPROVED_MEMBERSHIP/);
    membershipDenied=true;
  }finally{
    await client.query('REVOKE ozzyl_auth_control_writer FROM ozzyl_app');
  }
  let loginDenied=false;
  try{
    await client.query('ALTER ROLE ozzyl_coupon_writer LOGIN');
    await assert.rejects(verifyRestrictedRestoreRoleEvidence(client),
      /RESTORE_GROUP_UNSAFE_ATTRIBUTES/);
    loginDenied=true;
  }finally{
    await client.query('ALTER ROLE ozzyl_coupon_writer NOLOGIN');
  }
  const final=await verifyRestrictedRestoreRoleEvidence(client);
  console.log(JSON.stringify({status:'A00_CP88_DISPOSABLE_PG18_ROLES_PASS',
    version:18,roleCount:final.verifiedRestrictedNoLoginGroups,
    privilegedLoginsRestored:false,genericRoleMembershipRejected:membershipDenied,
    unexpectedGroupLoginRejected:loginDenied,
    originalRoleAttributesRestored:true,
    productionMutated:false,archiveRead:false,privateMediaRestored:false,
    releaseApproved:false}));
}finally{
  await client?.end().catch(()=>{});
  if(started)docker(['rm','-f',name]);
}
