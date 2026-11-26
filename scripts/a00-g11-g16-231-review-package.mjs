/**
 * A00 REVIEW-ONLY G11/G16 cross-module Finance/RLS reconciliation extension.
 * Source: existing complete 230 reviewed proposal, plus only proposed 245.
 *
 * Default validates exact SHA-pinned source; --build writes review JSON only;
 * --stage writes only /tmp/ozzyl-agent6-* disposable schema files.
 * Does not mutate src/migration-manifest.ts, historical or live SQL.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {basename,join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.notEqual(process.env.NODE_ENV,'production','Never stage or admit production here');
const previousPath='docs/coordination/tasks/AGENT6-COMPLETE-V1-FORWARD-MANIFEST-20261126.json';
const proposedPath='docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json';
const sourcePath='sql/review/a00_g11_g16_loyalty_trigger_read_boundary_UNNUMBERED.sql';
const load=path=>readFileSync(join(root,path));
const sha=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const old=JSON.parse(load(previousPath));
assert.equal(old.registered.length,87);
assert.equal(old.forward.length,143);
assert.equal(old.targetRange.first,102);
assert.equal(old.targetRange.last,244);
assert.equal(old.productionSqlAuthorized,false);
assert.equal(old.a00NumberReservationApproved,false);
assert.equal(old.decision,'ADMISSION_HOLD');
for(const r of old.registered) assert.equal(sha(load(r.path)),r.sha256,'History drift '+r.path);
for(const r of old.forward) assert.equal(sha(load(r.sourcePath)),r.sourceSha256,'Forward drift '+r.sourcePath);
const bytes=load(sourcePath);
const sql=bytes.toString('utf8');
assert.match(sql,/GRANT SELECT \(shop_id,id,source_invoice_id,customer_id,kind,source_event_id\)/);
assert.match(sql,/TO ozzyl_g16_bill_poster/);
assert.match(sql,/FORCE_RLS_REQUIRED/);
assert.match(sql,/G11_LOYALTY_CLOSED_WITHOUT_FULL_REVERSAL/);
assert.match(sql,/UNEXPECTED_SENSITIVE_COLUMN_READ/);
assert.doesNotMatch(sql,/\bSECURITY\s+DEFINER\b\s+SET/i);
assert.doesNotMatch(sql,/^GRANT\s+(?:ALL|INSERT|UPDATE|DELETE)\s+/mi);
assert.doesNotMatch(sql,/^ALTER\s+TABLE\s+.*DISABLE\s+ROW\s+LEVEL\s+SECURITY/mi);
assert.doesNotMatch(sql,/^BEGIN;\s*$/m);
assert.doesNotMatch(sql,/^COMMIT;\s*$/m);
const filename='245_a00_g11_g16_closed_invoice_read_boundary.sql';
assert.ok(!old.registered.some(x=>x.filename===filename));
assert.ok(!old.forward.some(x=>x.proposedNumber===245||x.proposedFilename===filename||x.sourcePath===sourcePath));
const appended={
 order:231,forwardOrder:144,proposedNumber:245,proposedFilename:filename,
 sourcePath,sha256:sha(bytes),sourceSha256:sha(bytes),gitBlob:blob(bytes),
 bytes:bytes.length,strippedSourceTransaction:false,
 sourceKind:'G11_G16_MINIMAL_TRIGGER_READ_ROLE_RECONCILIATION',
 admission:'A00_FINANCE_AND_G11_OWNER_REVIEW_NOT_ADMITTED'
};
const proposed={...old,reviewDate:'2026-11-27',
 baseSha:'ee443ea02cb8d53274ae934b967dd994c3236abd',
 derivedFrom:previousPath,targetRange:{first:102,last:245},
 reviewStatus:'G11_G16_42501_REPRODUCED_MINIMAL_COLUMN_ACL_QA_PASS_OWNER_REVIEW_REQUIRED',
 addedG11G16:{proposedNumber:245,after:244,requires:['G11_237','G16_236'],
  rootCause:'G11 deferred invoice closure guard reads points table under restricted original G16 bill-poster',
  noGrantToGenericApp:true,roleNoLogin:true,forceRlsPreserved:true},
 registered:old.registered,forward:[...old.forward,appended],
 decision:'ADMISSION_HOLD',productionSqlAuthorized:false,a00NumberReservationApproved:false,
 instructions:'Review-only 231 extension. Do not register 245 or execute live SQL until finance, G11 owner, tenant/RLS, installation lineage, final exact-SHA approval.'
};
assert.equal(proposed.forward.length,144);
assert.ok(proposed.forward.every((x,i)=>x.proposedNumber===102+i&&x.forwardOrder===i+1));
assert.deepEqual(proposed.forward.slice(0,143).map(x=>x.sha256),old.forward.map(x=>x.sha256));
const output=JSON.stringify(proposed,null,2)+'\n';
if(process.argv.includes('--build')) writeFileSync(join(root,proposedPath),output);
else {
 assert.ok(existsSync(join(root,proposedPath)),'Run --build in review-only worktree');
 assert.equal(load(proposedPath).toString('utf8'),output,'Review packet drifted');
}
const stageArg=process.argv.find(x=>x.startsWith('--stage='));
if(stageArg){
 const dir=resolve(stageArg.slice('--stage='.length));
 assert.ok(dir.startsWith('/tmp/ozzyl-agent6-'),'Staging outside approved disposable path denied');
 const r=spawnSync(process.execPath,['scripts/agent6-entire-v1-migration-package.mjs','--stage='+dir],
  {cwd:root,encoding:'utf8',timeout:30000,env:{...process.env,NODE_ENV:'test'}});
 assert.equal(r.status,0,r.stderr||r.stdout);
 const staged=JSON.parse(readFileSync(join(dir,'ordered-manifest.json'),'utf8'));
 assert.equal(staged.forward.length,143);
 assert.deepEqual(staged.forward.map(x=>x.sha256),old.forward.map(x=>x.sha256));
 writeFileSync(join(dir,'sql',filename),bytes);
 writeFileSync(join(dir,'ordered-manifest.json'),output);
 console.log('A00_G11_G16_231_DISPOSABLE_STAGE_PASS '+JSON.stringify({total:231,sourceCount:1,production:false}));
}
console.log('A00_G11_G16_231_REVIEW_PACKAGE_PASS '+JSON.stringify({
 original:87,previousForward:143,newForward:144,total:231,
 proposedNumber:245,sourceSha256:appended.sha256,
 productionSqlAuthorized:false,admission:'HOLD'
}));
