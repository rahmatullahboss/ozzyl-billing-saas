/** Scheduler-compatible HMS signed-bundle orchestration; never publishes prices. */
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {lstat,readFile,mkdir,writeFile,rmdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
export function planApprovedHmsBundle(manifest,dir,out,{apply=false,env={}}={}){
 if(!manifest||Array.isArray(manifest)||Object.keys(manifest).sort().join(',')!=='expectedSourceRows,exportSha256,schemaVersion'||
  manifest.schemaVersion!==1||!sha(manifest.exportSha256)||!Number.isSafeInteger(manifest.expectedSourceRows)||manifest.expectedSourceRows<1||manifest.expectedSourceRows>100000)throw Error('HMS_SYNC_INVALID_MANIFEST');
 if(env.OZZYL_HMS_MEDICINE_REFRESH_APPROVED!=='yes'||!env.DATABASE_URL||!env.OZZYL_HMS_REVIEWER_TRUST_ROOT_SPKI_B64||!sha(env.OZZYL_HMS_REVIEWER_TRUST_SHA256))throw Error('HMS_SYNC_SIGNED_SOURCE_CONFIG_REQUIRED');
 if(apply&&(env.OZZYL_HMS_MEDICINE_IMPORT_APPROVED!=='yes'||!env.DATABASE_OWNER_URL))throw Error('HMS_SYNC_OWNER_APPLY_REQUIRED');
 const source=join(dir,'export.ndjson');
 const flags=['--approved-export-sha256='+manifest.exportSha256,'--expect-source-rows='+manifest.expectedSourceRows,'--signed-rights-manifest='+join(dir,'rights.json'),'--signed-row-provenance='+join(dir,'provenance.json'),'--signed-reviewer-registry='+join(dir,'reviewers.json')];
 return {stage:['scripts/stage-hms-medicine-refresh.mjs',source,out,...flags],apply:apply?['scripts/import-hms-medicines.mjs',source,'--apply','--missing-only',...flags]:null};
}
export function executeHmsBundle(plan,run){
 const stage=run(plan.stage);
 if(!stage||stage.status!==0)throw Error('HMS_SYNC_STAGE_BLOCKED');
 let receipt;
 try{receipt=JSON.parse(stage.stdout)}catch{throw Error('HMS_SYNC_STAGE_RECEIPT_INVALID')}
 if(!receipt||receipt.source!=='HMS'||!sha(receipt.approvedSourceSha256)||!sha(receipt.sourceRightsReviewDigest)||!sha(receipt.perRowProvenanceDigest)||!sha(receipt.reviewerTrustDigest))throw Error('HMS_SYNC_STAGE_RECEIPT_INVALID');
 if(!plan.apply)return {status:'STAGED',stage:receipt,applied:false};
 const result=run(plan.apply);
 if(!result||result.status!==0)throw Error('HMS_SYNC_IMPORT_BLOCKED');
 let applied;
 try{applied=JSON.parse(result.stdout)}catch{throw Error('HMS_SYNC_IMPORT_RECEIPT_INVALID')}
 if(!applied||!Number.isSafeInteger(applied.importedRows)||applied.importedRows<0)throw Error('HMS_SYNC_IMPORT_RECEIPT_INVALID');
 return {status:'MISSING_ONLY_APPLIED',stage:receipt,import:applied,applied:true};
}
async function main(){
 const [bundle,output,mode]=process.argv.slice(2);
 if(!bundle||!output||!['--stage','--apply-missing-only'].includes(mode)||process.argv.length!==5)throw Error('USAGE: absolute-bundle-directory absolute-output-directory --stage|--apply-missing-only');
 if(!bundle.startsWith('/')||!output.startsWith('/')||resolve(bundle)===resolve(output))throw Error('HMS_SYNC_ABSOLUTE_PATHS_REQUIRED');
 const dir=resolve(bundle),out=resolve(output);
 for(const p of [dir,out]){
  const st=await lstat(p);
  if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o022)!==0)throw Error('HMS_SYNC_PRIVATE_DIRECTORY_REQUIRED');
 }
 const manifestPath=join(dir,'bundle.json'),st=await lstat(manifestPath);
 if(!st.isFile()||st.isSymbolicLink()||st.size<1||st.size>4096||(st.mode&0o022)!==0)throw Error('HMS_SYNC_INVALID_MANIFEST');
 const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
 for(const f of ['export.ndjson','rights.json','provenance.json','reviewers.json']){
  const fs=await lstat(join(dir,f));if(!fs.isFile()||fs.isSymbolicLink()||(fs.mode&0o022)!==0)throw Error('HMS_SYNC_INVALID_BUNDLE_FILE');
 }
 const lock=join(out,'.hms-sync-lock');
 const resultDir=join(out,'run-'+randomUUID());
 const plan=planApprovedHmsBundle(manifest,dir,resultDir,{apply:mode==='--apply-missing-only',env:process.env});
 await mkdir(lock,{mode:0o700});
 try{
  const run=args=>spawnSync(process.execPath,args,{cwd:root,env:process.env,encoding:'utf8',timeout:180000,maxBuffer:2*1024*1024});
  const result=executeHmsBundle(plan,run);
  const report={status:result.status,sourceSha256:manifest.exportSha256,sourceRows:manifest.expectedSourceRows,importedRows:result.import?.importedRows??0,applied:result.applied,automaticPricePublication:false,stageDirectory:resultDir};
  await writeFile(join(resultDir,'sync-receipt.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600,flag:'wx'});
  console.log(JSON.stringify(report));
 }finally{await rmdir(lock)}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error('HMS_SYNC_BLOCKED',/^[A-Z_]+$/.test(e.message)?e.message:'SYNC_FAILED');process.exitCode=1});
