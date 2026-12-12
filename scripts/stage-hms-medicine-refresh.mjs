/** Owner-operated, read-only staging. Schedule only after HMS source authorization.
 * No automatic price publication or deletion. The output directory must be new.
 */
import {open,lstat,mkdir,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {stageHmsReferenceRefresh} from '../src/pharmacy/hms-reference-refresh-stage.mjs';
import {createHash} from 'node:crypto';
import {verifyHmsRightsReview,readSignedHmsRightsFile} from '../src/pharmacy/hms-source-rights-review.mjs';
import {verifyHmsRowProvenance,readSignedHmsRowProvenanceFile,projectHmsProvenanceRows} from '../src/pharmacy/hms-row-provenance.mjs';
import {verifyHmsReviewerRegistry,readSignedHmsReviewerRegistryFile,hmsUnsignedReviewerIdentity} from '../src/pharmacy/hms-reviewer-trust-registry.mjs';
const [sourcePath,outputPath,...flags]=process.argv.slice(2);
const hashFlag=flags.find(f=>f.startsWith('--approved-export-sha256='));
const countFlag=flags.find(f=>f.startsWith('--expect-source-rows='));
const rightsFlag=flags.find(f=>f.startsWith('--signed-rights-manifest='));
const rightsFile=rightsFlag?.slice('--signed-rights-manifest='.length);
const rowsFlag=flags.find(f=>f.startsWith('--signed-row-provenance='));
const rowsFile=rowsFlag?.slice('--signed-row-provenance='.length);
const trustFlag=flags.find(f=>f.startsWith('--signed-reviewer-registry='));
const trustFile=trustFlag?.slice('--signed-reviewer-registry='.length);
const approvedSha256=hashFlag?.slice('--approved-export-sha256='.length);
const expectedRows=Number(countFlag?.slice('--expect-source-rows='.length));
let client;
try{
 if(!sourcePath?.endsWith('.ndjson')||!outputPath||flags.length!==5||
 flags.filter(x=>x.startsWith('--expect-source-rows=')).length!==1||
 flags.filter(x=>x.startsWith('--approved-export-sha256=')).length!==1||
 flags.filter(x=>x.startsWith('--signed-rights-manifest=')).length!==1||
 flags.filter(x=>x.startsWith('--signed-row-provenance=')).length!==1||
 flags.filter(x=>x.startsWith('--signed-reviewer-registry=')).length!==1||
 !rightsFile?.endsWith('.json')||!rowsFile?.endsWith('.json')||!trustFile?.endsWith('.json')||
 flags.some(x=>!x.startsWith('--expect-source-rows=')&&
  !x.startsWith('--approved-export-sha256=')&&!x.startsWith('--signed-rights-manifest=')&&
  !x.startsWith('--signed-row-provenance=')&&
  !x.startsWith('--signed-reviewer-registry='))||
 !/^[a-f0-9]{64}$/.test(approvedSha256??'')||
 !Number.isSafeInteger(expectedRows)||expectedRows<1||expectedRows>100000||
 process.env.OZZYL_HMS_MEDICINE_REFRESH_APPROVED!=='yes'||!process.env.DATABASE_URL||
  !process.env.OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64||
 !/^[a-f0-9]{64}$/.test(process.env.OZZYL_HMS_REVIEWER_TRUST_SHA256??''))
 throw Error('APPROVED_FEED_COUNT_HASH_AND_READONLY_DB_REQUIRED');
 const info=await lstat(sourcePath,{bigint:true});
 if(!info.isFile()||info.isSymbolicLink()||info.size===0n||info.size>32n*1024n*1024n)
  throw Error('INVALID_HMS_FEED_SIZE');
 const fd=await open(sourcePath,constants.O_RDONLY|constants.O_NOFOLLOW);
 let bytes;
 try{
  const before=await fd.stat({bigint:true});
  if(before.ino!==info.ino||before.dev!==info.dev||before.size!==info.size||
   before.mtimeNs!==info.mtimeNs)throw Error('HMS_FEED_CHANGED_DURING_READ');
  bytes=await fd.readFile();
  const after=await fd.stat({bigint:true});
  const path=await lstat(sourcePath,{bigint:true});
  for(const next of [after,path])if(next.ino!==before.ino||next.dev!==before.dev||
   next.size!==before.size||next.mtimeNs!==before.mtimeNs)
    throw Error('HMS_FEED_CHANGED_DURING_READ');
 }finally{await fd.close().catch(()=>undefined);}
 if(bytes.length>32*1024*1024||createHash('sha256').update(bytes).digest('hex')!==approvedSha256)
  throw Error('HMS_FEED_APPROVAL_MISMATCH');
 // Validate complete source shape/count before opening any database connection.
 stageHmsReferenceRefresh(bytes,[],{expectedRows,approvedSha256});
 // This is not a licence discovery system; only a signed external review receipt.
 const rightsBytes=await readSignedHmsRightsFile(rightsFile);
 const signer=hmsUnsignedReviewerIdentity(rightsBytes);
 const trust=verifyHmsReviewerRegistry(await readSignedHmsReviewerRegistryFile(trustFile),
  process.env.OZZYL_HMS_REVIEWER_TRUST_SHA256,
  process.env.OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64,
  signer.reviewerId,signer.approvedOn);
 const review=verifyHmsRightsReview(rightsBytes,
  approvedSha256,expectedRows,trust.keySpkiBase64);
 const lineage=verifyHmsRowProvenance(await readSignedHmsRowProvenanceFile(rowsFile),
  projectHmsProvenanceRows(bytes),review,approvedSha256,trust.keySpkiBase64);
 const {default:pg}=await import('pg');
 client=new pg.Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000,statement_timeout:30000});
 await client.connect();
 await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 const role=(await client.query(`SELECT current_user=session_user AND current_user='ozzyl_app'
  AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole
  AND has_table_privilege(current_user,'public.medicine_reference_catalog','SELECT')
  AND NOT has_table_privilege(current_user,'public.medicine_reference_catalog','INSERT,UPDATE,DELETE,TRUNCATE') AS permitted
  FROM pg_roles r WHERE r.rolname=current_user`)).rows[0];
 if(role?.permitted!==true)throw Error('HMS_REFRESH_READONLY_ROLE_REQUIRED');
 const current=await client.query(`SELECT source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor::text AS mrp_minor
  FROM public.medicine_reference_catalog WHERE source='HMS' ORDER BY source_key LIMIT 100001`);
 const result=stageHmsReferenceRefresh(bytes,current.rows,{expectedRows,approvedSha256});
 result.manifest.sourceRightsReviewDigest=review.reviewDigest;
 result.manifest.perRowProvenanceDigest=lineage.provenanceDigest;
 result.manifest.perRowProvenanceCount=lineage.recordedRows;
 result.manifest.reviewerTrustDigest=trust.registryDigest;
 result.manifest.reviewerTrustRevision=trust.registryRevision;
 result.manifest.commercialRightsIndependentlyConfirmedBySoftware=false;
 await client.query('COMMIT');
 // Fail on existing directory. Manifest is the final completion marker.
 await mkdir(outputPath,{mode:0o700});
 for(const file of result.files)await writeFile(join(outputPath,file.name),file.content,{mode:0o600,flag:'wx'});
 await writeFile(join(outputPath,'manifest.json'),JSON.stringify(result.manifest,null,2)+'\n',{mode:0o600,flag:'wx'});
 console.log(JSON.stringify(result.manifest));
}catch(e){
 await client?.query('ROLLBACK').catch(()=>undefined);
 // Only fixed validation codes; database errors can contain credentials/row data.
 const message=e instanceof Error&&/^[A-Z_]+$/.test(e.message)?e.message:'STAGING_FAILED';
 console.error('HMS_MEDICINE_REFRESH_BLOCKED',message);process.exitCode=1;
}finally{await client?.end().catch(()=>undefined);}
