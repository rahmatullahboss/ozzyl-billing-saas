/** GL-05M: Owner-only, read-only original invoice COGS journal coverage.
 * This compares GL05K's authenticated current source proof with GL269 stored
 * booked amounts and source-audit identities. It NEVER claims that the
 * journal source digest has been recomputed, or that closing inventory matches.
 */
import type {PoolClient} from 'pg';
import {loadCogsSourceAdmissionTx,type CogsAdmission} from './gl-cogs-source-admission.js';
type Line={lineId:string;side:string;accountId:string;accountKind:string;
 accountRevision:string;amountMinor:string};
export type CogsJournalRecord={
 issueJournalId:string|null;issueEffectiveDay:string|null;issueAuditCount:string;
 cogsJournalId:string|null;cogsEffectiveDay:string|null;
 cogsSourceKind:string|null;cogsSourceId:string|null;cogsSourceDigest:string|null;
 cogsReceiptDigest:string|null;cogsDebitMinor:string|null;cogsCreditMinor:string|null;
 cogsLines:unknown;cogsAuditCount:string;
};
export type CogsReconciliationStatus='SOURCE_UNVERIFIED'|'ORIGINAL_INVOICE_NOT_POSTED'|
 'COGS_NOT_POSTED'|'POSTED_AMOUNT_AND_AUDIT_MATCH_DIGEST_UNCHECKED'|
 'BOOKED_SOURCE_MISMATCH';
const canonicalMoney=(s:unknown)=>typeof s==='string'&&/^(0|[1-9][0-9]*)$/.test(s)
 &&BigInt(s)<=9223372036854775807n;
const sha=(s:unknown)=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
const uuid=(s:unknown)=>typeof s==='string'&&
 /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const day=(s:unknown)=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
export function reconcileCogsJournal(source:CogsAdmission,record:CogsJournalRecord){
 const originalInvoiceAudited=uuid(record.issueJournalId)&&record.issueAuditCount==='1'&&
  day(record.issueEffectiveDay);
 const journalPresent=uuid(record.cogsJournalId);
 const entry=journalPresent?{journalId:record.cogsJournalId,amountMinor:record.cogsDebitMinor,
  effectiveDay:record.cogsEffectiveDay,receiptDigest:record.cogsReceiptDigest}:null;
 let status:CogsReconciliationStatus;
 if(!journalPresent&&source.status==='BLOCKED')status='SOURCE_UNVERIFIED';
 else if(!journalPresent&&!originalInvoiceAudited)status='ORIGINAL_INVOICE_NOT_POSTED';
 else if(!journalPresent)status='COGS_NOT_POSTED';
 else {
  const lines=record.cogsLines;
  const l=Array.isArray(lines)?lines as Line[]:[];
  const checks=source.status==='SOURCE_VERIFIED'&&source.sourceCostMinor!==null&&
    originalInvoiceAudited&&record.cogsAuditCount==='1'&&
    record.cogsSourceKind==='SALE_COGS_VERIFIED'&&
    record.cogsSourceId===source.invoiceId&&
    sha(record.cogsSourceDigest)&&sha(record.cogsReceiptDigest)&&
    day(record.cogsEffectiveDay)&&record.cogsEffectiveDay===record.issueEffectiveDay&&
    canonicalMoney(record.cogsDebitMinor)&&record.cogsDebitMinor===record.cogsCreditMinor&&
    record.cogsDebitMinor===source.sourceCostMinor&&l.length===2&&
    new Set(l.map(x=>x.accountId)).size===2&&
    l.every(x=>uuid(x.accountId)&&/^[1-9]\d*$/.test(x.accountRevision)&&
      x.amountMinor===source.sourceCostMinor)&&
    l.some(x=>x.lineId==='original-cogs-expense'&&x.side==='DEBIT'&&x.accountKind==='EXPENSE')&&
    l.some(x=>x.lineId==='inventory-cost-outflow'&&x.side==='CREDIT'&&x.accountKind==='ASSET');
  status=checks?'POSTED_AMOUNT_AND_AUDIT_MATCH_DIGEST_UNCHECKED':'BOOKED_SOURCE_MISMATCH';
 }
 return {
  mode:'COGS_JOURNAL_RECONCILIATION_ONLY' as const,
  status,source,originalInvoiceAudited:Boolean(originalInvoiceAudited),
  journal:entry,
  bookedAmountAndAuditMatch:status==='POSTED_AMOUNT_AND_AUDIT_MATCH_DIGEST_UNCHECKED',
  originalJournalDigestRecomputed:false as const,
  inventoryAssetBalanceReconciled:false as const,
  returnsCovered:false as const,financialStatementsCertified:false as const,
  canPostJournal:false as const
 };
}
export type RecomputedCogsDigest={
 recomputedDigest:string|null;recomputedCostMinor:string|null;
 sourceEventCount:number;sourceVerified:boolean;reason:string|null};
