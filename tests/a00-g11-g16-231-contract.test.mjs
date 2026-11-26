import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';

const root=resolve(new URL('..',import.meta.url).pathname);
const bytes=path=>readFileSync(join(root,path));
const read=path=>JSON.parse(bytes(path));
const sha=b=>createHash('sha256').update(b).digest('hex');
const old=read('docs/coordination/tasks/AGENT6-COMPLETE-V1-FORWARD-MANIFEST-20261126.json');
const next=read('docs/coordination/tasks/A00-G11-G16-231-REVIEW-MANIFEST-20261127.json');
const last=next.forward.at(-1);
test('only one proposed 245 follows the original immutable 230 ledger without silently admitting it',()=>{
 assert.equal(old.registered.length,87);
 assert.equal(old.forward.length,143);
 assert.equal(next.registered.length,87);
 assert.equal(next.forward.length,144);
 assert.equal(next.targetRange.last,245);
 assert.deepEqual(next.registered,old.registered);
 assert.deepEqual(next.forward.slice(0,143),old.forward);
 assert.equal(last.proposedNumber,245);
 assert.equal(last.forwardOrder,144);
 assert.equal(last.order,231);
 assert.equal(next.decision,'ADMISSION_HOLD');
 assert.equal(next.productionSqlAuthorized,false);
 assert.equal(next.a00NumberReservationApproved,false);
});
test('source and every prior historical/proposal checksum pin exactly',()=>{
 for(const row of next.registered)assert.equal(sha(bytes(row.path)),row.sha256);
 for(const row of next.forward)assert.equal(sha(bytes(row.sourcePath)),row.sourceSha256);
 assert.equal(sha(bytes(last.sourcePath)),last.sha256);
 assert.ok(last.sourcePath.startsWith('sql/review/'),'Keep earlier audited 26-source candidate namespace immutable');
});
test('least privilege only: six G11 identity columns for restricted G16 role, FORCE RLS and sensitive column denials',()=>{
 const sql=bytes(last.sourcePath).toString('utf8');
 const grant=sql.match(/^GRANT SELECT \(([^)]+)\)\s*\n ON public\.g11_points_events TO ozzyl_g16_bill_poster;/m);
 assert.ok(grant,'Only one six-column G11 read grant must be present');
 const columns=grant[1].split(',').map(x=>x.trim()).sort();
 assert.deepEqual(columns,['customer_id','id','kind','shop_id','source_event_id','source_invoice_id']);
 assert.equal((sql.match(/^\s*GRANT /gm)||[]).length,1);
 for(const pattern of [/FORCE_RLS_REQUIRED/,/G11_LOYALTY_CLOSED_WITHOUT_FULL_REVERSAL/,
  /UNEXPECTED_SENSITIVE_COLUMN_READ/,/FINANCIAL_WRITER_OR_ROLE_ESCALATION/,
  /policyname='g11_points_events_scope'/, /rolcanlogin/])
   assert.match(sql,pattern);
 assert.doesNotMatch(sql,/^\s*(?:ALTER\s+TABLE\s+\S+\s+DISABLE\s+ROW|GRANT\s+(?:ALL|UPDATE|INSERT|DELETE)|ALTER\s+FUNCTION\s+\S+\s+OWNER)/mi);
});
test('review-only packet never changes active schema source or activates marketing/SMS',()=>{
 assert.equal(next.registered.length+next.forward.length,231);
 assert.ok(next.forward.every((x,i)=>x.proposedNumber===102+i));
 assert.ok(next.addedG11G16.noGrantToGenericApp);
 assert.ok(next.addedG11G16.forceRlsPreserved);
 assert.ok(next.instructions.includes('Do not register 245'));
 const source=bytes('scripts/a00-g11-g16-231-review-package.mjs').toString('utf8');
 assert.match(source,/--stage=/);
 assert.match(source,/startsWith\('\/tmp\/ozzyl-agent6-'\)/);
 assert.doesNotMatch(source,/live database|db:migrate:prod|wrangler d1 execute/);
});
