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
 assert.deepEqual(expectedManifestFiles(sourceManifest),registered,'CP88 registered manifest must equal reviewed 87');
 assertDealerRecoveryLineage(registered.slice(0,72));
 const files=[...registered,...packet.forward.map(x=>x.proposedFilename)];
 const checksums=[...packet.registered,...packet.forward].map(x=>x.sha256);
 assert.equal(files.length,232);
 assert.equal(new Set(files).size,232);
 return {packet,files,checksums,sourceManifest};
}
export function stageCP88Review232(plan){
 assert.equal(process.env.CP88_REVIEW_232_QA,'YES');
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
   const from=join(stage,'sql',name);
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
