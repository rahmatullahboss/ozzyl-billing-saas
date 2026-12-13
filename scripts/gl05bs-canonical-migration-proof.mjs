/**
 * GL05BS: pure, read-only canonical migration receipt verifier.
 * A future unrelated migration is not a reason to label Supplier AP source
 * unsupported; every installed SQL filename and SHA must still match the
 * immutable, ordered source manifest. Never infer financial approval here.
 */
import {createHash} from 'node:crypto';

export const AP_SOURCE_READONLY_MIGRATION =
 '300_gl_supplier_ap_source_to_journal_reconcile_readonly.sql';

const filenamePattern=/^[0-9]{3}_[a-z0-9_]+\.sql$/;
const shaPattern=/^[a-f0-9]{64}$/;
const MAX_RECEIPTS=500;

export function canonicalMigrationFiles(manifestText){
 if(typeof manifestText!=='string')throw Error('GL05BS_MANIFEST_SOURCE_MISSING');
 const start=manifestText.indexOf('export const MIGRATION_FILES=[');
 if(start<0)throw Error('GL05BS_MANIFEST_START_MISSING');
 const tail=manifestText.slice(start+'export const MIGRATION_FILES=['.length);
 const end=tail.indexOf('] as const;');
 if(end<0)throw Error('GL05BS_MANIFEST_END_MISSING');
 const source=tail.slice(0,end).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,'');
 const files=[...source.matchAll(/'([0-9]{3}_[a-z0-9_]+\.sql)'/g)].map(x=>x[1]);
 const rest=source.replace(/'([0-9]{3}_[a-z0-9_]+\.sql)'/g,'').replace(/[,\s]/g,'');
 if(rest||files.length<286||files.length>MAX_RECEIPTS||
   files.some(f=>!filenamePattern.test(f))||new Set(files).size!==files.length||
   !files.includes(AP_SOURCE_READONLY_MIGRATION))
  throw Error('GL05BS_CANONICAL_MANIFEST_INVALID');
 return files;
}

export function verifyCanonicalMigrationReceipts({
 manifestFiles,receipts,reportedCount,sqlTextByFile
}){
 const failure=(reason)=>({verified:false,verifiedCount:0,sourceSchemaReason:reason});
 if(!Array.isArray(manifestFiles)||manifestFiles.length<286||
   manifestFiles.length>MAX_RECEIPTS||new Set(manifestFiles).size!==manifestFiles.length)
  return failure('INVALID_CANONICAL_MANIFEST');
 const min=manifestFiles.indexOf(AP_SOURCE_READONLY_MIGRATION)+1;
 if(min<286||!Array.isArray(receipts)||!/^([1-9][0-9]*|0)$/.test(String(reportedCount))||
    !Number.isSafeInteger(Number(reportedCount))||Number(reportedCount)>MAX_RECEIPTS)
  return failure('MISSING_AP_PREREQUISITE_OR_BAD_LEDGER_COUNT');
 const total=Number(reportedCount);
 if(total!==receipts.length||total<min||total>manifestFiles.length)
  return failure('SCHEMA_LEDGER_COUNT_OR_AP_PREREQUISITE_MISMATCH');
 if(typeof sqlTextByFile!=='function')return failure('SOURCE_FILE_READER_MISSING');
 const installed=new Map();
 for(const item of receipts){
  if(!item||typeof item!=='object'||!filenamePattern.test(item.filename??'')||
     !shaPattern.test(item.checksum??'')||installed.has(item.filename))
   return failure('MALFORMED_OR_DUPLICATE_RECEIPT');
  installed.set(item.filename,item.checksum);
 }
 // Must be an exact *prefix* of the source migration manifest, not a subset.
 for(const filename of manifestFiles.slice(0,total)){
  const recorded=installed.get(filename);
  if(!recorded)return failure('MISSING_CANONICAL_PREFIX_RECEIPT');
  let bytes;
  try{bytes=sqlTextByFile(filename)}catch{return failure('MISSING_SOURCE_SQL_FILE')}
  if(typeof bytes!=='string'&&!Buffer.isBuffer(bytes))
   return failure('MISSING_SOURCE_SQL_FILE');
  const sha=createHash('sha256').update(bytes).digest('hex');
  if(sha!==recorded)return failure('MIGRATION_SQL_SHA_MISMATCH');
 }
 return {verified:true,verifiedCount:total,
  sourceSchemaReason:null,currentMigrationFile:manifestFiles[total-1]};
}
