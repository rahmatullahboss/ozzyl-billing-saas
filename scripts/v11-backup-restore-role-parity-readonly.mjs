/** Verify the actively scheduled restore-check covers every non-core PostgreSQL
 * role needed to restore the current production ACLs. Read-only, no secrets.
 */
import {readFileSync,realpathSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';

const current='/data/pos/pos-doc-roadmap-20261204/scripts/pilot-restore-check.mjs';
const scheduled='/data/pos/ozzyl-billing-release-a00-20261114-57645113/scripts/pilot-restore-check.mjs';
const sources=[current,scheduled].map(p=>{
  assert.equal(realpathSync(p),p);
  const text=readFileSync(p,'utf8');
  const list=/for\(const role of \[([\s\S]*?)\]\)\{/.exec(text)?.[1];
  assert.ok(list,'Restored role manifest not found');
  const roles=[...list.matchAll(/'ozzyl_[a-z0-9_]+'/g)].map(m=>m[0].slice(1,-1));
  assert.equal(new Set(roles).size,roles.length,'Duplicate placeholder');
  assert.ok(text.includes("'--no-owner','--exit-on-error'")&&!text.includes("'--no-acl','--exit-on-error'"),'Real ACL restoration mandatory');
  return {text,roles,sha256:createHash('sha256').update(text).digest('hex')};
});
assert.equal(sources[0].sha256,sources[1].sha256,'Scheduled and canonical restore-check source differ');
const p=spawnSync('docker',['exec','ozzyl-billing-postgres-1','psql','-U','ozzyl_owner','-d','ozzyl_billing','-Atc',
  "SELECT rolname FROM pg_roles WHERE rolname LIKE 'ozzyl_%' ORDER BY rolname"],{encoding:'utf8',timeout:15000});
if(p.status!==0||p.error)throw Error('Read-only production roles unavailable');
const roles=p.stdout.trim().split('\n').filter(Boolean);
const base=new Set(['ozzyl_owner','ozzyl_app','ozzyl_cash_refund_executor']);
const unresolved=roles.filter(r=>!base.has(r)&&!sources[0].roles.includes(r));
assert.deepEqual(unresolved,[],'Missing disposable placeholder roles for current production ACL');
console.log(JSON.stringify({status:'BACKUP_RESTORE_ROLE_PARITY_PASS',
  currentProductionRoles:roles.length,placeholderRoles:sources[0].roles.length,
  missing:[],scheduledEqualsReviewedSource:true,productionModified:false}));
