/** GL05AZ: one original GRN/AP stored journal and its immutable audit.
 * Purposefully DOES NOT recalculate the restricted SQL287 source digest.
 */
import type {PoolClient} from 'pg';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sha=/^[0-9a-f]{64}$/;
const unsigned=/^(0|[1-9][0-9]*)$/;
const max=9223372036854775807n;
const bounded=(x:unknown)=>typeof x==='string'&&unsigned.test(x)&&BigInt(x)<=max;
type Line={lineId?:unknown;side?:unknown;accountKind?:unknown;accountId?:unknown;
 accountRevision?:unknown;amountMinor?:unknown};
export type GrnApReadbackRow={
 receiptId:string|null;receiptTotalMinor:string|null;
 payableId:string|null;payableAmountMinor:string|null;
 paymentCount:string;returnCount:string;
 journalId:string|null;journalSourceKind:string|null;journalSourceId:string|null;
 journalSourceDigest:string|null;journalReceiptDigest:string|null;
 journalDay:string|null;journalDebitMinor:string|null;journalCreditMinor:string|null;
 journalLines:unknown;auditCount:string;auditExactMatch:boolean
};
export type GrnApReadbackStatus=
 'RECEIPT_NOT_FOUND'|'RECEIPT_AP_MISSING'|'RECORDED_AP_JOURNAL_NOT_POSTED'|
 'SOURCE_AMOUNT_MISMATCH'|'STORED_JOURNAL_AUDIT_CONFLICT'|
 'STORED_JOURNAL_AMOUNT_AUDIT_MATCH_DIGEST_UNCHECKED'|
 'STORED_JOURNAL_ADJUSTMENTS_UNRECONCILED';
function exactJournal(row:GrnApReadbackRow){
 const lines=Array.isArray(row.journalLines)?row.journalLines as Line[]:[];
 if(lines.length!==2||new Set(lines.map(x=>x.accountId)).size!==2)return false;
 const expected=[
  {lineId:'inventory-grn-debit',side:'DEBIT',accountKind:'ASSET'},
  {lineId:'supplier-ap-credit',side:'CREDIT',accountKind:'LIABILITY'}
 ];
 return expected.every(x=>lines.some(l=>
  l.lineId===x.lineId&&l.side===x.side&&l.accountKind===x.accountKind&&
  typeof l.accountId==='string'&&uuid.test(l.accountId)&&
  typeof l.accountRevision==='string'&&/^[1-9][0-9]{0,15}$/.test(l.accountRevision)&&
  l.amountMinor===row.receiptTotalMinor));
}
export function projectGrnApJournalReadback(receiptId:string,row:GrnApReadbackRow){
 if(!uuid.test(receiptId)||!bounded(row.paymentCount)||!bounded(row.returnCount)||
  !bounded(row.auditCount)||BigInt(row.auditCount)>1n||
  typeof row.auditExactMatch!=='boolean')throw Error('GL05AZ_INVALID_DB_PROOF');
 if(row.receiptId!==null&&(!uuid.test(row.receiptId)||row.receiptId!==receiptId||
  !bounded(row.receiptTotalMinor)||row.receiptTotalMinor==='0'))
  throw Error('GL05AZ_INVALID_RECEIPT');
 if(row.payableId!==null&&(!uuid.test(row.payableId)||!bounded(row.payableAmountMinor)))
  throw Error('GL05AZ_INVALID_PAYABLE');
 if(row.payableId===null&&row.payableAmountMinor!==null)
  throw Error('GL05AZ_INCONSISTENT_PAYABLE');
 const posted=row.journalId!==null;
 if(posted&&(!uuid.test(row.journalId!)||!sha.test(row.journalSourceDigest??'')||
  !sha.test(row.journalReceiptDigest??'')||
  !bounded(row.journalDebitMinor)||!bounded(row.journalCreditMinor)||
  !/^\d{4}-\d{2}-\d{2}$/.test(row.journalDay??'')))
  throw Error('GL05AZ_INVALID_JOURNAL');
 if(!posted&&(row.journalSourceKind!==null||row.journalSourceId!==null||
   row.journalSourceDigest!==null||row.journalReceiptDigest!==null||
   row.journalDay!==null||row.journalDebitMinor!==null||
   row.journalCreditMinor!==null||row.journalLines!==null||
   row.auditCount!=='0'||row.auditExactMatch))
  throw Error('GL05AZ_ORPHAN_AUDIT');
 const sourceEqual=row.receiptId!==null&&row.payableId!==null&&
  row.receiptTotalMinor===row.payableAmountMinor;
 const hasAdjustments=row.paymentCount!=='0'||row.returnCount!=='0';
 const storedProof=Boolean(posted&&sourceEqual&&
  row.journalSourceKind==='PURCHASE_GRN_AP_VERIFIED'&&
  row.journalSourceId===receiptId&&row.auditCount==='1'&&row.auditExactMatch&&
  row.journalDebitMinor===row.receiptTotalMinor&&
  row.journalCreditMinor===row.receiptTotalMinor&&exactJournal(row));
 let status:GrnApReadbackStatus;
 if(row.receiptId===null&&!posted)status='RECEIPT_NOT_FOUND';
 else if(row.receiptId===null||!sourceEqual&&posted)
  status='STORED_JOURNAL_AUDIT_CONFLICT';
 else if(!row.payableId)status='RECEIPT_AP_MISSING';
 else if(!sourceEqual)status='SOURCE_AMOUNT_MISMATCH';
 else if(!posted)status='RECORDED_AP_JOURNAL_NOT_POSTED';
 else if(!storedProof)status='STORED_JOURNAL_AUDIT_CONFLICT';
 else if(hasAdjustments)status='STORED_JOURNAL_ADJUSTMENTS_UNRECONCILED';
 else status='STORED_JOURNAL_AMOUNT_AUDIT_MATCH_DIGEST_UNCHECKED';
 return {
  mode:'ORIGINAL_GRN_AP_JOURNAL_READBACK_ONLY' as const,receiptId,status,
  receiptAmountMinor:row.receiptTotalMinor,
  payableAmountMinor:row.payableAmountMinor,
  recordedPaymentCount:row.paymentCount,recordedReturnCount:row.returnCount,
  journal:posted?{journalId:row.journalId,day:row.journalDay,
   debitMinor:row.journalDebitMinor,creditMinor:row.journalCreditMinor,
   sourceDigest:row.journalSourceDigest,receiptDigest:row.journalReceiptDigest}:null,
  bookedAmountAndStoredAuditMatch:storedProof,
  currentSourceDigestRecomputed:false as const,
  journalReceiptIndependentlyRecomputed:false as const,
  supplierBankDisbursementVerified:false as const,
  adjustmentsCovered:false as const,
  supplierApAccountBalanceCertified:false as const,
  fullSourceToJournalReconciliationCertified:false as const,
  canPostJournal:false as const
 };
}

