import test from 'node:test';
import assert from 'node:assert/strict';
import {OPENING_RESTORE_MARKER,validateOpeningRestoreProof,readOpeningRestoreProof,verifyOpeningRestore} from '../scripts/gl04-opening-restore-proof.mjs';
import {safeBackupFailureCategory} from '../scripts/a13-backup-executor-policy.mjs';
const empty={status:'EMPTY',fingerprints:'0',originals:'0',assertions:'0',confirmed:'0',withdrawn:'0'};
const stored={status:'STORED_ORIGINALS_VERIFIED',fingerprints:'2',originals:'1',assertions:'2',confirmed:'1',withdrawn:'1'};
const names=['gl_opening_document_fingerprints','gl_opening_document_custody','gl_opening_owner_source_assertions'];
const schema=(n)=>names.map((table,i)=>({table,installed:i<n,present:i<n,private:i<n}));
test('proof distinguishes empty, legacy, fingerprint-only and recovered originals',()=>{
 assert.deepEqual(validateOpeningRestoreProof(empty),empty);
 assert.deepEqual(verifyOpeningRestore(()=>JSON.stringify(schema(0))),{...empty,status:'LEGACY_ABSENT'});
 let calls=0;assert.deepEqual(verifyOpeningRestore(()=>++calls===1?JSON.stringify(schema(1)):'3'),{...empty,status:'FINGERPRINTS_ONLY',fingerprints:'3'});
 assert.deepEqual(readOpeningRestoreProof(OPENING_RESTORE_MARKER+JSON.stringify(stored)+'\nRESTORE PASS'),stored);
});
test('count, status and extra-data validation fail closed',()=>{
 for(const p of [{...stored,originals:'3'},{...stored,assertions:'3'},{...stored,confirmed:'-1'},{...stored,status:'EMPTY'},{...stored,notes:'private'},{...empty,originals:0},{...empty,assertions:'9223372036854775808'}])assert.throws(()=>validateOpeningRestoreProof(p));
 assert.throws(()=>readOpeningRestoreProof('RESTORE PASS'));
 assert.throws(()=>readOpeningRestoreProof((OPENING_RESTORE_MARKER+JSON.stringify(stored)+'\n').repeat(2)));
});
test('installed migration without table, non-contiguous schema and lost ACL fail before data access',()=>{
 for(const rows of [schema(3).map((x,i)=>i===1?{...x,present:false}:x),schema(3).map((x,i)=>i===1?{...x,private:false}:x),schema(3).map((x,i)=>i===0?{...x,present:false,installed:false}:x)])assert.throws(()=>verifyOpeningRestore(()=>JSON.stringify(rows)),/SCHEMA_OR_ACL_INVALID/);
});
test('opening recovery diagnostics only emit fixed category',()=>{
 assert.equal(safeBackupFailureCategory('Error: GL04_RESTORE_DOCUMENT_HASH_OR_REFERENCE_MISMATCH secret bytes'),'GL04_OPENING_EVIDENCE_RECOVERY_FAILED');
});
