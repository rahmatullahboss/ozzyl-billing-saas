/** GL05AE — classify DB-owned Tracked Original stored receipt readback only.
 * This is NOT a physical-source replay, no historical cost recomputation and
 * not a posting admission. GL270/276 legacy source kinds are never aliases.
 */
import type {PoolClient} from 'pg';

export type TrackedJournalReadback={
 invoiceId:string|null;invoiceSourceKind:string|null;invoiceSourceId:string|null;
 invoiceSourceDigest:string|null;invoiceReceiptDigest:string|null;
 invoiceEffectiveDay:string|null;invoiceDebitMinor:string|null;
 invoiceCreditMinor:string|null;invoiceAuditCount:string;
 invoiceReceiptReplayed:boolean;invoiceLinesMatched:boolean;
 cogsId:string|null;cogsSourceKind:string|null;cogsSourceId:string|null;
 cogsSourceDigest:string|null;cogsReceiptDigest:string|null;
 cogsEffectiveDay:string|null;cogsDebitMinor:string|null;
 cogsCreditMinor:string|null;cogsAuditCount:string;
 cogsReceiptReplayed:boolean;cogsLinesMatched:boolean;
 legacyInvoiceJournalCount:string;legacyCogsJournalCount:string;
 trackedJournalCount:string;trackedAuditedJournalCount:string;
};
export type TrackedJournalAssessment={
 mode:'TRACKED_ORIGINAL_STORED_JOURNAL_READBACK_ONLY';
 status:'PAIRED_POSTED_RECEIPTS_MATCHED'|'NO_TRACKED_JOURNALS'|
  'LEGACY_ONLY_NO_TRACKED_JOURNALS'|'INCOMPLETE_OR_SOURCE_CONFLICT';
 invoiceId:string;
 postedOriginalCogsMinor:string|null;
 invoiceReceiptDigest:string|null;cogsReceiptDigest:string|null;
 blockers:string[];
 historicalPhysicalSourceRecomputed:false;refundOrReturnReconciled:false;
 inventoryAssetBalanceReconciled:false;canPostJournal:false;
};
const id=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash=/^[0-9a-f]{64}$/;
const amount=/^[1-9][0-9]*$/;
const integer=/^(0|[1-9][0-9]*)$/;
const date=/^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
const max=9223372036854775807n;
function count(v:unknown):bigint|null{
 if(typeof v!=='string'||!integer.test(v))return null;
 const n=BigInt(v);return n<=500n?n:null;
}
function money(v:unknown):bigint|null{
 if(typeof v!=='string'||!amount.test(v))return null;
 const n=BigInt(v);return n<=max?n:null;
}
function day(v:unknown):v is string{
 if(typeof v!=='string'||!date.test(v))return false;
 const ms=Date.parse(v+'T00:00:00Z');
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v;
}
export function assessTrackedJournalReadback(invoiceId:string,r:TrackedJournalReadback|null):TrackedJournalAssessment{
 const blockers=new Set<string>();
 const base={mode:'TRACKED_ORIGINAL_STORED_JOURNAL_READBACK_ONLY' as const,
  invoiceId,historicalPhysicalSourceRecomputed:false as const,
  refundOrReturnReconciled:false as const,
  inventoryAssetBalanceReconciled:false as const,canPostJournal:false as const};
 if(!id.test(invoiceId)||!r){
  return {...base,status:'INCOMPLETE_OR_SOURCE_CONFLICT' as const,
   postedOriginalCogsMinor:null,invoiceReceiptDigest:null,cogsReceiptDigest:null,
   blockers:['TRACKED_JOURNAL_READBACK_UNAVAILABLE']};
 }
 const legacyI=count(r.legacyInvoiceJournalCount),legacyC=count(r.legacyCogsJournalCount),
  tracked=count(r.trackedJournalCount),audited=count(r.trackedAuditedJournalCount),
  auditI=count(r.invoiceAuditCount),auditC=count(r.cogsAuditCount);
 if([legacyI,legacyC,tracked,audited,auditI,auditC].some(v=>v===null))
  blockers.add('TRACKED_JOURNAL_COUNT_UNVERIFIED');
 if(legacyI!==0n||legacyC!==0n)
  blockers.add('TRACKED_AND_LEGACY_SOURCE_KIND_COLLISION');
 const none=!r.invoiceId&&!r.cogsId&&tracked===0n&&audited===0n&&
   auditI===0n&&auditC===0n;
 if(none&&blockers.size===0)
  return {...base,status:'NO_TRACKED_JOURNALS' as const,
   postedOriginalCogsMinor:null,invoiceReceiptDigest:null,cogsReceiptDigest:null,blockers:[]};
 if(none&&legacyI!==null&&legacyC!==null&&legacyI+legacyC>0n&&
    tracked===0n&&audited===0n&&auditI===0n&&auditC===0n)
  return {...base,status:'LEGACY_ONLY_NO_TRACKED_JOURNALS' as const,
   postedOriginalCogsMinor:null,invoiceReceiptDigest:null,cogsReceiptDigest:null,
   blockers:['LEGACY_JOURNAL_NOT_TRACKED_ORIGINAL']};
 if(tracked!==2n||audited!==2n||auditI!==1n||auditC!==1n)
  blockers.add('TRACKED_JOURNAL_PAIR_AUDIT_INCOMPLETE');
 if(!r.invoiceId||!id.test(r.invoiceId)||!r.cogsId||!id.test(r.cogsId)||
    r.invoiceId===r.cogsId||
    r.invoiceSourceKind!=='TRACKED_INVOICE_ISSUED'||
    r.cogsSourceKind!=='TRACKED_SALE_COGS_VERIFIED'||
    r.invoiceSourceId!==invoiceId||r.cogsSourceId!==invoiceId)
  blockers.add('TRACKED_JOURNAL_PAIR_IDENTITY_MISMATCH');
 if(!hash.test(r.invoiceSourceDigest??'')||!hash.test(r.cogsSourceDigest??'')||
    !hash.test(r.invoiceReceiptDigest??'')||!hash.test(r.cogsReceiptDigest??'')||
    r.invoiceReceiptReplayed!==true||r.cogsReceiptReplayed!==true)
  blockers.add('TRACKED_JOURNAL_RECEIPT_NOT_REPLAYED');
 if(r.invoiceLinesMatched!==true||r.cogsLinesMatched!==true)
  blockers.add('TRACKED_JOURNAL_LINE_DIRECTION_OR_CHART_MISMATCH');
 const issueDebit=money(r.invoiceDebitMinor),issueCredit=money(r.invoiceCreditMinor),
  costDebit=money(r.cogsDebitMinor),costCredit=money(r.cogsCreditMinor);
 if(issueDebit===null||issueDebit!==issueCredit||costDebit===null||
    costDebit!==costCredit)
  blockers.add('TRACKED_JOURNAL_DEBIT_CREDIT_UNBALANCED');
 if(!day(r.invoiceEffectiveDay)||r.invoiceEffectiveDay!==r.cogsEffectiveDay)
  blockers.add('TRACKED_ORIGINAL_HANDOVER_ACCOUNTING_DAY_MISMATCH');
 return {...base,status:blockers.size===0?
    'PAIRED_POSTED_RECEIPTS_MATCHED' as const:
    'INCOMPLETE_OR_SOURCE_CONFLICT' as const,
   postedOriginalCogsMinor:blockers.size===0?costDebit!.toString():null,
   invoiceReceiptDigest:blockers.size===0?r.invoiceReceiptDigest:null,
   cogsReceiptDigest:blockers.size===0?r.cogsReceiptDigest:null,
   blockers:[...blockers]};
}

