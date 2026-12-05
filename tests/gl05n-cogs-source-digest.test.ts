import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {reconcileCogsJournal,attachRecomputedCogsDigest,type CogsJournalRecord} from '../src/retail/gl-cogs-journal-reconciliation.js';
import type {CogsAdmission} from '../src/retail/gl-cogs-source-admission.js';
const invoiceId=randomUUID(),issue=randomUUID(),cogs=randomUUID();
const src:CogsAdmission={mode:'COGS_SOURCE_ADMISSION_ONLY',status:'SOURCE_VERIFIED',invoiceId,
 sourceCostMinor:'801',lineCount:1,eventCount:1,blockers:[],invoiceJournalConfirmed:false,
 canPostJournal:false,inventoryLedgerReconciled:false,returnsCovered:false};
const journal:CogsJournalRecord={issueJournalId:issue,issueEffectiveDay:'2026-12-05',issueAuditCount:'1',
 cogsJournalId:cogs,cogsEffectiveDay:'2026-12-05',cogsSourceKind:'SALE_COGS_VERIFIED',
 cogsSourceId:invoiceId,cogsSourceDigest:'a'.repeat(64),cogsReceiptDigest:'b'.repeat(64),
 cogsDebitMinor:'801',cogsCreditMinor:'801',cogsAuditCount:'1',cogsLines:[
 {lineId:'original-cogs-expense',side:'DEBIT',accountId:randomUUID(),accountKind:'EXPENSE',
  accountRevision:'1',amountMinor:'801'},
 {lineId:'inventory-cost-outflow',side:'CREDIT',accountId:randomUUID(),accountKind:'ASSET',
  accountRevision:'1',amountMinor:'801'}]};

test('GL05N recomputed GL269 digest matches posted original source, never financial statement',()=>{
 const base=reconcileCogsJournal(src,journal);
 const result=attachRecomputedCogsDigest(base,journal,{recomputedDigest:'a'.repeat(64),
  recomputedCostMinor:'801',sourceEventCount:1,sourceVerified:true,reason:null});
 assert.equal(result.status,'POSTED_COGS_SOURCE_DIGEST_MATCHED');
 assert.equal(result.cogsSourceDigestMatches,true);
 assert.equal(result.cogsSourceDigestRecomputed,true);
 assert.equal(result.originalInvoiceSourceReplayed,false);
 assert.equal(result.originalJournalDigestRecomputed,false);
 assert.equal(result.inventoryAssetBalanceReconciled,false);
 assert.equal(result.canPostJournal,false);
});
test('GL05N same posted amount but changed physical source hash fails',()=>{
 const base=reconcileCogsJournal(src,journal);
 for(const proof of [
  {recomputedDigest:'c'.repeat(64),recomputedCostMinor:'801',sourceEventCount:1,sourceVerified:true,reason:null},
  {recomputedDigest:'a'.repeat(64),recomputedCostMinor:'800',sourceEventCount:1,sourceVerified:true,reason:null},
  {recomputedDigest:null,recomputedCostMinor:null,sourceEventCount:0,sourceVerified:false,reason:'ORIGINAL_COGS_SOURCE_UNVERIFIED'},
  {recomputedDigest:'a'.repeat(64),recomputedCostMinor:'801',sourceEventCount:0,sourceVerified:true,reason:null}
 ]){
  const x=attachRecomputedCogsDigest(base,journal,proof);
  assert.equal(x.status,'BOOKED_SOURCE_DIGEST_MISMATCH');
  assert.equal(x.cogsSourceDigestMatches,false);
  assert.equal(x.canPostJournal,false);
 }
});
test('GL05N cannot infer posted proof for missing GL05M journal',()=>{
 const missing={...journal,cogsJournalId:null};
 const base=reconcileCogsJournal(src,missing);
 const out=attachRecomputedCogsDigest(base,missing,{recomputedDigest:'a'.repeat(64),
  recomputedCostMinor:'801',sourceEventCount:1,sourceVerified:true,reason:null});
 assert.equal(out.status,'COGS_NOT_POSTED');
 assert.equal(out.cogsSourceDigestMatches,false);
 assert.equal(out.cogsSourceDigestRecomputed,false);
});
