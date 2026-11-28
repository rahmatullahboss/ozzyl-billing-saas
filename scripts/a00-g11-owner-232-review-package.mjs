/**
 * A00 review-only, forward-only G11 Marketing least-privilege ACL successor.
 * 87 immutable registered + already pinned 144 proposed + ONE new review-only
 * candidate 246. Neither canonical manifest nor live DB is changed.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.notEqual(process.env.NODE_ENV,'production');
const previousPath='docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json';
const targetPath='docs/coordination/tasks/A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json';
const sourcePath='sql/review/a00_g11_marketing_scoped_owner_acl_UNNUMBERED.sql';
const filename='246_a00_g11_marketing_scoped_owner_acl.sql';
const read=p=>readFileSync(join(root,p));
const sha=b=>createHash('sha256').update(b).digest('hex');
const gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const base=JSON.parse(read(previousPath));
assert.equal(base.registered.length,87);
assert.equal(base.forward.length,144);
assert.equal(base.targetRange.last,245);
assert.equal(base.forward.at(-1).proposedNumber,245);
assert.equal(base.productionSqlAuthorized,false);
assert.equal(base.a00NumberReservationApproved,false);
assert.equal(base.decision,'ADMISSION_HOLD');
for(const r of base.registered)assert.equal(sha(read(r.path)),r.sha256,'Historical source changed: '+r.path);
for(const r of base.forward)assert.equal(sha(read(r.sourcePath)),r.sourceSha256,'Proposed source changed: '+r.sourcePath);
assert.ok(!base.forward.some(r=>r.proposedFilename===filename||r.sourcePath===sourcePath||r.proposedNumber===246));
const bytes=read(sourcePath),sql=bytes.toString('utf8');
for(const marker of [
 'GRANT SELECT ON public.pos_sms_owner_membership',
 'REVOKE SELECT ON public.shops,public.memberships',
 'CREATE OR REPLACE FUNCTION public.g11_campaign_insert_owner',
 'G11_MARKETING_OWNER_SCOPE_ACL_UNSAFE'
])assert.ok(sql.includes(marker),'Missing least-privilege marker '+marker);
assert.doesNotMatch(sql,/(?:^|\n)\s*(?:BEGIN|COMMIT)\s*;/i);
const last={
 order:232,forwardOrder:145,proposedNumber:246,proposedFilename:filename,
 sourcePath,sourceSha256:sha(bytes),sha256:sha(bytes),gitBlob:gitBlob(bytes),
 bytes:bytes.length,strippedSourceTransaction:false,
 sourceKind:'A00_G11_MARKETING_SCOPED_OWNER_READ_CORRECTION',
 admission:'A00_G11_OWNER_AND_INDEPENDENT_REVIEW_NOT_ADMITTED'
};
const packet={
 ...base,reviewDate:'2026-11-29',baseSha:'d62e3bc0233f5f05f1f69ce78efd0e31ed9663b7',
 derivedFrom:previousPath,targetRange:{first:102,last:246},
 reviewStatus:'A00_G11_SCOPED_OWNER_ACL_DISPOSABLE_QA_OWNER_AND_INDEPENDENT_APPROVAL_REQUIRED',
 addedG11OwnerAcl:{
  proposedNumber:246,after:245,usesRegisteredScopedView:'100_pos_sms_restricted_roles.sql',
  sourcePath,removesGlobalShopsAndMembershipsRead:true,
  requiresApplicationSources:['src/g11-campaign-store.ts','src/g11-durable-schedule.ts',
   'src/g11-campaign-control.ts','src/g11-shop-dispatch-policy.ts']
 },
 registered:base.registered,forward:[...base.forward,last],
 decision:'ADMISSION_HOLD',productionSqlAuthorized:false,a00NumberReservationApproved:false,
 instructions:'Review-only 232 packet. Do not register 246, grant marketing writer credential, activate SMS, or execute live SQL until exact-SHA independent and owner acceptance.'
};
assert.equal(packet.forward.length,145);
assert.ok(packet.forward.every((r,i)=>r.proposedNumber===102+i&&r.forwardOrder===i+1));
const output=JSON.stringify(packet,null,2)+'\n';
if(process.argv.includes('--build'))writeFileSync(join(root,targetPath),output,{flag:'wx'});
else {
 assert.ok(existsSync(join(root,targetPath)),'Review manifest missing. Build once in task branch.');
 assert.equal(read(targetPath).toString('utf8'),output,'Pinned 232 review packet drift');
}
const stageArg=process.argv.find(x=>x.startsWith('--stage='));
if(stageArg){
 const dir=resolve(stageArg.slice('--stage='.length));
 assert.ok(dir.startsWith('/tmp/ozzyl-agent6-'),'Disposable staging path required');
 const child=spawnSync(process.execPath,['scripts/a00-g11-g16-231-review-package.mjs','--stage='+dir],
  {cwd:root,encoding:'utf8',timeout:30000,env:{...process.env,NODE_ENV:'test'}});
 assert.equal(child.status,0,child.stderr||child.stdout);
 const staged=JSON.parse(readFileSync(join(dir,'ordered-manifest.json'),'utf8'));
 assert.equal(staged.forward.length,144);
 assert.deepEqual(staged.forward.map(x=>x.sha256),base.forward.map(x=>x.sha256));
 writeFileSync(join(dir,'sql',filename),bytes);
 writeFileSync(join(dir,'ordered-manifest.json'),output);
 console.log('A00_G11_OWNER_232_DISPOSABLE_STAGE_PASS');
}
console.log('A00_G11_OWNER_232_REVIEW_PACKET_PASS '+JSON.stringify({
 registered:87,previousProposed:144,newProposed:145,total:232,lastNumber:246,
 productionSqlAuthorized:false
}));
