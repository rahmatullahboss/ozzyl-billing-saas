import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {safeBackupFailureCategory} from '../scripts/a13-backup-executor-policy.mjs';
const source=readFileSync(new URL('../scripts/backup-offsite.mjs',import.meta.url),'utf8');
test('A13 backup pipeline emits exact non-secret failure stage after each existing command',()=>{
 for(const step of ['ENCRYPTED_DATABASE_DUMP','DATABASE_R2_PUT',
   'DATABASE_R2_GET','DISPOSABLE_PG18_RESTORE_VERIFY','PRIVATE_MEDIA_R2_VERIFY']){
   assert.ok(source.includes(step),step+' stage must remain explicit');
 }
 assert.ok(source.includes("safeBackupFailureCategory(result.stderr)"));
 assert.ok(!source.includes("String(result.stderr)"));
 assert.ok(!source.includes("result.stderr.slice"));
});
test('A13 failure diagnostic preserves all encryption, R2 checksum and restored DB/private media gates',()=>{
 for(const oldGate of [
  "run('wrangler',['r2','object','put'",
  "run('wrangler',['r2','object','get'",
  "if(digest(source)!==digest(copy))",
  "'scripts/pilot-restore-check.mjs'",
  "if(!result.includes('RESTORE PASS'))",
  "'scripts/backup-media-offsite.mjs'",
  "media.mediaMetadataReconciled!==true",
  "independentDbAndMediaRestorePass:true",
  "G11_PAIRED_R2_BACKUP_V2"
 ])assert.ok(source.includes(oldGate),'removed security gate '+oldGate);
});
test('A13 stage diagnostic classifies untrusted subprocess stderr with zero secrets',()=>{
 const stderr="pg_restore: error: role \"ozzyl_coupon_writer\" does not exist; token=SECRET";
 const reason=safeBackupFailureCategory(stderr);
 assert.equal(reason,'PG_RESTORE_ACL_ROLE_MISSING');
 assert.ok(!reason.includes('token'));
 assert.equal(safeBackupFailureCategory('Unexpected raw pg_restore message with token=SECRET'),
  'CHILD_EXIT_REASON_NOT_PROVEN');
});