/**
 * AUTH064 production credential bootstrap. Never print passwords.
 * Actions: --check (read-only), --prepare (creates NOLOGIN roles and 0600
 * Compose env fragment), --activate (after migrations 060–064, grants each
 * dedicated group and enables LOGIN). Production mutation requires explicit
 * A00 release gate and a fresh paired R2 DB+private-media restore marker.
 *
 * This file is NOT a public user API and must never be imported by Fastify.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
import {readFile,stat,open} from 'node:fs/promises';
import {resolve} from 'node:path';

const root='/data/pos/ozzyl-billing-production';
const envPath=resolve(root,'.env.auth064');
const container='ozzyl-billing-postgres-1';
const loginSpecs=[
  {login:'ozzyl_auth_session_login',group:'ozzyl_auth_session_writer',
    variable:'BILLING_AUTH_SESSION_DATABASE_URL'},
  {login:'ozzyl_auth_control_login',group:'ozzyl_auth_control_writer',
    variable:'BILLING_AUTH_CONTROL_DATABASE_URL'},
  {login:'ozzyl_consent_login',group:'ozzyl_consent_writer',
    variable:'BILLING_CONSENT_WRITER_DATABASE_URL'}
];
const actions=['--check','--prepare','--activate'];
assert.equal(process.argv.length,3,'exactly one action');
const action=process.argv[2];
assert.ok(actions.includes(action),'unsupported AUTH064 action');
assert.equal(process.env.BILLING_COMPOSE_PROJECT,'ozzyl-billing');
assert.notEqual(process.env.NODE_ENV,'test');
const sha=(spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8',timeout:5000}).stdout??'').trim();
assert.match(sha,/^[a-f0-9]{40}$/);
assert.equal(sha,process.env.AUTH064_EXPECTED_SHA,'source SHA lease mismatch');

function runDocker(args,input){
  const r=spawnSync('docker',args,{input,encoding:'utf8',timeout:30000,maxBuffer:512*1024});
  if(r.status!==0||r.error)throw Error('AUTH064_DOCKER_COMMAND_FAILED');
  return r.stdout.trim();
}
assert.equal(runDocker(['inspect','-f',
  '{{index .Config.Labels "com.docker.compose.project"}}',container]),
  'ozzyl-billing','refusing unexpected PostgreSQL container');
const sql=statement=>runDocker(['exec','-i',container,'psql','-X','-A','-t',
  '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing'],statement);
const getDb=()=>sql(`SELECT count(*)::int FROM public.schema_migrations
  WHERE filename='064_membership_row_lock_anchor.sql'`);
const current=Number(getDb());
assert.ok(current===0||current===1,'unexpected migration ledger');
const getStatus=()=>{
  const rows=sql("SELECT rolname,rolcanlogin::int,rolsuper::int,rolbypassrls::int,"+
    "rolcreatedb::int,rolcreaterole::int FROM pg_roles WHERE rolname IN ("+
    loginSpecs.map(x=>"'"+x.login+"'").join(',')+")");
  const state=new Map(rows.split(/\r?\n/).filter(Boolean).map(line=>{
    const [name,...bits]=line.split('|');return [name,bits.map(Number)];
  }));
  for(const [name,bits] of state){
    assert.ok(loginSpecs.some(x=>x.login===name)&&bits.length===5);
    assert.ok(bits.slice(1).every(x=>x===0),'unsafe auth login privileges');
  }
  return state;
};
let roles=getStatus();
async function freshR2PairedBackup(){
  const txt=await readFile(resolve(root,'logs/offsite-backup.log'),'utf8');
  const rx=/OFFSITE BACKUP PASS ozzyl-billing-(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z)-[a-f0-9]{8}\.pgc\.gcm bytes \d+ R2 download checksum MATCH; (?:isolated )?PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects \d+ active metadata references \d+/g;
  const all=[...txt.matchAll(rx)];
  assert.ok(all.length,'fresh paired R2 restore marker missing');
  const timestamp=Date.parse(all.at(-1)[1].replace(/T(\d\d)-(\d\d)-(\d\d)\./,'T$1:$2:$3.'));
  const age=Date.now()-timestamp;
  assert.ok(Number.isFinite(age)&&age>=0&&age<60*60*1000,
    'paired R2 backup/restore is not younger than one hour');
  return true;
}
async function fileState(){
  try{const statInfo=await stat(envPath);
    assert.equal(statInfo.mode&0o777,0o600,'writer credentials must be 0600');
    assert.ok(statInfo.isFile());return true;
  }catch(err){if(err?.code==='ENOENT')return false;throw err;}
}
if(action==='--check'){
  const file=await fileState();
  console.log(JSON.stringify({status:'AUTH064_READ_ONLY_CHECK',sourceSha:sha,
    migration064Applied:current===1,
    separateCredentialsProvisioned:file,
    noLoginRoles:loginSpecs.filter(x=>roles.get(x.login)?.[0]===0).length,
    activeLoginRoles:loginSpecs.filter(x=>roles.get(x.login)?.[0]===1).length,
    productionDatabaseMutated:false}));
  process.exit(0);
}
assert.equal(process.env.AUTH064_OPERATOR_RELEASE,'BACKUP_RESTORE_VERIFIED',
  'explicit release gate missing');
await freshR2PairedBackup();
if(action==='--prepare'){
  assert.equal(current,0,'prepare before migration only');
  assert.equal(roles.size,0,'will not overwrite existing auth LOGIN roles');
  assert.equal(await fileState(),false,'existing credential file must not be replaced');
  const credentials=loginSpecs.map(item=>({...item,
    password:randomBytes(48).toString('base64url')}));
  const rows=credentials.map(item=>
    item.variable+'=postgres://'+item.login+':'+item.password+
      '@postgres:5432/ozzyl_billing').join('\n')+'\n';
  process.umask(0o077);
  const fd=await open(envPath,'wx',0o600);
  try{await fd.writeFile(rows,'utf8');}finally{await fd.close();}
  const input=[
    'BEGIN;',
    ...credentials.map(item=>
      'CREATE ROLE '+item.login+' NOLOGIN INHERIT NOSUPERUSER NOCREATEDB '+
      'NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '+
      "'"+item.password+"';"),
    'COMMIT;'
  ].join('\n');
  sql(input);
  credentials.forEach(item=>{item.password='';});
  roles=getStatus();
  assert.equal(roles.size,3,'three prepared auth roles required');
  assert.ok([...roles.values()].every(x=>x[0]===0),'auth roles enabled prematurely');
  console.log(JSON.stringify({status:'AUTH064_PREPARED_NOLOGIN_ONLY',
    sourceSha:sha,newLoginCount:3,credentialFileMode:'0600',
    publicPrivilegesGranted:false,productionSchemaMutated:false}));
  process.exit(0);
}
assert.equal(action,'--activate');
assert.equal(current,1,'064 migrations must be committed before activation');
assert.equal(await fileState(),true,'sealed credential file missing');
assert.equal(roles.size,3,'three prepared login roles required');
assert.ok([...roles.values()].every(x=>x[0]===0),'will not silently re-activate roles');
for(const spec of loginSpecs){
  const grp=sql("SELECT rolcanlogin::int,rolsuper::int,rolbypassrls::int "+
    "FROM pg_roles WHERE rolname='"+spec.group+"'");
  assert.equal(grp,'0|0|0','unsafe auth group');
  assert.equal(sql("SELECT pg_has_role('ozzyl_app','"+spec.group+
    "','MEMBER')::int"),'0','generic POS role must not inherit authority');
}
sql(['BEGIN;',...loginSpecs.flatMap(spec=>[
  'GRANT '+spec.group+' TO '+spec.login+' WITH INHERIT TRUE, SET FALSE;',
  'ALTER ROLE '+spec.login+' LOGIN;'
]),'COMMIT;'].join('\n'));
roles=getStatus();
assert.ok([...roles.values()].every(x=>x[0]===1),'auth credential activation failed');
for(const spec of loginSpecs){
  assert.equal(sql("SELECT pg_has_role('"+spec.login+"','"+spec.group+
    "','USAGE')::int"),'1','restricted writer role not inheritable');
}
console.log(JSON.stringify({status:'AUTH064_WRITERS_ACTIVATED',
  sourceSha:sha,newLoginCount:3,privilegedOwnerSecretInApp:false,
  productionSchemaMutated:false,rolePermissionsActivated:true}));