export function attachRecomputedCogsDigest(
 base:ReturnType<typeof reconcileCogsJournal>,stored:CogsJournalRecord,
 proof:RecomputedCogsDigest|null
){
 const eligible=base.bookedAmountAndAuditMatch&&base.journal!==null;
 const verified=eligible&&proof?.sourceVerified===true&&
  sha(proof.recomputedDigest)&&
  proof.recomputedCostMinor===stored.cogsDebitMinor&&
  proof.recomputedDigest===stored.cogsSourceDigest&&
  Number.isSafeInteger(proof.sourceEventCount)&&proof.sourceEventCount>0&&
  proof.sourceEventCount<=500;
 return {...base,
  status:eligible?(verified?'POSTED_COGS_SOURCE_DIGEST_MATCHED':
   'BOOKED_SOURCE_DIGEST_MISMATCH'):base.status,
  cogsSourceDigestRecomputed:eligible&&proof?.sourceVerified===true,
  cogsSourceDigestMatches:verified,
  originalInvoiceSourceReplayed:false as const,
  // GL269 hashes original invoice's booked receipt: this verifies only the
  // current physical-Cost source component, not the original invoice replay.
  inventoryAssetBalanceReconciled:false as const,
  canPostJournal:false as const
 };
}
export type RecomputedInvoiceDigest={
 recomputedDigest:string|null;storedDigest:string|null;
 sourceVerified:boolean;digestMatches:boolean;auditMatches:boolean;reason:string|null};
export function attachOriginalInvoiceDigest(
 base:ReturnType<typeof attachRecomputedCogsDigest>,
 proof:RecomputedInvoiceDigest|null
){
 const eligible=base.cogsSourceDigestMatches&&base.originalInvoiceAudited&&
  base.bookedAmountAndAuditMatch;
 const verified=Boolean(eligible&&proof?.sourceVerified===true&&
  proof.digestMatches===true&&proof.auditMatches===true&&
  sha(proof.recomputedDigest)&&proof.recomputedDigest===proof.storedDigest);
 return {...base,
  status:eligible?(verified?'POSTED_INVOICE_AND_COGS_DIGESTS_MATCHED':
   'ORIGINAL_INVOICE_SOURCE_MISMATCH'):base.status,
  originalInvoiceDigestRecomputed:Boolean(eligible&&proof?.sourceVerified===true),
  originalInvoiceDigestMatches:verified,
  originalInvoiceSourceReplayed:verified,
  originalJournalDigestRecomputed:verified,
  // This is the original Invoice SOURCE SHA-256; no independent receipt
  // receipt_digest replay, no stock Asset closing-balance reconciliation.
  inventoryAssetBalanceReconciled:false as const,
  financialStatementsCertified:false as const,
  canPostJournal:false as const
 };
}
export async function loadCogsJournalReconciliationTx(tx:PoolClient,shopId:string,invoiceId:string){
 if(!uuid(shopId)||!uuid(invoiceId))throw Error('GL_COGS_INVALID_ID');
 const source=await loadCogsSourceAdmissionTx(tx,shopId,invoiceId);
 const result=await tx.query<CogsJournalRecord>(`SELECT
 issue_journal_id AS "issueJournalId",
 to_char(issue_effective_day,'YYYY-MM-DD') AS "issueEffectiveDay",
 issue_audit_count::text AS "issueAuditCount",
 cogs_journal_id AS "cogsJournalId",
 to_char(cogs_effective_day,'YYYY-MM-DD') AS "cogsEffectiveDay",
 cogs_source_kind AS "cogsSourceKind",cogs_source_id AS "cogsSourceId",
 cogs_source_digest AS "cogsSourceDigest",
 cogs_receipt_digest AS "cogsReceiptDigest",
 cogs_debit_minor AS "cogsDebitMinor",cogs_credit_minor AS "cogsCreditMinor",
 cogs_lines AS "cogsLines",cogs_audit_count::text AS "cogsAuditCount"
 FROM public.g17_cogs_journal_reconciliation($1::uuid,$2::uuid)`,[shopId,invoiceId]);
 if(result.rows.length!==1)throw Error('GL_COGS_JOURNAL_RECEIPT_INCONSISTENT');
 const record=result.rows[0];
 const base=reconcileCogsJournal(source,record);
 if(!base.bookedAmountAndAuditMatch||base.journal===null)
  return attachOriginalInvoiceDigest(attachRecomputedCogsDigest(base,record,null),null);
 const scan=await tx.query<RecomputedCogsDigest>(`SELECT
  recomputed_digest AS "recomputedDigest",
  recomputed_cost_minor AS "recomputedCostMinor",
  source_event_count AS "sourceEventCount",
  source_verified AS "sourceVerified",reason
  FROM public.g17_recompute_cogs_source_digest($1::uuid,$2::uuid)`,
  [shopId,invoiceId]);
 if(scan.rows.length!==1)throw Error('GL_COGS_RECOMPUTE_RECEIPT_INCONSISTENT');
 const costs=attachRecomputedCogsDigest(base,record,scan.rows[0]);
 if(!costs.cogsSourceDigestMatches)
  return attachOriginalInvoiceDigest(costs,null);
 const invoiceDigest=await tx.query<RecomputedInvoiceDigest>(`SELECT
  recomputed_digest AS "recomputedDigest",
  stored_digest AS "storedDigest",
  source_verified AS "sourceVerified",
  digest_matches AS "digestMatches",
  audit_matches AS "auditMatches",reason
  FROM public.g17_recompute_invoice_source_digest($1::uuid,$2::uuid)`,[shopId,invoiceId]);
 if(invoiceDigest.rows.length!==1)throw Error('GL_INVOICE_DIGEST_RECEIPT_INCONSISTENT');
 return attachOriginalInvoiceDigest(costs,invoiceDigest.rows[0]);
}