export type GrnApSourceDigestProof={
 sourceVerified:boolean;recomputedDigest:string|null;storedDigest:string|null;
 digestMatches:boolean;sourceAmountMinor:string|null;
 sourceEventCount:string;reason:string|null
};
export function attachRecomputedGrnApDigest(
 base:ReturnType<typeof projectGrnApJournalReadback>,proof:GrnApSourceDigestProof|null
){
 if(proof===null)return {...base,currentSourceDigestMatches:false as const,
  currentSourceEventCount:null as string|null,sourceDigestReason:null as string|null};
 if(typeof proof.sourceVerified!=='boolean'||typeof proof.digestMatches!=='boolean'||
  !bounded(proof.sourceEventCount)||BigInt(proof.sourceEventCount)>100n||
  (proof.recomputedDigest!==null&&!sha.test(proof.recomputedDigest))||
  (proof.storedDigest!==null&&!sha.test(proof.storedDigest))||
  (proof.sourceAmountMinor!==null&&!bounded(proof.sourceAmountMinor))||
  (proof.reason!==null&&(typeof proof.reason!=='string'||
   !/^[A-Z][A-Z0-9_]{2,90}$/.test(proof.reason)))||
  (proof.sourceVerified&&(!proof.recomputedDigest||!proof.sourceAmountMinor||
    proof.sourceEventCount==='0'))||
  (!proof.sourceVerified&&(proof.recomputedDigest!==null||
    proof.sourceAmountMinor!==null||proof.sourceEventCount!=='0'||proof.digestMatches))||
  (proof.digestMatches&&(!proof.sourceVerified||
    proof.recomputedDigest!==proof.storedDigest||proof.reason!==null)))
  throw Error('GL05BA_SOURCE_DIGEST_PROOF_INVALID');
 const supported=base.journal!==null&&base.bookedAmountAndStoredAuditMatch;
 const amountValid=proof.sourceVerified&&proof.sourceAmountMinor===base.receiptAmountMinor;
 const storedValid=base.journal!==null&&proof.storedDigest===base.journal.sourceDigest;
 const matching=Boolean(supported&&amountValid&&storedValid&&proof.digestMatches&&
  proof.recomputedDigest===base.journal?.sourceDigest&&
  base.recordedPaymentCount==='0'&&base.recordedReturnCount==='0');
 let status:GrnApReadbackStatus| 'POSTED_GRN_SOURCE_DIGEST_MATCHED'|
  'POSTED_GRN_SOURCE_DIGEST_MISMATCH'|'POSTED_GRN_SOURCE_EVIDENCE_UNVERIFIED'=base.status;
 if(base.status==='STORED_JOURNAL_AMOUNT_AUDIT_MATCH_DIGEST_UNCHECKED'){
  status=matching?'POSTED_GRN_SOURCE_DIGEST_MATCHED':
    proof.sourceVerified?'POSTED_GRN_SOURCE_DIGEST_MISMATCH':
     'POSTED_GRN_SOURCE_EVIDENCE_UNVERIFIED';
 }
 return {...base,status,currentSourceDigestRecomputed:proof.sourceVerified,
  currentSourceDigestMatches:matching,
  currentSourceEventCount:proof.sourceEventCount,sourceDigestReason:proof.reason,
  journalReceiptIndependentlyRecomputed:false as const,
  supplierBankDisbursementVerified:false as const,
  supplierApAccountBalanceCertified:false as const,
  fullSourceToJournalReconciliationCertified:false as const,
  canPostJournal:false as const
 };
}


