/** Owner-operated offline import; preview rolls back, apply requires signed admission. */
import {parseBdmeddataCandidates,readStableFile,verifyBdmeddataAdmission,SNAPSHOT} from '../src/pharmacy/bdmeddata-admission.mjs';
import {importBdmeddataMissing} from '../src/pharmacy/bdmeddata-missing-import.mjs';
const [file,mode,...args]=process.argv.slice(2);
const flagNames=['--preview-sha','--signed-admission','--signed-reviewer-registry'];
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
let db;
try{
 if(!file||!['--validate','--preview','--apply'].includes(mode)||args.some(a=>!flagNames.some(f=>a.startsWith(f+'=')))||new Set(args.map(a=>a.split('=')[0])).size!==args.length||mode!=='--apply'&&args.length)throw Error('USAGE: file.ndjson --validate | --preview | --apply --preview-sha=HEX --signed-admission=FILE --signed-reviewer-registry=FILE');
 const rows=parseBdmeddataCandidates(await readStableFile(file,32*1024*1024));
 if(mode==='--validate')console.log(JSON.stringify({valid:true,count:rows.length,sha256:SNAPSHOT.candidateSha256,applied:false}));
 else{
  let admission=null,expectedPreview=null;
  if(mode==='--apply'){
   const flags=Object.fromEntries(args.map(a=>[a.slice(0,a.indexOf('=')),a.slice(a.indexOf('=')+1)]));
   expectedPreview=flags['--preview-sha'];
   if(process.env.OZZYL_BDMEDDATA_IMPORT_APPROVED!=='yes'||!sha(expectedPreview)||!flags['--signed-admission']||!flags['--signed-reviewer-registry']||!process.env.OZZYL_BDMEDDATA_REVIEWER_TRUST_ROOT_SPKI_B64||!sha(process.env.OZZYL_BDMEDDATA_REVIEWER_TRUST_SHA256))throw Error('BDMEDDATA_APPLY_BLOCKED: independent admission, trust registry, reviewed preview and owner approval required');
   admission=verifyBdmeddataAdmission(await readStableFile(flags['--signed-admission'],16384),await readStableFile(flags['--signed-reviewer-registry'],65536),process.env.OZZYL_BDMEDDATA_REVIEWER_TRUST_SHA256,process.env.OZZYL_BDMEDDATA_REVIEWER_TRUST_ROOT_SPKI_B64);
  }
  if(!process.env.DATABASE_OWNER_URL)throw Error('OWNER_DATABASE_URL_REQUIRED');
  const {default:pg}=await import('pg');
  db=new pg.Client({connectionString:process.env.DATABASE_OWNER_URL,connectionTimeoutMillis:5000});
  await db.connect();
  const result=await importBdmeddataMissing(db,rows,{apply:mode==='--apply',expectedPreview});
  console.log(JSON.stringify({...result,dataset:SNAPSHOT.dataset,candidateSha256:SNAPSHOT.candidateSha256,admission}));
 }
}catch(e){console.error('BDMEDDATA_IMPORT_BLOCKED',e instanceof Error?e.message:'UNKNOWN');process.exitCode=1}
finally{await db?.end().catch(()=>{})}
