import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../scripts/verify-retail-restore.ts',import.meta.url),'utf8');
test('Auth064 disposable restore reconstructs only pinned NOLOGIN permission groups',()=>{
  for(const role of [
    'ozzyl_cash_refund_executor','ozzyl_dealer_platform',
    'ozzyl_auth_session_writer','ozzyl_auth_control_writer',
    'ozzyl_consent_writer'
  ])assert.ok(source.includes("['"+role+"',"),'missing restore role: '+role);
  assert.match(source,/Source NOLOGIN permission-group roles unsafe or missing/);
  assert.match(source,/Ordinary POS app is member of protected restore group/);
  assert.match(source,/\bNOLOGIN\b/);
  assert.match(source,/\bNOBYPASSRLS\b/);
  assert.match(source,/\bNOSUPERUSER\b/);
  assert.match(source,/\bNOCREATEROLE\b/);
  assert.match(source,/\bNOREPLICATION\b/);
});
test('Auth064 restore preserves RLS definition comparison and never claims ACL or R2 certification',()=>{
  assert.match(source,/Restored RLS policy definitions differ from source snapshot/);
  assert.match(source,/Restored tenant RLS differs from original snapshot/);
  assert.match(source,/Restored Retail\/Expense data fingerprint mismatch/);
  assert.match(source,/aclRestorationVerified:false/);
  assert.match(source,/offsiteBackup:false,productionCopy:false/);
  assert.match(source,/--no-acl/);
  assert.match(source,/--exit-on-error/);
  assert.match(source,/sourceAndRestoredRlsPolicyDefinitionsMatch:true/);
});
test('Auth064 restore never changes production or source database and retains strict cleanup',()=>{
  assert.match(source,/ozzyl_r08_qa_\[0-9a-f\]/);
  assert.match(source,/Refusing to inspect non-local Docker PostgreSQL/);
  assert.match(source,/BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY/);
  assert.match(source,/pg_export_snapshot/);
  assert.match(source,/--snapshot/);
  assert.ok(source.includes("'--network','none'"),'restore container must have no network');
  assert.match(source,/cmd\('docker',\['rm','-f',targetContainer\]\)/);
});