export type GrnApJournalReceiptProof={
 journalFound:boolean;recomputedReceiptDigest:string|null;
 storedReceiptDigest:string|null;receiptDigestMatches:boolean;
 storedSourceDigest:string|null;bookedAmountMinor:string|null;
 auditCount:string;auditMatches:boolean;journalLinesValid:boolean;
 reason:string|null
};
export function attachGrnApJournalReceipt(
 base:ReturnType<typeof attachRecomputedGrnApDigest>,
 proof:GrnApJournalReceiptProof|null
){
 if(proof===null){
  if(base.journal!==null)throw Error('GL05BB_MISSING_POSTED_JOURNAL_PROOF');
  return {...base,journalReceiptMatches:false as const,journalReceiptAuditMatches:false as const,
    journalReceiptReason:null as string|null};
 }
 if(typeof proof.journalFound!=='boolean'||
  typeof proof.receiptDigestMatches!=='boolean'||
  typeof proof.auditMatches!=='boolean'||
  typeof proof.journalLinesValid!=='boolean'||
  !bounded(proof.auditCount)||BigInt(proof.auditCount)>100n||
  (proof.recomputedReceiptDigest!==null&&!sha.test(proof.recomputedReceiptDigest))||
  (proof.storedReceiptDigest!==null&&!sha.test(proof.storedReceiptDigest))||
  (proof.storedSourceDigest!==null&&!sha.test(proof.storedSourceDigest))||
  (proof.bookedAmountMinor!==null&&!bounded(proof.bookedAmountMinor))||
  (proof.reason!==null&&(typeof proof.reason!=='string'||
    !/^[A-Z][A-Z0-9_]{2,90}$/.test(proof.reason)))||
  (proof.receiptDigestMatches&&(proof.recomputedReceiptDigest===null||
    proof.recomputedReceiptDigest!==proof.storedReceiptDigest||
    !proof.journalLinesValid))||
  (proof.auditMatches&&proof.auditCount!=='1')||
  (!proof.journalFound&&(proof.recomputedReceiptDigest!==null||
    proof.storedReceiptDigest!==null||proof.storedSourceDigest!==null||
    proof.bookedAmountMinor!==null||proof.receiptDigestMatches||
    proof.journalLinesValid||proof.auditMatches||proof.auditCount!=='0'))||
  (proof.journalFound&&(!proof.storedReceiptDigest||!proof.storedSourceDigest||
    !proof.bookedAmountMinor))||
  (proof.receiptDigestMatches&&proof.auditMatches&&proof.reason!==null))
  throw Error('GL05BB_JOURNAL_RECEIPT_PROOF_INVALID');
 if(!proof.journalFound||base.journal===null||
  proof.storedReceiptDigest!==base.journal.receiptDigest||
  proof.storedSourceDigest!==base.journal.sourceDigest||
  proof.bookedAmountMinor!==base.journal.debitMinor)
  throw Error('GL05BB_JOURNAL_RECEIPT_DIFFERENT_SOURCE');
 const digestRecomputed=proof.recomputedReceiptDigest!==null&&proof.journalLinesValid;
 const matches=Boolean(digestRecomputed&&proof.receiptDigestMatches&&
   proof.auditMatches&&proof.auditCount==='1'&&
   proof.recomputedReceiptDigest===base.journal.receiptDigest&&
   proof.bookedAmountMinor===base.journal.creditMinor);
 let status:typeof base.status|
  'POSTED_GRN_SOURCE_AND_JOURNAL_RECEIPTS_MATCHED'|
  'POSTED_GRN_JOURNAL_RECEIPT_MISMATCH'|
  'POSTED_GRN_JOURNAL_RECEIPT_EVIDENCE_INVALID'=base.status;
 if(base.status==='POSTED_GRN_SOURCE_DIGEST_MATCHED'){
  status=matches?'POSTED_GRN_SOURCE_AND_JOURNAL_RECEIPTS_MATCHED':
    digestRecomputed?'POSTED_GRN_JOURNAL_RECEIPT_MISMATCH':
     'POSTED_GRN_JOURNAL_RECEIPT_EVIDENCE_INVALID';
 }
 return {...base,status,
  journalReceiptIndependentlyRecomputed:Boolean(digestRecomputed),
  journalReceiptMatches:matches,journalReceiptAuditMatches:proof.auditMatches,
  journalReceiptReason:proof.reason,
  supplierBankDisbursementVerified:false as const,
  adjustmentsCovered:false as const,
  supplierApAccountBalanceCertified:false as const,
  fullSourceToJournalReconciliationCertified:false as const,
  canPostJournal:false as const
 };
}

