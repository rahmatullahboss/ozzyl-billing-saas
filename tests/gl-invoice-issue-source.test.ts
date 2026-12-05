import test from 'node:test';
import assert from 'node:assert/strict';
import {proposeInvoiceIssueJournal,readInvoiceIssueSourceTx,type InvoiceIssueSource,type InvoiceIssueMapping} from '../src/retail/gl-invoice-issue-source.js';
import {compareJournalReceipt,type JournalAccount} from '../src/retail/gl-journal-proposal.js';
import type {G16Principal,G16Tx} from '../src/branch/g16-common.js';
const shop='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
const ids=['33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555'];
const keys=['RECEIVABLE','SALES_REVENUE','SALES_TAX_PAYABLE'] as const;
const kinds=['ASSET','REVENUE','LIABILITY'] as const;
const chart:JournalAccount[]=ids.map((id,i)=>({id,shopId:shop,code:keys[i],name:keys[i],kind:kinds[i],active:true,revision:'1'}));
const mapping:InvoiceIssueMapping={shopId:shop,slots:Object.fromEntries(keys.map((k,i)=>[k,{accountId:ids[i],accountRevision:'1'}]))};
const s:InvoiceIssueSource={shopId:shop,invoiceId:'66666666-6666-4666-8666-666666666666',status:'POSTED',trackedOrder:false,
 issuedAt:'2026-12-04T18:00:00.000001Z',issuedDay:'2026-12-05',totalMinor:'9450',discountMinor:'1000',
 lines:[{id:'77777777-7777-4777-8777-777777777777',totalMinor:'6000'},{id:'88888888-8888-4888-8888-888888888888',totalMinor:'4000'}],
 tax:{subtotalMinor:'9000',taxMinor:'450',totalMinor:'9450',policyVersion:'1',rateBps:500,calculationMode:'EXCLUSIVE'}};
