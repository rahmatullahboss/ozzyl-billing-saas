import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
import {auditInstalled} from '../scripts/mig-p0-audit-installed-readonly.mjs';

const env=Object.freeze({
  MIG_P0_INSPECTION_APPROVED:'1', MIG_P0_INSTALLATION_ID:'synthetic-qa-01',
  MIG_P0_EXPECTED_HOST:'unit.invalid', MIG_P0_EXPECTED_DATABASE:'unit',
  MIG_P0_READONLY_URL:'postgres://auditor:synthetic_only@unit.invalid:5432/unit',
  MIG_P0_EXPECTED_USERNAME:'auditor'
});
async function rows(count=72) {
  return Promise.all(MIGRATION_FILES.slice(0,count).map(async filename=>({
    filename,checksum:createHash('sha256').update(
      await readFile(new URL('../sql/'+filename,import.meta.url))
    ).digest('hex'),applied_at:'2026-11-18T00:00:00Z',baselined:false
  })));
}
function fakeClient(installed,opts={}) {
  const statements=[];
  const client=class {
    constructor(){statements.push('CREATE_CLIENT');}
    async connect(){statements.push('CONNECT');}
    async end(){statements.push('END');}
    async query(sql) {
      statements.push(sql);
      if(sql.startsWith('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY'))return{rows:[]};
      if(sql==='SHOW transaction_read_only')return{rows:[{transaction_read_only:opts.readonly??'on'}]};
      if(sql.includes('current_database() AS database'))return{rows:[{database:'unit',actor:'auditor',server_version_num:180000}]};
      if(sql.includes('FROM pg_roles WHERE rolname=current_user'))
        return{rows:[{rolsuper:opts.superuser??false,rolbypassrls:false,rolcreaterole:false,rolcreatedb:false}]};
      if(sql.includes("to_regclass('public.schema_migrations')"))return{rows:[{present:opts.tablePresent??true}]};
      if(sql.includes('FROM public.schema_migrations ORDER BY applied_at,filename'))return{rows:installed};
      if(sql.includes('FROM pg_class c JOIN pg_namespace n'))return{rows:[
        {relname:'invoices',relrowsecurity:true,relforcerowsecurity:true},
        {relname:'schema_migrations',relrowsecurity:false,relforcerowsecurity:false}
      ]};
      if(sql==='ROLLBACK')return{rows:[]};
      throw Error('UNEXPECTED_SQL_IN_READONLY_AUDIT');
    }
  };
  return {client,statements};
}
function assertReadOnly(statements){
  assert.ok(statements.some(s=>s.includes('READ ONLY')));
  assert.ok(statements.includes('ROLLBACK'));
  assert.ok(!statements.some(s=>/\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|CREATE TABLE|GRANT|COMMIT|TRUNCATE)\b/i.test(s)));
}

test('MIG-P0 requires explicit per-installation authority before any DB connection',async()=>{
  const {client,statements}=fakeClient([]);
  await assert.rejects(auditInstalled({env:{},Client:client}),/OPERATOR_READONLY_APPROVAL_REQUIRED/);
  await assert.rejects(auditInstalled({env:{...env,MIG_P0_EXPECTED_HOST:'other.invalid'},Client:client}),
    /TARGET_IDENTITY_FENCE_MISMATCH/);
  assert.deepEqual(statements,[]);
});
test('MIG-P0 validates 72-file historical source hashes but stays release HOLD',async()=>{
  const {client,statements}=fakeClient(await rows());
  const result=await auditInstalled({env,Client:client});
  assert.equal(result.status,'SOURCE_PREFIX_COMPATIBLE_RELEASE_HOLD');
  assert.equal(result.manifest_count,87);
  assert.equal(result.installed_count,72);
  assert.equal(result.verified_checksum_matches,72);
  assert.equal(result.missing.length,15);
  assert.equal(result.original_application_order_certified,false);
  assert.equal(result.production_migration_executed,false);
  assert.equal(result.g16_candidate_admitted,false);
  assert.equal(result.public_rls_force_count,1);
  assertReadOnly(statements);
});
test('MIG-P0 rejects an already-applied old Electronics 087 namespace',async()=>{
  const installed=await rows();
  installed.push({filename:'087_showroom_emi.sql',checksum:'a'.repeat(64),
    applied_at:'2026-11-18T00:00:01Z',baselined:false});
  const {client,statements}=fakeClient(installed);
  const result=await auditInstalled({env,Client:client});
  assert.equal(result.status,'HISTORY_UNVERIFIED_RELEASE_HOLD');
  assert.ok(result.unknown.includes('087_showroom_emi.sql'));
  assert.ok(result.number_collisions.some(c=>c.version===87));
  assertReadOnly(statements);
});
test('MIG-P0 rejects checksum drift and missing middle history',async()=>{
  const installed=await rows();
  installed[4]={...installed[4],checksum:'f'.repeat(64)};
  installed.splice(10,1);
  const {client,statements}=fakeClient(installed);
  const result=await auditInstalled({env,Client:client});
  assert.equal(result.status,'HISTORY_UNVERIFIED_RELEASE_HOLD');
  assert.equal(result.mismatched.length,1);
  assert.match(result.history_guard,/later migration is recorded/i);
  assertReadOnly(statements);
});
test('MIG-P0 denies elevated login and rolls back its read-only transaction',async()=>{
  const {client,statements}=fakeClient(await rows(),{superuser:true});
  await assert.rejects(auditInstalled({env,Client:client}),/PRIVILEGED_AUDIT_LOGIN_REJECTED/);
  assertReadOnly(statements);
});
test('MIG-P0 denies a database that cannot enforce READ ONLY',async()=>{
  const {client,statements}=fakeClient([],{readonly:'off'});
  await assert.rejects(auditInstalled({env,Client:client}),/DATABASE_READONLY_GUARD_FAILED/);
  assertReadOnly(statements);
});
test('MIG-P0 treats missing migration table as unverified, not an empty clean install',async()=>{
  const {client,statements}=fakeClient([],{tablePresent:false});
  const result=await auditInstalled({env,Client:client});
  assert.equal(result.status,'HISTORY_UNVERIFIED_RELEASE_HOLD');
  assert.equal(result.schema_migrations_present,false);
  assertReadOnly(statements);
});
test('MIG-P0 does not certify an existing but empty migration ledger',async()=>{
  const {client,statements}=fakeClient([]);
  const result=await auditInstalled({env,Client:client});
  assert.equal(result.status,'HISTORY_UNVERIFIED_RELEASE_HOLD');
  assert.equal(result.installed_count,0);
  assertReadOnly(statements);
});