export async function loadGrnApJournalReadbackTx(tx:PoolClient,shopId:string,receiptId:string){
 if(!uuid.test(shopId)||!uuid.test(receiptId))throw Error('GL05AZ_INVALID_SCOPE');
 const sql=[
  'SELECT receipt_id AS "receiptId",receipt_total_minor AS "receiptTotalMinor",',
  'payable_id AS "payableId",payable_amount_minor AS "payableAmountMinor",',
  'payment_count::text AS "paymentCount",return_count::text AS "returnCount",',
  'journal_id AS "journalId",journal_source_kind AS "journalSourceKind",',
  'journal_source_id AS "journalSourceId",',
  'journal_source_digest AS "journalSourceDigest",',
  'journal_receipt_digest AS "journalReceiptDigest",',
  'to_char(journal_effective_day,\'YYYY-MM-DD\') AS "journalDay",',
  'journal_debit_minor AS "journalDebitMinor",',
  'journal_credit_minor AS "journalCreditMinor",journal_lines AS "journalLines",',
  'audit_count::text AS "auditCount",audit_exact_match AS "auditExactMatch"',
  'FROM public.g17_grn_ap_journal_readback($1::uuid,$2::uuid)'
 ].join(' ');
 const q=await tx.query<GrnApReadbackRow>(sql,[shopId,receiptId]);
 if(q.rows.length!==1)throw Error('GL05AZ_READBACK_NOT_SINGLE_ROW');

 const base=projectGrnApJournalReadback(receiptId,q.rows[0]);
 if(base.journal===null)return attachGrnApJournalReceipt(attachRecomputedGrnApDigest(base,null),null);
 const proof=await tx.query<GrnApSourceDigestProof>([
  'SELECT source_verified AS "sourceVerified",',
  'recomputed_digest AS "recomputedDigest",',
  'stored_digest AS "storedDigest",digest_matches AS "digestMatches",',
  'source_amount_minor AS "sourceAmountMinor",',
  'source_event_count::text AS "sourceEventCount",reason',
  'FROM public.g17_recompute_grn_ap_source_digest($1::uuid,$2::uuid)'
 ].join(' '),[shopId,receiptId]);
 if(proof.rows.length!==1)throw Error('GL05BA_SOURCE_DIGEST_PROOF_NOT_SINGLE');
 const source=attachRecomputedGrnApDigest(base,proof.rows[0]);
 const receipt=await tx.query<GrnApJournalReceiptProof>([
  'SELECT journal_found AS "journalFound",',
  'recomputed_receipt_digest AS "recomputedReceiptDigest",',
  'stored_receipt_digest AS "storedReceiptDigest",',
  'receipt_digest_matches AS "receiptDigestMatches",',
  'stored_source_digest AS "storedSourceDigest",',
  'booked_amount_minor AS "bookedAmountMinor",',
  'audit_count::text AS "auditCount",audit_matches AS "auditMatches",',
  'journal_lines_valid AS "journalLinesValid",reason',
  'FROM public.g17_recompute_grn_ap_journal_receipt($1::uuid,$2::uuid)'
 ].join(' '),[shopId,receiptId]);
 if(receipt.rows.length!==1)throw Error('GL05BB_JOURNAL_RECEIPT_NOT_SINGLE');
 return attachGrnApJournalReceipt(source,receipt.rows[0]);
}
