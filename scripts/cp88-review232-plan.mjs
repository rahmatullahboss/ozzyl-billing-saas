/** CP88 review-only 232 plan. No production registry, SQL admission or live DB writes. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFileSync,mkdtempSync,mkdirSync,copyFileSync,writeFileSync,symlinkSync,realpathSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validate232Proposal} from './a00-v1-232-reconcile-installations-offline.mjs';
import {expectedManifestFiles} from './cp87-backup-evidence.mjs';
import {assertDealerRecoveryLineage} from './cp88-candidate-recovery-lineage.mjs';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const packetPath='docs/coordination/tasks/A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json';
const prefixPath='docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json';
const sha=b=>createHash('sha256').update(b).digest('hex');
export function loadCP88Review232Plan(){
 const packet=JSON.parse(readFileSync(join(root,packetPath),'utf8'));
 const prefix=JSON.parse(readFileSync(join(root,prefixPath),'utf8'));
 assert.deepEqual(validate232Proposal(packet,prefix),[],'CP88 review packet/source identity invalid');
 const sourceManifest=readFileSync(join(root,'src/migration-manifest.ts'),'utf8');
 const registered=packet.registered.map(x=>x.filename);
 assert.deepEqual(expectedManifestFiles(sourceManifest).slice(0,registered.length),registered,
  'CP88 historical manifest prefix must equal reviewed 87');
 assertDealerRecoveryLineage(registered.slice(0,72));
 const files=[...registered,...packet.forward.map(x=>x.proposedFilename)];
 const checksums=[...packet.registered,...packet.forward].map(x=>x.sha256);
 assert.equal(files.length,232);
 assert.equal(new Set(files).size,232);
 return {packet,files,checksums,sourceManifest};
}
// Separate review-only modes: a 232 receipt can never qualify PG247/PG248.
export function cp88ReviewCount(env=process.env){
 const v232=env.CP88_REVIEW_232_QA==='YES',v234=env.CP88_REVIEW_234_QA==='YES';
 assert.ok(!(v232&&v234),'Select exactly one CP88 review mode');
 return v234?234:v232?232:0;
}
const PG234_SUFFIX=Object.freeze([
 {source:'sql/review/a00_pg247_pharmacy_original_return_after_refund_236_UNNUMBERED.sql',
  filename:'247_a00_pg247_pharmacy_original_return_after_refund_236.sql',
  checksum:'efc33db06db5629bd97b5275d1d5e6316a0c303c5fe0254b4384047f7dcea58f'},
 {source:'sql/review/a00_pg248_serial_partial_return_trusted_writer_UNNUMBERED.sql',
  filename:'248_a00_pg248_serial_partial_return_trusted_writer.sql',
  checksum:'d1483898ccb843c07482ade8a86c2f5372d480cf42578093db6ae663fa3ade15'}
]);
export function loadCP88ReviewPlan(count){
 assert.ok(count===232||count===234,'Unsupported CP88 review plan');
 const original=loadCP88Review232Plan();
 if(count===232)return {...original,reviewCount:232,additions:[]};
 for(const item of PG234_SUFFIX){
   const bytes=readFileSync(join(root,item.source));
   assert.equal(sha(bytes),item.checksum,'CP88 PG234 source checksum drift: '+item.filename);
   assert.doesNotMatch(bytes.toString('utf8'),/(?:^|\r?\n)\s*(?:BEGIN|COMMIT)\s*;/i);
 }
 const files=[...original.files,...PG234_SUFFIX.map(x=>x.filename)];
 const checksums=[...original.checksums,...PG234_SUFFIX.map(x=>x.checksum)];
 assert.equal(files.length,234);assert.equal(new Set(files).size,234);
 return {...original,files,checksums,reviewCount:234,additions:PG234_SUFFIX};
}
export function stageCP88Review232(plan){
 const count=cp88ReviewCount();
 assert.ok(count===232||count===234,'Explicit CP88 review opt-in required');
 const pinned=loadCP88ReviewPlan(count);
 assert.deepEqual(plan.files,pinned.files);
 assert.deepEqual(plan.checksums,pinned.checksums);
 assert.deepEqual(plan.packet,pinned.packet);
 assert.equal(plan.sourceManifest,pinned.sourceManifest);
 assert.equal(plan.reviewCount??232,count);
 assert.equal(process.env.CP88_R2_QA_READONLY,'YES');
 assert.equal(process.env.NODE_ENV,'test');
 assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
 const stage=mkdtempSync('/tmp/ozzyl-agent6-cp88-');
 try{
  const result=spawnSync(process.execPath,['scripts/a00-g11-owner-232-review-package.mjs','--stage='+stage],{
   cwd:root,encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024,
   env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'test'}
  });
  assert.equal(result.status,0,'CP88 reviewed 232 staging failed');
  assert.deepEqual(JSON.parse(readFileSync(join(stage,'ordered-manifest.json'),'utf8')),plan.packet);
  const runtime=join(stage,'runtime'),src=join(runtime,'src'),sql=join(runtime,'sql');
  mkdirSync(src,{recursive:true});mkdirSync(sql);
  writeFileSync(join(runtime,'package.json'),JSON.stringify({type:'module'}));
  symlinkSync(realpathSync(join(root,'node_modules')),join(runtime,'node_modules'),'dir');
  for(const name of ['migrate.ts','config.ts'])copyFileSync(join(root,'src',name),join(src,name));
  for(const [i,name] of plan.files.entries()){
   const addition=pinned.additions.find(x=>x.filename===name);
   const from=addition?join(root,addition.source):join(stage,'sql',name);
   assert.equal(sha(readFileSync(from)),plan.checksums[i],'CP88 staged SQL checksum drift: '+name);
   copyFileSync(from,join(sql,name));
  }
  const pattern=/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/;
  assert.equal((plan.sourceManifest.match(pattern)||[]).length,1);
  writeFileSync(join(src,'migration-manifest.ts'),plan.sourceManifest.replace(pattern,
   'export const MIGRATION_FILES='+JSON.stringify(plan.files,null,1)+' as const;'));
  return {stage,runtime};
 }catch(error){rmSync(stage,{recursive:true,force:true});throw error;}
}
