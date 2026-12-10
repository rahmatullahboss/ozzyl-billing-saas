/** GL05BJ: exact source-linked purchase AP/GL readback from Owner-only SQL300.
 * This never certifies external bank settlement or grants posting permission.
 */
import type {PoolClient} from 'pg';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const money=/^(0|[1-9][0-9]*)$/;
const bounded=(v:unknown)=>typeof v==='string'&&money.test(v)&&BigInt(v)<=9223372036854775807n;
const statuses=[
 'RECEIPT_OR_PAYABLE_MISSING','SOURCE_EVIDENCE_CONFLICT',
 'ORIGINAL_AP_JOURNAL_NOT_POSTED','ORIGINAL_GRN_JOURNAL_CONFLICT',
 'LINKED_JOURNAL_CONFLICT','COMPENSATING_JOURNALS_INCOMPLETE',
 'RECORDED_NONCASH_NOT_BANK_VERIFIED','REFUND_CLAIM_STILL_OUTSTANDING',
 'LINKED_RECORDED_CASH_JOURNALS_RECONCILED'
] as const;
type Status=typeof statuses[number];
type DbRow={
 status:Status;sourceConsistent:boolean;linkedJournalsValid:boolean;
 originalMinor:string|null;recordedDueMinor:string|null;
 postedApRemainingMinor:string|null;operationalGlGapMinor:string|null;
 recordedNoncashMinor:string|null;refundClaimRemainingMinor:string|null;
 sourcePaymentCount:string;sourceReturnCount:string;sourceRefundCount:string;
 linkedJournalCount:string;missingCashJournalCount:string;
 missingReturnJournalCount:string;missingRefundJournalCount:string;reason:string
};
export function projectSupplierApGlReconciliation(receiptId:string,row:DbRow){
 if(!uuid.test(receiptId)||!statuses.includes(row.status)||
  typeof row.sourceConsistent!=='boolean'||typeof row.linkedJournalsValid!=='boolean'||
  !/^[A-Z][A-Z0-9_]{2,90}$/.test(row.reason))throw Error('GL05BJ_INVALID_SOURCE_STATUS');
 const counts=[row.sourcePaymentCount,row.sourceReturnCount,row.sourceRefundCount,
  row.linkedJournalCount,row.missingCashJournalCount,row.missingReturnJournalCount,
  row.missingRefundJournalCount];
 if(counts.some(x=>!bounded(x)||BigInt(x)>3003n))throw Error('GL05BJ_INVALID_COUNTS');
 const amounts=[row.originalMinor,row.recordedDueMinor,row.postedApRemainingMinor,
  row.operationalGlGapMinor,row.recordedNoncashMinor,row.refundClaimRemainingMinor];
 if(amounts.some(x=>x!==null&&!bounded(x)))throw Error('GL05BJ_INVALID_MONEY');
 const hasBalances=amounts.every(x=>x!==null);
 if(row.linkedJournalsValid&&(!row.sourceConsistent||!hasBalances||
  row.missingCashJournalCount!=='0'||row.missingReturnJournalCount!=='0'||
  row.missingRefundJournalCount!=='0'))throw Error('GL05BJ_FALSE_LINKED_RECONCILIATION');
 if(hasBalances){
  const [original,due,posted,gap,noncash,claim]=amounts.map(x=>BigInt(x!));
  if(original===0n||posted>original||due>original||posted-due!==gap||
   noncash>gap||claim>original||
   BigInt(row.linkedJournalCount)<1n)
   throw Error('GL05BJ_LEDGER_PARITY_CONFLICT');
 }else if(row.linkedJournalsValid||row.status==='LINKED_RECORDED_CASH_JOURNALS_RECONCILED'||
    row.status==='RECORDED_NONCASH_NOT_BANK_VERIFIED'||
    row.status==='REFUND_CLAIM_STILL_OUTSTANDING')
   throw Error('GL05BJ_MISSING_BALANCES');
 if(row.status==='LINKED_RECORDED_CASH_JOURNALS_RECONCILED'&&
  (!row.linkedJournalsValid||row.operationalGlGapMinor!=='0'||
   row.recordedNoncashMinor!=='0'||row.refundClaimRemainingMinor!=='0'))
   throw Error('GL05BJ_FALSE_CLEAN');
 if(row.status==='RECORDED_NONCASH_NOT_BANK_VERIFIED'&&
   (!row.linkedJournalsValid||row.recordedNoncashMinor==='0'))
   throw Error('GL05BJ_FALSE_NONCASH');
 return {
  mode:'SUPPLIER_AP_SOURCE_LINKED_RECONCILIATION_READONLY' as const,
  receiptId,status:row.status,reason:row.reason,
  sourceConsistent:row.sourceConsistent,
  linkedJournalEvidenceMatches:row.linkedJournalsValid,
  originalMinor:row.originalMinor,recordedDueMinor:row.recordedDueMinor,
  postedApRemainingMinor:row.postedApRemainingMinor,
  operationalGlGapMinor:row.operationalGlGapMinor,
  recordedNoncashMinor:row.recordedNoncashMinor,
  refundClaimRemainingMinor:row.refundClaimRemainingMinor,
  counts:{payments:row.sourcePaymentCount,returns:row.sourceReturnCount,
   refunds:row.sourceRefundCount,journals:row.linkedJournalCount,
   missingCash:row.missingCashJournalCount,
   missingReturn:row.missingReturnJournalCount,
   missingRefund:row.missingRefundJournalCount},
  bankSettlementVerified:false as const,
  externalCashAttested:false as const,
  journalPostingEnabled:false as const,
  fullFinancialStatementsCertified:false as const,
  canPostJournal:false as const
 };
}
export async function loadSupplierApGlReconciliationTx(tx:PoolClient,shopId:string,receiptId:string){
 if(!uuid.test(shopId)||!uuid.test(receiptId))throw Error('GL05BJ_INVALID_SCOPE');
 const q=await tx.query<DbRow>(`SELECT
 status,source_consistent AS "sourceConsistent",
 linked_journals_valid AS "linkedJournalsValid",
 original_minor AS "originalMinor",recorded_due_minor AS "recordedDueMinor",
 posted_ap_remaining_minor AS "postedApRemainingMinor",
 operational_gl_gap_minor AS "operationalGlGapMinor",
 recorded_noncash_minor AS "recordedNoncashMinor",
 refund_claim_remaining_minor AS "refundClaimRemainingMinor",
 source_payment_count::text AS "sourcePaymentCount",
 source_return_count::text AS "sourceReturnCount",
 source_refund_count::text AS "sourceRefundCount",
 linked_journal_count::text AS "linkedJournalCount",
 missing_cash_journal_count::text AS "missingCashJournalCount",
 missing_return_journal_count::text AS "missingReturnJournalCount",
 missing_refund_journal_count::text AS "missingRefundJournalCount",reason
 FROM public.g17_supplier_ap_gl_reconcile($1::uuid,$2::uuid)`,
 [shopId,receiptId]);
 if(q.rows.length!==1)throw Error('GL05BJ_NONUNIQUE_READBACK');
 return projectSupplierApGlReconciliation(receiptId,q.rows[0]);
}
