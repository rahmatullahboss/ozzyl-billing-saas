/** PRC01 guarded build: creates a NEW image, does not touch running containers. */
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
const root=process.cwd(),previous='ozzyl-billing:gl05bn-receipt-picker-20261211';
const candidate='ozzyl-billing:prc01-global-price-20261211';
const read=(program,args)=>execFileSync(program,args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
const inspect=id=>JSON.parse(read('docker',['inspect',id]))[0];
const head=read('git',['rev-parse','HEAD']),origin=read('git',['rev-parse','origin/main']);
assert.equal(head,origin,'REVIEWED_MAIN_REQUIRED');
assert.equal(read('git',['status','--porcelain']),'','UNCOMMITTED_SOURCE_FORBIDDEN');
const current=inspect('ozzyl-billing-app-1');
assert.equal(current.Config.Image,previous,'LIVE_IMAGE_DRIFT');
assert.equal(current.State.Health?.Status,'healthy','APP_UNHEALTHY');
assert.equal(inspect('ozzyl-billing-postgres-1').State.Health?.Status,'healthy','PG_UNHEALTHY');
const inherited=inspect(previous).Config.Labels??{};
assert.equal(inherited['org.ozzyl.inventory.g07-build'],'true');
assert.equal(inherited['org.ozzyl.inventory.g08-build'],'true');
const args=['build','--pull=false','--build-arg','VITE_ENABLE_G07_CYCLE_COUNT=true',
 '--build-arg','VITE_ENABLE_G08_PRODUCT_VARIANTS=true','--label','org.opencontainers.image.revision='+head,
 '--label','org.ozzyl.prc01.global-price=true'];
for(const [k,v]of Object.entries(inherited))if(k.startsWith('org.ozzyl.')&&k!=='org.ozzyl.prc01.global-price')
 args.push('--label',k+'='+v);
args.push('-f','Dockerfile.pilot','-t',candidate,'.');
console.log('PRC01_IMAGE_BUILD_SOURCE',head,'HISTORICAL_LABELS_PRESERVED',Object.keys(inherited).length);
const built=spawnSync('docker',args,{cwd:root,stdio:'inherit',timeout:280000});
assert.equal(built.status,0,'PRC01_DOCKER_BUILD_FAILED');
const image=inspect(candidate);
assert.equal(image.Config.Labels?.['org.opencontainers.image.revision'],head);
assert.equal(image.Config.Labels?.['org.ozzyl.prc01.global-price'],'true');
for(const [k,v]of Object.entries(inherited))if(k.startsWith('org.ozzyl.'))
 assert.equal(image.Config.Labels?.[k],v,'RELEASE_PARENT_LABEL_DRIFT_'+k);
console.log(JSON.stringify({status:'PRC01_CANDIDATE_IMAGE_PASS',image:candidate,sourceSha:head,
 inheritedLabelsVerified:true,runningImageUnchanged:inspect('ozzyl-billing-app-1').Config.Image===previous}));
