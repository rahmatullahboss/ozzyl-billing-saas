/**
 * Cash Refund Executor credential gate.
 * Default --check is READ ONLY. --apply requires explicit release authorization.
 * Never exposes passwords in CLI arguments or stdout; SQL goes through stdin.
 * --qa-container=<name> is accepted ONLY for an A00 network-none isolated
 * PostgreSQL 18 restore whose name starts with ozzyl-a00-039-restore-.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {cashRefundExecutorProvisionAuthorization} from './executor-release-gate.mjs';
const argv=process.argv.slice(2);
const action=argv.includes('--apply')?'apply':'check';
assert.ok(argv.every(x=>x==='--apply'||x==='--check'||x.startsWith('--qa-container=')),
 'unexpected argument');
const qArg=argv.find(x=>x.startsWith('--qa-container='));
const qa=!!qArg;
const container=qa?qArg.split('=').slice(1).join('='):'ozzyl-billing-postgres-1';
if(qa){
 assert.equal(process.env.OZZYL_A00_EXECUTOR_QA,'1');
 assert.match(container,/^ozzyl-a00-039-restore-[a-f0-9]{12}$/);
}else{
 assert.equal(process.env.BILLING_COMPOSE_PROJECT,'ozzyl-billing');
}
function call(args,{input}={}){
 const r=spawnSync('docker',args,{encoding:'utf8',input,timeout:20000,maxBuffer:512*1024});
 if(r.error||r.status!==0)throw Error('Docker executor gate command failed, code='+r.status);
 return (r.stdout??'').trim();
}
if(qa){
 assert.equal(call(['inspect','-f','{{.HostConfig.NetworkMode}}',container]),'none',
  'must use a network-disconnected QA container');
}else{
 assert.equal(call(['inspect','-f','{{ index .Config.Labels "com.docker.compose.project" }}',container]),
  'ozzyl-billing','unexpected production project');
}
function query(sql){
 return call(['exec','-i',container,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
  '-X','-A','-t','-v','ON_ERROR_STOP=1'],{input:sql});
}
const required=createHash('sha256').update(
 await readFile(new URL('../sql/038_physical_cash_refund_evidence.sql',import.meta.url))).digest('hex');
const observed=query("BEGIN READ ONLY; SELECT checksum FROM schema_migrations "+
 "WHERE filename='038_physical_cash_refund_evidence.sql'; ROLLBACK;");
const recorded=observed.split(/\r?\n/).find(x=>/^[a-f0-9]{64}$/.test(x))??null;
if(recorded===null){
 console.log(JSON.stringify({status:'HOLD_038_NOT_APPLIED',target:qa?'isolated-qa':'running-production',
  executorProvisioned:false,changedDatabase:false}));
 process.exit(0);
}
assert.equal(recorded,required,'038 stored checksum mismatch; no privilege changes allowed');
const group=query("SELECT rolcanlogin::text||'|'||rolsuper::text||'|'||"+
 "rolbypassrls::text||'|'||rolcreaterole::text FROM pg_roles "+
 "WHERE rolname='ozzyl_cash_refund_executor'");
assert.equal(group,'false|false|false|false','executor group role is unsafe');
const deny=query("SELECT pg_has_role('ozzyl_app','ozzyl_cash_refund_executor','MEMBER')::text");
assert.equal(deny,'false','generic ozzyl_app must not be a cash executor member');
function getLogin(){
 return query("SELECT rolcanlogin::text||'|'||rolsuper::text||'|'||"+
  "rolbypassrls::text||'|'||rolcreaterole::text FROM pg_roles "+
  "WHERE rolname='ozzyl_cash_refund_login'");
}
const before=getLogin();
if(action==='check'){
 let member=false;
 if(before){
  assert.equal(before,'true|false|false|false','existing login role is unsafe');
  member=query("SELECT pg_has_role('ozzyl_cash_refund_login','ozzyl_cash_refund_executor','USAGE')::text")==='true';
 }
 console.log(JSON.stringify({status:before&&member?'LOGIN_READY':'HOLD_EXECUTOR_NOT_PROVISIONED',
  target:qa?'isolated-qa':'running-production',migration038ChecksumMatch:true,
  groupNoLogin:true,loginExists:!!before,loginValid:!!before&&member,
  genericAppMember:false,changedDatabase:false}));
 process.exit(0);
}
assert.equal(before,'','never overwrite or rotate an existing payout login silently');
const secret=process.env.BILLING_CASH_REFUND_PASSWORD;
assert.match(secret??'',/^[A-Za-z0-9_-]{40,128}$/,'unique base64url executor password required');
if(qa){
 assert.equal(process.env.OZZYL_CASH_REFUND_PROVISION,'APPLY_QA');
}else{
 // Hardware-specific UAT is owner-managed separately, not claimed as PASS.
 const authorization=cashRefundExecutorProvisionAuthorization(process.env);
 assert.equal(authorization.allowed,true,
   'Software-only or full release authorization is missing');
}
const statements=[
 'BEGIN;',
 // Fail closed if role grouping changed after initial preflight.
 "DO $guard$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_cash_refund_executor' "+
  "AND NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole) "+
  "OR pg_has_role('ozzyl_app','ozzyl_cash_refund_executor','MEMBER') "+
  "THEN RAISE EXCEPTION 'Unsafe executor role' USING ERRCODE='42501'; END IF; END $guard$;",
 "CREATE ROLE ozzyl_cash_refund_login LOGIN INHERIT NOSUPERUSER NOCREATEDB "+
  "NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '"+secret+"';",
 'GRANT ozzyl_cash_refund_executor TO ozzyl_cash_refund_login;',
 'COMMIT;'
];
query(statements.join('\n'));
const after=getLogin();
assert.equal(after,'true|false|false|false','executor LOGIN role unsafe');
assert.equal(query("SELECT pg_has_role('ozzyl_cash_refund_login','ozzyl_cash_refund_executor','USAGE')::text"),
 'true','dedicated login has no executor membership');
assert.equal(query("SELECT pg_has_role('ozzyl_app','ozzyl_cash_refund_login','MEMBER')::text"),
 'false','app must not inherit payout login');
console.log(JSON.stringify({status:'PROVISIONED_LEAST_PRIVILEGE_LOGIN',
 target:qa?'isolated-qa':'running-production',loginRole:'ozzyl_cash_refund_login',
 noSuperuser:true,noBypassRls:true,noCreateRole:true,genericAppExcluded:true,
 changedDatabase:true,requiresServerOnlyUrl:true}));
