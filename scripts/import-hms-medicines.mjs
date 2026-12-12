/**
 * G18 preflight: strict non-PHI HMS medicine-master NDJSON transfer.
 * The export must be exactly the approved master_drugs/generics/companies JOIN.
 * No patient, prescription, encounter, diagnosis, or clinical tenant fields.
 * Import is an OWNER-operated offline data transfer, never an API endpoint.
 */
import {constants} from 'node:fs';
import {open,lstat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {assertHmsReferenceSnapshot} from '../src/pharmacy/hms-import-reconcile.mjs';
import {verifyHmsRightsReview,readSignedHmsRightsFile} from '../src/pharmacy/hms-source-rights-review.mjs';
import {verifyHmsRowProvenance,readSignedHmsRowProvenanceFile} from '../src/pharmacy/hms-row-provenance.mjs';
import {verifyHmsReviewerRegistry,readSignedHmsReviewerRegistryFile,hmsUnsignedReviewerIdentity} from '../src/pharmacy/hms-reviewer-trust-registry.mjs';

import {mapHmsMedicineRow} from '../src/pharmacy/hms-reference-input.mjs';
const args=process.argv.slice(2);
const file=args[0],apply=args.includes('--apply'),dryRun=args.includes('--dry-run'),missingOnly=args.includes('--missing-only');
const expectedFlag=args.find(x=>x.startsWith('--expect-source-rows='));
const hashFlag=args.find(x=>x.startsWith('--approved-export-sha256='));
const rightsFlag=args.find(x=>x.startsWith('--signed-rights-manifest='));
const rightsFile=rightsFlag?rightsFlag.slice('--signed-rights-manifest='.length):null;
const rowsFlag=args.find(x=>x.startsWith('--signed-row-provenance='));
const rowsFile=rowsFlag?rowsFlag.slice('--signed-row-provenance='.length):null;
const trustFlag=args.find(x=>x.startsWith('--signed-reviewer-registry='));
const trustFile=trustFlag?trustFlag.slice('--signed-reviewer-registry='.length):null;
const repeatedFlags=args.filter(x=>x==='--missing-only').length>1||args.filter(x=>x==='--apply'||x==='--dry-run').length!==1||
 args.filter(x=>x.startsWith('--expect-source-rows=')).length>1||
 args.filter(x=>x.startsWith('--approved-export-sha256=')).length>1||
 args.filter(x=>x.startsWith('--signed-rights-manifest=')).length>1||
 args.filter(x=>x.startsWith('--signed-row-provenance=')).length>1||
 args.filter(x=>x.startsWith('--signed-reviewer-registry=')).length>1;
const approvedHash=hashFlag?hashFlag.slice('--approved-export-sha256='.length):null;
const expected=expectedFlag?Number(expectedFlag.slice('--expect-source-rows='.length)):null;
const flagError=args.slice(1).some(x=>!['--apply','--dry-run','--missing-only'].includes(x)&&
 !x.startsWith('--expect-source-rows=')&&!x.startsWith('--approved-export-sha256=')&&
 !x.startsWith('--signed-rights-manifest=')&&!x.startsWith('--signed-row-provenance=')&&
 !x.startsWith('--signed-reviewer-registry='));
if(!file||!file.endsWith('.ndjson')||apply===dryRun||(missingOnly&&!apply)||flagError||repeatedFlags||
 (expectedFlag!==undefined&&(!Number.isSafeInteger(expected)||expected<1))||
 (approvedHash!==null&&!/^[a-f0-9]{64}$/.test(approvedHash))||
 (rightsFile!==null&&(!rightsFile.endsWith('.json')||rightsFile.length>1024))||
 (rowsFile!==null&&(!rowsFile.endsWith('.json')||rowsFile.length>1024))||
 (trustFile!==null&&(!trustFile.endsWith('.json')||trustFile.length>1024))){
 console.error('Usage: node scripts/import-hms-medicines.mjs /private/export.ndjson (--dry-run | --apply --expect-source-rows=N --approved-export-sha256=HEX64 --signed-rights-manifest=/private/review.json --signed-row-provenance=/private/provenance.json --signed-reviewer-registry=/private/reviewers.json [--missing-only])');
 process.exit(2);
}
if(apply&&(!process.env.DATABASE_OWNER_URL||
 process.env.OZZYL_HMS_MEDICINE_IMPORT_APPROVED!=='yes'||
 expected===null||!approvedHash||!rightsFile||!rowsFile||!trustFile||
 !process.env.OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64||
 !/^[a-f0-9]{64}$/.test(process.env.OZZYL_HMS_REVIEWER_TRUST_SHA256??''))){
 console.error('APPLY_BLOCKED: owner DB URL, source count/hash, signed rights/provenance plus root-signed pinned reviewer registry are required');
 process.exit(2);
}
const rows=new Map();
let sourceRows=0,invalid=0,duplicates=0,conflicting=0;
let handle;
try{
 // Enforce a regular, stable file and the same 32 MiB cap as HMS refresh staging.
 // O_NOFOLLOW avoids swapping a checked path for a symlink before it is opened.
 const sourceStat=await lstat(file,{bigint:true});
 if(!sourceStat.isFile()||sourceStat.isSymbolicLink()||sourceStat.size===0n||
    sourceStat.size>32n*1024n*1024n)throw Error('INVALID_HMS_EXPORT_FILE');
 handle=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
 const initial=await handle.stat({bigint:true});
 if(!initial.isFile()||initial.ino!==sourceStat.ino||initial.dev!==sourceStat.dev||
    initial.size!==sourceStat.size||initial.mtimeNs!==sourceStat.mtimeNs)
   throw Error('HMS_EXPORT_CHANGED_DURING_OPEN');
 const digest=createHash('sha256');
 const input=handle.createReadStream({autoClose:false});
 input.on('data',bytes=>digest.update(bytes));
 const stream=createInterface({input,crlfDelay:Infinity});
 for await(const text of stream){
  if(!text.trim())continue;
  if(++sourceRows>100000)throw Error('EXPORT_ROW_LIMIT_EXCEEDED');
  if(text.length>12000){invalid++;continue}
  let raw;try{raw=JSON.parse(text)}catch{invalid++;continue}
  const row=mapHmsMedicineRow(raw);
  if(!row){invalid++;continue}
  const old=rows.get(row[0]);
  if(old){
   if(JSON.stringify(old)!==JSON.stringify(row))conflicting++;
   else duplicates++;
  }else rows.set(row[0],row);
 }
 const finished=await handle.stat({bigint:true});
 const afterPath=await lstat(file,{bigint:true});
 if(finished.ino!==initial.ino||finished.dev!==initial.dev||
    finished.size!==initial.size||finished.mtimeNs!==initial.mtimeNs||
    afterPath.ino!==initial.ino||afterPath.dev!==initial.dev||
    afterPath.size!==initial.size||afterPath.mtimeNs!==initial.mtimeNs)
   throw Error('HMS_EXPORT_CHANGED_DURING_READ');
 const exportSha256=digest.digest('hex');
 if(!rows.size)throw Error('NO_VALID_MEDICINE_ROWS');
 // Optional attestations are mandatory checks in both dry-run and apply.
 if(approvedHash!==null&&approvedHash!==exportSha256)throw Error('EXPORT_SHA256_MISMATCH');
 if(expected!==null&&expected!==sourceRows)throw Error('SOURCE_COUNT_MISMATCH');
 // Source rights review MUST be verified before importing pg or connecting to DB.
 // Neither owner approval nor a matching hash on its own is a commercial-use grant.
 // Signed registry revocation and independently pinned exact SHA prevent rollback.
 const rightsBytes=rightsFile?await readSignedHmsRightsFile(rightsFile):null;
 const signer=rightsBytes?hmsUnsignedReviewerIdentity(rightsBytes):null;
 const trust=trustFile?verifyHmsReviewerRegistry(
   await readSignedHmsReviewerRegistryFile(trustFile),
   process.env.OZZYL_HMS_REVIEWER_TRUST_SHA256,
   process.env.OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64,
   signer?.reviewerId,signer?.approvedOn):null;
 if(rightsBytes&&!trust)throw Error('HMS_REVIEWER_TRUST_REQUIRED');
 const rightsReview=rightsBytes?verifyHmsRightsReview(
   rightsBytes,exportSha256,sourceRows,trust.keySpkiBase64):null;
 // Reject malformed source before examining its per-row claims.
 if(apply&&(invalid||duplicates||conflicting))throw Error('EXPORT_VALIDATION_FAILED');
 const provenance=rowsFile?verifyHmsRowProvenance(
   await readSignedHmsRowProvenanceFile(rowsFile),rows,rightsReview,exportSha256,
   trust?.keySpkiBase64):null;
 const audit={mode:apply?'APPLY':'DRY_RUN',missingOnly,exportRows:sourceRows,
  uniqueApprovedRows:rows.size,rejectedRows:invalid,duplicateSourceKeys:duplicates,
  conflictingSourceKeys:conflicting,importedRows:0,source:'HMS',exportSha256,dgdaVerified:false,
  rightsReviewDigest:rightsReview?.reviewDigest??null,
  perRowProvenanceDigest:provenance?.provenanceDigest??null,
  perRowProvenanceCount:provenance?.recordedRows??0,
  reviewerTrustDigest:trust?.registryDigest??null,reviewerTrustRevision:trust?.registryRevision??null,
  sourceRightsIndependentlyConfirmedBySoftware:false};
 if(dryRun){
  console.log(JSON.stringify(audit));
  // Identical duplicate source keys are still ambiguous export evidence.
  if(invalid||duplicates||conflicting)process.exitCode=1;
 }else{
  if(invalid||duplicates||conflicting)throw Error('EXPORT_VALIDATION_FAILED');
  // Import pg only after all validation: dry-run needs no database or credentials.
  const {default:pg}=await import('pg');
  const client=new pg.Client({connectionString:process.env.DATABASE_OWNER_URL});
  try{
   await client.connect();
   await client.query('BEGIN');
   const relation=await client.query("SELECT to_regclass('medicine_reference_catalog') AS relation");
   if(!relation.rows[0]?.relation)throw Error('PHARMACY_SCHEMA_NOT_INSTALLED');
   // Serialize global catalog writes during the explicit owner-operated missing-only import.
   // No changes to existing rows, including identities with newer published prices.
   if(missingOnly)await client.query('LOCK TABLE public.medicine_reference_catalog IN SHARE ROW EXCLUSIVE MODE');
   const inserted=new Map();
   let alreadyPresent=0,existingKeyDrift=0,existingIdentity=0,unresolvedPack=0;
   for(const row of rows.values()){
    if(missingOnly){
     const prior=await client.query(`SELECT source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor::text
       FROM public.medicine_reference_catalog WHERE source='HMS' AND source_key=$1`,[row[0]]);
     if(prior.rows.length){
      try{assertHmsReferenceSnapshot(new Map([[row[0],row]]),prior.rows);alreadyPresent++;}
      catch(e){if(e.message!=='HMS_REFERENCE_DRIFT_REQUIRES_REVIEW')throw e;existingKeyDrift++;}
      continue;
     }
     // A missing pack cannot establish a complete commercial identity.
     if(row[6]===null){unresolvedPack++;continue;}
     const matched=await client.query(`SELECT EXISTS(SELECT 1 FROM public.medicine_reference_catalog
       WHERE lower(btrim(brand_name))=lower(btrim($1)) AND lower(btrim(generic_name))=lower(btrim($2))
         AND lower(btrim(strength))=lower(btrim($3)) AND lower(btrim(dosage_form))=lower(btrim($4))
         AND lower(btrim(manufacturer))=lower(btrim($5)) AND
         (pack_size IS NULL OR lower(btrim(pack_size))=lower(btrim($6)))) AS present`,row.slice(1,7));
     if(matched.rows[0]?.present){existingIdentity++;continue;}
    }
    const result=await client.query(
     `INSERT INTO medicine_reference_catalog
       (source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor,source_verified)
       VALUES('HMS',$1,$2,$3,$4,$5,$6,$7,$8,false)
       ON CONFLICT(source,source_key) DO NOTHING RETURNING source_key`,row);
    if(result.rowCount===1)inserted.set(row[0],row);
    else if(missingOnly)throw Error('HMS_MISSING_ONLY_CONCURRENT_CHANGE');
   }
   const expectedSnapshot=missingOnly?inserted:rows;
   const keys=[...expectedSnapshot.keys()];
   const counted=await client.query(
    `SELECT source_key,brand_name,generic_name,strength,dosage_form,
            manufacturer,pack_size,mrp_minor::text AS mrp_minor
       FROM medicine_reference_catalog
      WHERE source='HMS' AND source_key=ANY($1::text[])`,[keys]);
   assertHmsReferenceSnapshot(expectedSnapshot,counted.rows);
   if(!missingOnly)alreadyPresent=rows.size-inserted.size;
   if(inserted.size+alreadyPresent+existingKeyDrift+existingIdentity+unresolvedPack!==rows.size)
    throw Error('HMS_IMPORT_ACCOUNTING_MISMATCH');
   await client.query('COMMIT');
   console.log(JSON.stringify({...audit,importedRows:inserted.size,alreadyPresent,existingKeyDrift,existingIdentity,unresolvedPack}));
  }catch(e){
   await client.query('ROLLBACK').catch(()=>undefined);
   throw e;
  }finally{await client.end().catch(()=>undefined)}
 }
}catch(e){
 console.error('HMS_MEDICINE_IMPORT_BLOCKED',e instanceof Error?e.message:'UNKNOWN');
 process.exitCode=1;
}finally{await handle?.close().catch(()=>undefined);}
