import test from 'node:test';
import assert from 'node:assert/strict';
import {
 RESTORED_RESTRICTED_GROUPS,
 restrictedRestoreRoleBootstrapSql,
 verifyRestrictedRestoreRoleEvidence
} from '../scripts/cp88-restored-role-bootstrap.mjs';

test('CP88 restore bootstrap is fixed six NOLOGIN groups with correct original inherit flags',()=>{
 const sql=restrictedRestoreRoleBootstrapSql();
 assert.equal(RESTORED_RESTRICTED_GROUPS.length,6);
 assert.equal((sql.match(/CREATE ROLE /g)||[]).length,6);
 assert.match(sql,/CREATE ROLE ozzyl_cash_refund_executor NOLOGIN INHERIT NOSUPERUSER/);
 for(const role of RESTORED_RESTRICTED_GROUPS){
   assert.match(sql,new RegExp('CREATE ROLE '+role.name+' NOLOGIN '));
   if(role.name!=='ozzyl_cash_refund_executor')
     assert.match(sql,new RegExp('CREATE ROLE '+role.name+' NOLOGIN NOINHERIT '));
 }
 assert.doesNotMatch(sql,/PASSWORD|LOGIN\s+PASSWORD|GRANT|SET ROLE|BYPASSRLS\s*;/);
});
test('CP88 restored groups fail closed on hidden membership and unsafe attributes',async()=>{
 const valid=RESTORED_RESTRICTED_GROUPS.map(role=>({
   rolname:role.name,rolcanlogin:false,rolinherit:role.inherit,
   rolsuper:false,rolbypassrls:false,rolcreatedb:false,
   rolcreaterole:false,rolreplication:false
 }));
 let roles=valid;
 let memberships=0;
 const db={query:async(sql)=>{
   if(sql.includes('FROM pg_auth_members'))
     return {rows:[{n:memberships}]};
   if(sql.includes('FROM pg_roles WHERE rolname=ANY'))
     return {rows:roles};
   throw Error('UNEXPECTED_QUERY');
 }};
 assert.equal((await verifyRestrictedRestoreRoleEvidence(db)).verifiedRestrictedNoLoginGroups,6);
 memberships=1;
 await assert.rejects(verifyRestrictedRestoreRoleEvidence(db),/RESTORE_GROUP_UNAPPROVED_MEMBERSHIP/);
 memberships=0;
 roles=valid.map((r,i)=>i===0?{...r,rolcanlogin:true}:r);
 await assert.rejects(verifyRestrictedRestoreRoleEvidence(db),/RESTORE_GROUP_UNSAFE_ATTRIBUTES/);
 roles=valid.slice(0,-1);
 await assert.rejects(verifyRestrictedRestoreRoleEvidence(db),/RESTORE_GROUP_MISSING/);
});
