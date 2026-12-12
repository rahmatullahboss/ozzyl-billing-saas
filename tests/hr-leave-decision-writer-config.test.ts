import {test} from 'node:test';
import assert from 'node:assert/strict';
import {isIsolatedHrLeaveWriter,isHrLeaveCapabilityError} from '../src/hr/leave-decision-writer.ts';

const db='127.0.0.1:55492/ozzyl_billing';
const app='postgres://ozzyl_app:app_secret@'+db;
const owner='postgres://ozzyl_owner:owner_secret@'+db;
const writer='postgres://dedicated_hr_leave:dedicated_secret@'+db;

test('accepts an independent login on precisely the same database',()=>{
  assert.equal(isIsolatedHrLeaveWriter(app,owner,writer),true);
});
test('rejects generic application and schema owner credentials',()=>{
  assert.equal(isIsolatedHrLeaveWriter(app,owner,app),false);
  assert.equal(isIsolatedHrLeaveWriter(app,owner,owner),false);
  assert.equal(isIsolatedHrLeaveWriter(app,owner,'postgres://ozzyl_app:other_secret@'+db),false);
  assert.equal(isIsolatedHrLeaveWriter(app,owner,'postgres://ozzyl_owner:other_secret@'+db),false);
});
test('rejects password reuse even with a distinct SQL username',()=>{
  assert.equal(isIsolatedHrLeaveWriter(app,owner,'postgres://dedicated_hr_leave:app_secret@'+db),false);
  assert.equal(isIsolatedHrLeaveWriter(app,owner,'postgres://dedicated_hr_leave:owner_secret@'+db),false);
});
test('refuses different host, port, database and scheme',()=>{
  for(const other of [
    'postgres://dedicated_hr_leave:dedicated_secret@127.0.0.2:55492/ozzyl_billing',
    'postgres://dedicated_hr_leave:dedicated_secret@127.0.0.1:55493/ozzyl_billing',
    'postgres://dedicated_hr_leave:dedicated_secret@127.0.0.1:55492/other_db',
    'postgresql://dedicated_hr_leave:dedicated_secret@'+db
  ])assert.equal(isIsolatedHrLeaveWriter(app,owner,other),false);
});
test('does not reuse any other elevated writer login or password',()=>{
  const other='postgres://auth_control:auth_password@'+db;
  assert.equal(isIsolatedHrLeaveWriter(app,owner,writer,[other]),true);
  assert.equal(isIsolatedHrLeaveWriter(app,owner,
    'postgres://auth_control:dedicated_secret@'+db,[other]),false);
  assert.equal(isIsolatedHrLeaveWriter(app,owner,
    'postgres://dedicated_hr_leave:auth_password@'+db,[other]),false);
});
test('malformed and blank URLs fail closed without throwing',()=>{
  for(const invalid of ['', 'not-a-postgres-url', 'postgres://no-password@'+db]){
    assert.equal(isIsolatedHrLeaveWriter(app,owner,invalid),false);
  }
});

test('rejects percent-encoded equivalent login names or reused secrets',()=>{
  assert.equal(isIsolatedHrLeaveWriter(app,owner,
    'postgres://ozzyl_%61pp:independent@'+db),false);
  assert.equal(isIsolatedHrLeaveWriter(app,owner,
    'postgres://dedicated_hr_leave:app_%73ecret@'+db),false);
  assert.equal(isIsolatedHrLeaveWriter(app,owner,
    'postgres://dedicated_hr_leave:owner_%73ecret@'+db),false);
  const elevated='postgres://auth_control:auth_password@'+db;
  assert.equal(isIsolatedHrLeaveWriter(app,owner,
    'postgres://auth_%63ontrol:dedicated_secret@'+db,[elevated]),false);
  assert.equal(isIsolatedHrLeaveWriter(app,owner,
    'postgres://dedicated_hr_leave:auth_%70assword@'+db,[elevated]),false);
});

test('blocks SQL connection identity/host overrides, SET options and duplicate parameters',()=>{
  for(const query of [
    '?user=ozzyl_app','?password=app_secret',
    '?host=127.0.0.2','?port=5433','?dbname=other_db',
    '?database=other_db','?options=-c%20row_security%3Doff',
    '?sslmode=disable','?sslmode=allow','?sslmode=prefer',
    '?sslmode=require&sslmode=disable','?channel_binding=disable',
    '?application_name=hr&options=-c%20statement_timeout%3D0',
    '?service=other','?target_session_attrs=read-write'
  ]) assert.equal(isIsolatedHrLeaveWriter(app,owner,writer+query),false,query);
  assert.equal(isIsolatedHrLeaveWriter(app,owner,writer+'#fragment'),false);
});
test('allows only supported TLS and connection options without identity override',()=>{
  for(const query of [
    '?sslmode=require','?sslmode=verify-full',
    '?sslmode=verify-ca&channel_binding=require',
    '?sslrootcert=%2Fetc%2Fssl%2Froot.pem',
    '?application_name=hr_leave&connect_timeout=5'
  ]) assert.equal(isIsolatedHrLeaveWriter(app,owner,writer+query),true,query);
});

test('maps only known SQL login, authorization and database-readiness errors',()=>{
  for(const code of ['28P01','28000','3D000','53300','42501','42704','42P01','42703']){
    assert.equal(isHrLeaveCapabilityError({code}),true,code);
  }
});
test('does not misclassify conflict, transport or unrelated SQL as role setup',()=>{
  for(const code of ['23P01','23514','23505','40001','40P01','08006','57014','ENOTFOUND']){
    assert.equal(isHrLeaveCapabilityError({code}),false,code);
  }
  for(const input of [null,undefined,{},'28P01',{code:23},{code:''}]){
    assert.equal(isHrLeaveCapabilityError(input),false);
  }
});
