import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {reconcileCogsJournal,attachRecomputedCogsDigest,type CogsJournalRecord} from '../src/retail/gl-cogs-journal-reconciliation.js';
import type {CogsAdmission} from '../src/retail/gl-cogs-source-admission.js';

const shop=randomUUID(),invoiceId=randomUUID(),issue=randomUUID(),cogs=randomUUID();
const src:CogsAdmission={mode:'COGS_SOURCE_ADMISSION_ONLY',status:'SOURCE_VERIFIED',
 invoiceId,sourceCostMinor:'801',lineCount:1,eventCount:1,blockers:[],
 invoiceJournalConfirmed:false,canPostJournal:false,inventoryLedgerReconciled:false,returnsCovered:false};
const journal:CogsJournalRecord={
 issueJournalId:issue,issueEffectiveDay:'2026-12-05',issueAuditCount:'1',
 cogsJournalId:cogs,cogsEffectiveDay:'2026-12-05',
 cogsSourceKind:'SALE_COGS_VERIFIED',cogsSourceId:invoiceId,
 cogsSourceDigest:'a'.repeat(64),cogsReceiptDigest:'b'.repeat(64),
 cogsDebitMinor:'801',cogsCreditMinor:'801',cogsAuditCount:'1',
 cogsLines:[
  {lineId:'original-cogs-expense',side:'DEBIT',accountId:randomUUID(),
    accountKind:'EXPENSE',accountRevision:'1',amountMinor:'801'},
  {lineId:'inventory-cost-outflow',side:'CREDIT',accountId:randomUUID(),
    accountKind:'ASSET',accountRevision:'3',amountMinor:'801'}]
};
test('exact COGS recorded amount and immutable audit match is only limited proof',()=>{
 const a=reconcileCogsJournal(src,journal);
 assert.equal(a.status,'POSTED_AMOUNT_AND_AUDIT_MATCH_DIGEST_UNCHECKED');
 assert.equal(a.bookedAmountAndAuditMatch,true);
 assert.equal(a.originalJournalDigestRecomputed,false);
 assert.equal(a.inventoryAssetBalanceReconciled,false);
 assert.equal(a.canPostJournal,false);
 assert.equal(a.financialStatementsCertified,false);
 assert.equal(a.returnsCovered,false);
});
test('verified original stock cost but invoice issue not posted',()=>{
 const q={...journal,issueJournalId:null,issueEffectiveDay:null,issueAuditCount:'0',
  cogsJournalId:null,cogsLines:null};
 assert.equal(reconcileCogsJournal(src,q).status,'ORIGINAL_INVOICE_NOT_POSTED');
 assert.equal(reconcileCogsJournal(src,{...q,issueJournalId:issue,issueEffectiveDay:'2026-12-05',issueAuditCount:'1'}).status,'COGS_NOT_POSTED');
});
test('unknown cost fails closed even if journal is otherwise balanced',()=>{
 const bad={...src,status:'BLOCKED' as const,sourceCostMinor:null,
  blockers:['ORIGINAL_COGS_EVIDENCE_UNVERIFIED']};
 assert.equal(reconcileCogsJournal(bad,journal).status,'BOOKED_SOURCE_MISMATCH');
 assert.equal(reconcileCogsJournal(bad,{...journal,cogsJournalId:null}).status,'SOURCE_UNVERIFIED');
});
test('journal tamper, audit loss, source ID mismatch, day difference and wrong kind never qualify',()=>{
 const mutations=[
  {...journal,cogsDebitMinor:'802'}, {...journal,cogsCreditMinor:'802'},
  {...journal,cogsAuditCount:'0'}, {...journal,issueAuditCount:'0'},
  {...journal,cogsSourceId:randomUUID()}, {...journal,cogsEffectiveDay:'2026-12-04'},
  {...journal,cogsSourceKind:'JOURNAL_REVERSAL'},
  {...journal,cogsSourceDigest:'not-sha'}, {...journal,cogsReceiptDigest:'invalid'},
  {...journal,cogsLines:[]},{...journal,cogsLines:journal.cogsLines&&
    (journal.cogsLines as any[]).map((l,i)=>i===0?{...l,side:'CREDIT'}:l)},
  {...journal,cogsLines:journal.cogsLines&&
    (journal.cogsLines as any[]).map((l,i)=>i===1?{...l,accountKind:'LIABILITY'}:l)},
  {...journal,cogsLines:journal.cogsLines&&
    (journal.cogsLines as any[]).map((l,i)=>i===1?{...l,accountId:(journal.cogsLines as any[])[0].accountId}:l)}
 ];
 for(const m of mutations){
  const a=reconcileCogsJournal(src,m);
  assert.equal(a.status,'BOOKED_SOURCE_MISMATCH',JSON.stringify(m));
 }
});
test('no source proof with no actual journal cannot imply zero COGS',()=>{
 const q={...journal,cogsJournalId:null,cogsSourceDigest:null,cogsLines:null};
 const bad={...src,status:'BLOCKED' as const,sourceCostMinor:null,
  blockers:['SALE_EVENTS_INCOMPLETE']};
 const out=reconcileCogsJournal(bad,q);
 assert.equal(out.journal,null);
 assert.equal(out.source.sourceCostMinor,null);
 assert.equal(out.bookedAmountAndAuditMatch,false);
});
