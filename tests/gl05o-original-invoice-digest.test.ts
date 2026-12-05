import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {reconcileCogsJournal,attachRecomputedCogsDigest,attachOriginalInvoiceDigest,
 type CogsJournalRecord} from '../src/retail/gl-cogs-journal-reconciliation.js';
import type {CogsAdmission} from '../src/retail/gl-cogs-source-admission.js';
const invoiceId=randomUUID(),issueId=randomUUID(),cogsId=randomUUID();
const source:CogsAdmission={mode:'COGS_SOURCE_ADMISSION_ONLY',status:'SOURCE_VERIFIED',
 invoiceId,sourceCostMinor:'999',lineCount:1,eventCount:1,blockers:[],
 invoiceJournalConfirmed:false,canPostJournal:false,inventoryLedgerReconciled:false,
 returnsCovered:false};
const record:CogsJournalRecord={issueJournalId:issueId,issueEffectiveDay:'2026-12-05',
 issueAuditCount:'1',cogsJournalId:cogsId,cogsEffectiveDay:'2026-12-05',
 cogsSourceKind:'SALE_COGS_VERIFIED',cogsSourceId:invoiceId,
 cogsSourceDigest:'a'.repeat(64),cogsReceiptDigest:'b'.repeat(64),
 cogsDebitMinor:'999',cogsCreditMinor:'999',cogsAuditCount:'1',
 cogsLines:[{lineId:'original-cogs-expense',side:'DEBIT',accountId:randomUUID(),
 accountKind:'EXPENSE',accountRevision:'1',amountMinor:'999'},
 {lineId:'inventory-cost-outflow',side:'CREDIT',accountId:randomUUID(),
 accountKind:'ASSET',accountRevision:'1',amountMinor:'999'}]};
const ready=()=>attachRecomputedCogsDigest(reconcileCogsJournal(source,record),record,
 {recomputedDigest:'a'.repeat(64),recomputedCostMinor:'999',
  sourceEventCount:1,sourceVerified:true,reason:null});
test('GL05O original invoice source replay: digest & audit both match, read-only',()=>{
 const x=attachOriginalInvoiceDigest(ready(),{recomputedDigest:'c'.repeat(64),
  storedDigest:'c'.repeat(64),sourceVerified:true,digestMatches:true,
  auditMatches:true,reason:null});
 assert.equal(x.status,'POSTED_INVOICE_AND_COGS_DIGESTS_MATCHED');
 assert.equal(x.originalInvoiceSourceReplayed,true);
 assert.equal(x.originalInvoiceDigestMatches,true);
 assert.equal(x.originalJournalDigestRecomputed,true);
 assert.equal(x.inventoryAssetBalanceReconciled,false);
 assert.equal(x.canPostJournal,false);
 assert.equal(x.financialStatementsCertified,false);
});
test('GL05O failed source digest despite booked amount never reports matching',()=>{
 const x=ready();
 for(const proof of [
 {recomputedDigest:'d'.repeat(64),storedDigest:'c'.repeat(64),sourceVerified:true,digestMatches:false,auditMatches:true,reason:'ORIGINAL_INVOICE_JOURNAL_OR_SOURCE_MISMATCH'},
 {recomputedDigest:'c'.repeat(64),storedDigest:'c'.repeat(64),sourceVerified:true,digestMatches:true,auditMatches:false,reason:'AUDIT_MISSING'},
 {recomputedDigest:null,storedDigest:null,sourceVerified:false,digestMatches:false,auditMatches:false,reason:'ORIGINAL_INVOICE_SOURCE_UNVERIFIED'},
 {recomputedDigest:'notsha',storedDigest:'notsha',sourceVerified:true,digestMatches:true,auditMatches:true,reason:null},
 ]){
  const out=attachOriginalInvoiceDigest(x,proof);
  assert.equal(out.status,'ORIGINAL_INVOICE_SOURCE_MISMATCH');
  assert.equal(out.originalInvoiceSourceReplayed,false);
  assert.equal(out.originalInvoiceDigestMatches,false);
  assert.equal(out.canPostJournal,false);
 }
});
test('GL05O cannot verify invoice when COGS is unposted or invalid',()=>{
 const base=reconcileCogsJournal(source,{...record,cogsJournalId:null,cogsLines:null});
 const cost=attachRecomputedCogsDigest(base,record,null);
 const proof={recomputedDigest:'c'.repeat(64),storedDigest:'c'.repeat(64),
  sourceVerified:true,digestMatches:true,auditMatches:true,reason:null};
 const out=attachOriginalInvoiceDigest(cost,proof);
 assert.equal(out.status,'COGS_NOT_POSTED');
 assert.equal(out.originalInvoiceSourceReplayed,false);
 assert.equal(out.originalInvoiceDigestRecomputed,false);
 assert.equal(out.canPostJournal,false);
});