/** Owner-scoped reader. Only call after GL05AE candidate is installed in the
 * matching isolated PG18 DB. This has no fallback to legacy GL270/276.
 */
export async function loadTrackedJournalReadbackTx(
 tx:Pick<PoolClient,'query'>,shopId:string,invoiceId:string
):Promise<TrackedJournalAssessment>{
 if(!id.test(shopId)||!id.test(invoiceId))throw Error('GL05AE_INVALID_ID');
 const r=await tx.query<TrackedJournalReadback>(`SELECT
 invoice_id AS "invoiceId",invoice_source_kind AS "invoiceSourceKind",
 invoice_source_id AS "invoiceSourceId",invoice_source_digest AS "invoiceSourceDigest",
 invoice_receipt_digest AS "invoiceReceiptDigest",
 to_char(invoice_effective_day,'YYYY-MM-DD') AS "invoiceEffectiveDay",
 invoice_debit_minor AS "invoiceDebitMinor",invoice_credit_minor AS "invoiceCreditMinor",
 invoice_audit_count::text AS "invoiceAuditCount",
 invoice_receipt_replayed AS "invoiceReceiptReplayed",
 invoice_lines_matched AS "invoiceLinesMatched",
 cogs_id AS "cogsId",cogs_source_kind AS "cogsSourceKind",
 cogs_source_id AS "cogsSourceId",cogs_source_digest AS "cogsSourceDigest",
 cogs_receipt_digest AS "cogsReceiptDigest",
 to_char(cogs_effective_day,'YYYY-MM-DD') AS "cogsEffectiveDay",
 cogs_debit_minor AS "cogsDebitMinor",cogs_credit_minor AS "cogsCreditMinor",
 cogs_audit_count::text AS "cogsAuditCount",
 cogs_receipt_replayed AS "cogsReceiptReplayed",
 cogs_lines_matched AS "cogsLinesMatched",
 legacy_invoice_journal_count::text AS "legacyInvoiceJournalCount",
 legacy_cogs_journal_count::text AS "legacyCogsJournalCount",
 tracked_journal_count::text AS "trackedJournalCount",
 tracked_audited_journal_count::text AS "trackedAuditedJournalCount"
 FROM public.g17_tracked_original_journal_readback($1::uuid,$2::uuid)`,
 [shopId,invoiceId]);
 if(r.rowCount!==1)throw Error('GL05AE_READBACK_CARDINALITY_UNVERIFIED');
 return assessTrackedJournalReadback(invoiceId,r.rows[0]);
}