test('invoice with discount and recorded tax balances gross receivable, net revenue and tax liability exactly',()=>{
 const r=proposeInvoiceIssueJournal(s,mapping,chart);
 assert.equal(r.status,'PROPOSED');assert.equal(r.proposal!.effectiveDay,'2026-12-05');
 assert.deepEqual(r.proposal!.lines.map(l=>[l.side,l.accountId,l.amountMinor]),[['DEBIT',ids[0],'9450'],['CREDIT',ids[1],'9000'],['CREDIT',ids[2],'450']]);
 assert.equal(r.check!.debitMinor,'9450');assert.equal(r.check!.creditMinor,'9450');
 assert.equal(r.canPostJournal,false);assert.equal(r.physicalCogsPosted,false);assert.equal(r.taxComplianceVerified,false);
});
test('legacy tax-free invoice requires exact reconciliation and does not require tax mapping',()=>{
 const m={...mapping,slots:{RECEIVABLE:mapping.slots.RECEIVABLE,SALES_REVENUE:mapping.slots.SALES_REVENUE}};
 const clean={...s,tax:null,totalMinor:'9000'};
 assert.equal(proposeInvoiceIssueJournal(clean,m,chart).proposal!.lines.length,2);
 assert.equal(proposeInvoiceIssueJournal({...clean,totalMinor:'9450'},m,chart).status,'BLOCKED');
});
test('integer precision above JS safe range and half-up recorded tax rounding',()=>{
 const high={...s,tax:null,discountMinor:'1',totalMinor:'9007199254740993',lines:[{...s.lines[0],totalMinor:'9007199254740994'}]};
 assert.equal(proposeInvoiceIssueJournal(high,mapping,chart).check!.creditMinor,high.totalMinor);
 const half={...s,discountMinor:'0',totalMinor:'2',lines:[{...s.lines[0],totalMinor:'1'}],tax:{subtotalMinor:'1',taxMinor:'1',totalMinor:'2',policyVersion:'1',rateBps:5000,calculationMode:'EXCLUSIVE'}};
 assert.equal(proposeInvoiceIssueJournal(half,mapping,chart).status,'PROPOSED');
});
test('missing lines, duplicate line identity, wrong tax snapshot, excessive discount and overflow fail closed',()=>{
 const variants=[{lines:[]},{lines:[s.lines[0],s.lines[0]]},{discountMinor:'10001'},{totalMinor:'0'},
 {lines:[{...s.lines[0],totalMinor:'9223372036854775808'}]},
 {tax:{...s.tax!,taxMinor:'451'}},{tax:{...s.tax!,rateBps:501}},{tax:{...s.tax!,subtotalMinor:'8999'}},
 {tax:{...s.tax!,calculationMode:'INCLUSIVE'}},{tax:{...s.tax!,policyVersion:'-1'}},
 {lines:Array.from({length:1001},()=>s.lines[0])}];
 for(const patch of variants)assert.equal(proposeInvoiceIssueJournal({...s,...patch},mapping,chart).status,'BLOCKED');
});
test('lifecycle and date restrictions prevent treating unfulfilled orders or corrections as fresh revenue',()=>{
 for(const patch of [{trackedOrder:true},{status:'VOIDED'},{status:'REFUNDED'},{issuedDay:'2026-12-04'},
 {issuedAt:'2026-12-04T24:00:00.000000Z'},{issuedDay:'2026-02-30'}])
  assert.equal(proposeInvoiceIssueJournal({...s,...patch},mapping,chart).status,'BLOCKED');
});
test('source identity stable under reordered lines, changed canonical invoice payload conflicts',()=>{
 const a=proposeInvoiceIssueJournal(s,mapping,chart).check!;
 const b=proposeInvoiceIssueJournal({...s,lines:[...s.lines].reverse()},mapping,chart).check!;
 assert.equal(compareJournalReceipt(b,{sourceKey:a.sourceKey!,proposalDigest:a.proposalDigest!}),'EXACT_REPLAY');
 const changed=proposeInvoiceIssueJournal({...s,lines:[{...s.lines[0],totalMinor:'5999'},{...s.lines[1],totalMinor:'4001'}]},mapping,chart).check!;
 assert.equal(changed.sourceKey,a.sourceKey);
 assert.equal(compareJournalReceipt(changed,{sourceKey:a.sourceKey!,proposalDigest:a.proposalDigest!}),'SOURCE_CONFLICT');
});
test('no implicit account mapping, wrong kind, inactive, stale or foreign account',()=>{
 for(const c of [chart.map(x=>({...x,active:false})),chart.map(x=>({...x,revision:'2'})),chart.map(x=>({...x,shopId:other})),chart.map(x=>({...x,kind:'ASSET' as const}))])
  assert.equal(proposeInvoiceIssueJournal(s,mapping,c).status,'BLOCKED');
 assert.equal(proposeInvoiceIssueJournal(s,{...mapping,shopId:other},chart).status,'BLOCKED');
 assert.equal(proposeInvoiceIssueJournal(s,{...mapping,slots:{...mapping.slots,SALES_TAX_PAYABLE:undefined}},chart).status,'BLOCKED');
});
test('reader reuses G16 Owner proof, exact same-tenant joins, bounded original lines and no payment aggregation',async()=>{
 const calls:{sql:string;args:unknown[]}[]=[];
 const tx={query:async(sql:string,args:unknown[]=[])=>{
  calls.push({sql,args});return {rows:calls.length===1?[{scope:shop}]:calls.length===2?[]:[s]};
 }} as unknown as G16Tx;
 const p={actor:{shopId:shop,id:ids[0],role:'OWNER'},sessionHash:'test-only'} as G16Principal;
 assert.deepEqual(await readInvoiceIssueSourceTx(tx,p,s.invoiceId),s);
 assert.equal(calls[1].args[4],true);assert.deepEqual(calls[2].args,[shop,s.invoiceId]);
 assert.match(calls[2].sql,/t.shop_id=i.shop_id AND t.invoice_id=i.id/);
 assert.match(calls[2].sql,/LIMIT 1001/);
 assert.doesNotMatch(calls[2].sql,/invoice_payments|INSERT|UPDATE|DELETE/i);
 await assert.rejects(readInvoiceIssueSourceTx(tx,p,'bad-id'),/GL_INVALID_INVOICE_ID/);
});
