/** One-time owner-adopted exact CC0 v5 import; existing signed admission CLI unchanged. */
import {parseBdmeddataCandidates,readStableFile,SNAPSHOT} from '../src/pharmacy/bdmeddata-admission.mjs';
import {verifyCc0OwnerAdmission,CC0_OWNER_DECISION} from '../src/pharmacy/bdmeddata-cc0-owner-admission.mjs';
import {importBdmeddataMissing} from '../src/pharmacy/bdmeddata-missing-import.mjs';
import pg from 'pg';
const [file,metadata,mode,previewSha]=process.argv.slice(2);
let db;
try{
 if(!file||!metadata||!['--validate','--preview','--apply'].includes(mode)||((mode==='--apply')!==/^[a-f0-9]{64}$/.test(previewSha??''))||process.argv.length!==(mode==='--apply'?6:5))throw Error('BDMEDDATA_CC0_USAGE');
 const rows=parseBdmeddataCandidates(await readStableFile(file,32*1024*1024));
 const admission=verifyCc0OwnerAdmission(await readStableFile(metadata,1024*1024),{ownerApproved:process.env.OZZYL_BDMEDDATA_CC0_OWNER_APPROVED,decision:process.env.OZZYL_BDMEDDATA_CC0_OWNER_DECISION});
 if(mode==='--validate')console.log(JSON.stringify({valid:true,count:rows.length,admission,applied:false}));
 else{
  if(!process.env.DATABASE_OWNER_URL)throw Error('OWNER_DATABASE_URL_REQUIRED');
  db=new pg.Client({connectionString:process.env.DATABASE_OWNER_URL,connectionTimeoutMillis:5000,statement_timeout:60000,lock_timeout:10000});
  await db.connect();
  const identity=(await db.query("SELECT current_database() AS db,current_user AS role,current_user=session_user AS same, current_setting('server_version_num') AS version")).rows[0];
  if(!identity.same||!identity.version.startsWith('18')||!((identity.db==='ozzyl_billing'&&identity.role==='ozzyl_owner'&&process.env.NODE_ENV==='production')||(identity.db==='bdmeddata_qa'&&identity.role==='postgres'&&process.env.NODE_ENV==='test')))throw Error('BDMEDDATA_CC0_TARGET_NOT_AUTHORIZED');
  const ledger=(await db.query("SELECT count(*)::int AS n FROM public.schema_migrations WHERE filename='316_bdmeddata_reference_source.sql'")).rows[0];
  if(ledger.n!==1)throw Error('BDMEDDATA_SCHEMA_REQUIRED');
  const result=await importBdmeddataMissing(db,rows,{apply:mode==='--apply',expectedPreview:previewSha});
  console.log(JSON.stringify({...result,dataset:SNAPSHOT.dataset,candidateSha256:SNAPSHOT.candidateSha256,admission}));
 }
}catch(e){console.error('BDMEDDATA_CC0_IMPORT_BLOCKED',/^[A-Z0-9_]+$/.test(e.message)?e.message:'OPERATOR_ERROR');process.exitCode=1}
finally{await db?.end().catch(()=>{})}
