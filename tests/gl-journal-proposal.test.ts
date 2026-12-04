import test from 'node:test';
import assert from 'node:assert/strict';
import {checkJournalProposal,compareJournalReceipt,proposeJournalReversal,type JournalAccount,type JournalProposal} from '../src/retail/gl-journal-proposal.js';
const shop='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
const a='33333333-3333-4333-8333-333333333333',b='44444444-4444-4444-8444-444444444444';
const accounts:JournalAccount[]=[
 {id:a,shopId:shop,code:'CASH',name:'Cash',kind:'ASSET',active:true,revision:'1'},
 {id:b,shopId:shop,code:'SALES',name:'Sales',kind:'REVENUE',active:true,revision:'2'}
];
const amount='9007199254740993';
const draft=():JournalProposal=>({shopId:shop,effectiveDay:'2026-12-04',sourceKind:'TEST_SOURCE',
 sourceId:'event-1',sourceDigest:'a'.repeat(64),lines:[
  {lineId:'l1',accountId:a,accountRevision:'1',side:'DEBIT',amountMinor:amount},
  {lineId:'l2',accountId:b,accountRevision:'2',side:'CREDIT',amountMinor:amount}
 ]});
test('exact balanced proposal above JS safe integer, never posting authority',()=>{
 const result=checkJournalProposal(draft(),accounts);
 assert.equal(result.valid,true);assert.equal(result.debitMinor,amount);
 assert.equal(result.creditMinor,amount);assert.equal(result.canPostJournal,false);
});
test('stable receipt identity ignores line ordering but detects changed source payload',()=>{
 const d=draft(),first=checkJournalProposal(d,accounts);
 const receipt={sourceKey:first.sourceKey!,proposalDigest:first.proposalDigest!};
 assert.equal(compareJournalReceipt(checkJournalProposal({...d,lines:[...d.lines].reverse()},accounts),receipt),'EXACT_REPLAY');
 const changed=checkJournalProposal({...d,sourceDigest:'b'.repeat(64)},accounts);
 assert.equal(changed.sourceKey,first.sourceKey);
 assert.equal(compareJournalReceipt(changed,receipt),'SOURCE_CONFLICT');
 assert.equal(compareJournalReceipt(first,null),'NO_RECEIPT');
});
test('wrong shop account, inactive account and stale revision fail closed',()=>{
 const d=draft();
 assert.equal(checkJournalProposal(d,accounts.map(x=>({...x,shopId:other}))).valid,false);
 assert.equal(checkJournalProposal(d,accounts.map(x=>({...x,active:false}))).valid,false);
 assert.equal(checkJournalProposal(d,accounts.map(x=>({...x,revision:'3'}))).valid,false);
});
test('one-poisha imbalance and missing, zero, negative, fractional, overflow amounts rejected',()=>{
 const d=draft();
 for(const bad of ['','0','-1','1.2','9223372036854775808','9007199254740992']){
  const x={...d,lines:[{...d.lines[0],amountMinor:bad},d.lines[1]]};
  assert.equal(checkJournalProposal(x,accounts).valid,false);
 }
});
test('duplicate lines, duplicate tenant account, invalid date and forged source digest rejected',()=>{
 const d=draft();
 for(const x of [{...d,lines:[d.lines[0],{...d.lines[1],lineId:'l1'}]},
  {...d,effectiveDay:'2026-02-30'},{...d,sourceDigest:'unverified'}]){
  assert.equal(checkJournalProposal(x,accounts).valid,false);
 }
 assert.equal(checkJournalProposal(d,[...accounts,accounts[0]]).valid,false);
});
test('aggregate overflow rejects totals even though each line is bounded',()=>{
 const d=draft(),m='9223372036854775807';
 const x={...d,lines:[{...d.lines[0],amountMinor:m}, {...d.lines[1],amountMinor:m},
 {...d.lines[0],lineId:'l3',amountMinor:'1'},{...d.lines[1],lineId:'l4',amountMinor:'1'}]};
 assert.equal(checkJournalProposal(x,accounts).debitMinor,null);
});
test('reversal swaps immutable sides, binds original identity and permits historical inactive accounts',()=>{
 const d=draft(),v=checkJournalProposal(d,accounts);
 const original={journalId:'55555555-5555-4555-8555-555555555555',proposal:d,storedDigest:v.proposalDigest!};
 const historical=accounts.map(x=>({...x,active:false}));
 const r=proposeJournalReversal(original,historical,shop,'2026-12-05')!;
 assert.equal(r.check.valid,true);assert.equal(r.check.canPostJournal,false);
 assert.equal(r.proposal.lines[0].side,'CREDIT');assert.equal(r.proposal.lines[1].side,'DEBIT');
 assert.equal(r.proposal.lines[0].amountMinor,amount);assert.equal(r.proposal.sourceId,original.journalId);
 assert.equal(checkJournalProposal(r.proposal,accounts).valid,false);
 assert.equal(proposeJournalReversal(original,historical,other,'2026-12-05'),null);
 assert.equal(proposeJournalReversal(original,historical,shop,'2026-12-03'),null);
 assert.equal(proposeJournalReversal({...original,storedDigest:'c'.repeat(64)},historical,shop,'2026-12-05'),null);
 const again=proposeJournalReversal(original,historical,shop,'2026-12-06')!;
 assert.equal(r.check.sourceKey,again.check.sourceKey);
 assert.equal(compareJournalReceipt(again.check,{sourceKey:r.check.sourceKey!,proposalDigest:r.check.proposalDigest!}),'SOURCE_CONFLICT');
 assert.equal(proposeJournalReversal({...original,proposal:r.proposal,storedDigest:r.check.proposalDigest!},historical,shop,'2026-12-06'),null);
});
