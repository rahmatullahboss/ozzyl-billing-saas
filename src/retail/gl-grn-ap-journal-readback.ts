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


export type GrnApAdjustmentEvidenceRow={
 receiptFound:boolean;payableFound:boolean;sourceConsistent:boolean;
 scanOverflow:boolean;paymentCount:string;returnCount:string;
 refundReceiptCount:string;originalMinor:string|null;
 recordedPaymentMinor:string|null;returnCreditMinor:string|null;
 apOffsetMinor:string|null;refundReceivableMinor:string|null;
 recordedRefundReceiptMinor:string|null;recordedDueMinor:string|null;
 reason:string
};
export function projectGrnApRecordedAdjustments(
 base:ReturnType<typeof projectGrnApJournalReadback>,
 row:GrnApAdjustmentEvidenceRow
){
 const keys=['paymentCount','returnCount','refundReceiptCount'] as const;
 const amounts=['originalMinor','recordedPaymentMinor','returnCreditMinor',
  'apOffsetMinor','refundReceivableMinor','recordedRefundReceiptMinor','recordedDueMinor'] as const;
 if(typeof row.receiptFound!=='boolean'||typeof row.payableFound!=='boolean'||
  typeof row.sourceConsistent!=='boolean'||typeof row.scanOverflow!=='boolean'||
  keys.some(k=>!bounded(row[k])||BigInt(row[k])>1000n)||
  amounts.some(k=>row[k]!==null&&!bounded(row[k]))||
  typeof row.reason!=='string'||!/^[A-Z][A-Z0-9_]{2,90}$/.test(row.reason)||
  row.receiptFound!==(base.receiptAmountMinor!==null)||
  row.payableFound!==(base.payableAmountMinor!==null)||
  row.paymentCount!==base.recordedPaymentCount||
  row.returnCount!==base.recordedReturnCount||
  (row.sourceConsistent&&(row.scanOverflow||row.originalMinor===null||
   amounts.some(k=>row[k]===null)))||
  (!row.sourceConsistent&&amounts.some(k=>row[k]!==null))||
  (!row.payableFound&&row.sourceConsistent)||
  (row.scanOverflow&&row.sourceConsistent))
  throw Error('GL05BC_ADJUSTMENT_SOURCE_PROOF_INVALID');
 let status:'NO_RECEIPT_OR_PAYABLE'|'RECORDED_ADJUSTMENTS_NOT_GL_VERIFIED'|
  'NO_RECORDED_ADJUSTMENTS'|'ADJUSTMENT_SOURCE_CONFLICT'|'SOURCE_SCAN_OVERFLOW';
 if(!row.receiptFound||!row.payableFound)status='NO_RECEIPT_OR_PAYABLE';
 else if(row.scanOverflow)status='SOURCE_SCAN_OVERFLOW';
 else if(!row.sourceConsistent)status='ADJUSTMENT_SOURCE_CONFLICT';
 else if(row.paymentCount!=='0'||row.returnCount!=='0'||row.refundReceiptCount!=='0')
  status='RECORDED_ADJUSTMENTS_NOT_GL_VERIFIED';
 else status='NO_RECORDED_ADJUSTMENTS';
 if(row.sourceConsistent){
  const original=BigInt(row.originalMinor!),paid=BigInt(row.recordedPaymentMinor!),
   returnCredit=BigInt(row.returnCreditMinor!),ap=BigInt(row.apOffsetMinor!),
   claim=BigInt(row.refundReceivableMinor!),recordedRefund=BigInt(row.recordedRefundReceiptMinor!),
   due=BigInt(row.recordedDueMinor!);
  if(original!==BigInt(base.payableAmountMinor!)||
   paid+ap>original||returnCredit!==ap+claim||
   recordedRefund>claim||due!==original-paid-ap||
   row.reason!==(status==='NO_RECORDED_ADJUSTMENTS'?
    'NO_RECORDED_ADJUSTMENTS':'RECORDED_ONLY_NOT_BANK_OR_GL_CERTIFIED'))
   throw Error('GL05BC_ADJUSTMENT_TOTAL_OR_STATUS_CONFLICT');
 }
 return {
  mode:'GRN_AP_RECORDED_ADJUSTMENT_EVIDENCE_ONLY' as const,status,
  reason:row.reason,
  paymentCount:row.paymentCount,returnCount:row.returnCount,
  refundReceiptCount:row.refundReceiptCount,
  originalMinor:row.originalMinor,recordedPaymentMinor:row.recordedPaymentMinor,
  returnCreditMinor:row.returnCreditMinor,apOffsetMinor:row.apOffsetMinor,
  refundReceivableMinor:row.refundReceivableMinor,
  recordedRefundReceiptMinor:row.recordedRefundReceiptMinor,
  recordedDueMinor:row.recordedDueMinor,
  sourceConsistent:row.sourceConsistent,scanOverflow:row.scanOverflow,
  recordedEvidenceOnly:true as const,
  bankOrCashDisbursementVerified:false as const,
  supplierRefundReceiptBankVerified:false as const,
  compensatingJournalVerified:false as const,
  supplierApAccountBalanceCertified:false as const,
  canPostJournal:false as const
 };
}


export type GrnApReturnCarryingCostRow={
 receiptFound:boolean;payableFound:boolean;sourceConsistent:boolean;
 scanOverflow:boolean;returnCount:string;verifiedReturnCount:string;
 returnCreditMinor:string|null;verifiedCarryingCostMinor:string|null;
 carryingCostMinusCreditMinor:string|null;reason:string
};
export function projectGrnApReturnCarryingCost(
 adjustment:ReturnType<typeof projectGrnApRecordedAdjustments>,
 proof:GrnApReturnCarryingCostRow
){
 const moneyOrNull=[proof.returnCreditMinor,proof.verifiedCarryingCostMinor];
 const signedMinor=/^(?:0|-?[1-9][0-9]*)$/;
 if(typeof proof.receiptFound!=='boolean'||typeof proof.payableFound!=='boolean'||
  typeof proof.sourceConsistent!=='boolean'||typeof proof.scanOverflow!=='boolean'||
  !bounded(proof.returnCount)||!bounded(proof.verifiedReturnCount)||
  BigInt(proof.verifiedReturnCount)>BigInt(proof.returnCount)||
  BigInt(proof.returnCount)>101n||
  moneyOrNull.some(n=>n!==null&&!bounded(n))||
  (proof.carryingCostMinusCreditMinor!==null&&
   (typeof proof.carryingCostMinusCreditMinor!=='string'||
    !signedMinor.test(proof.carryingCostMinusCreditMinor)||
    BigInt(proof.carryingCostMinusCreditMinor)>max||
    BigInt(proof.carryingCostMinusCreditMinor)<-max))||
  typeof proof.reason!=='string'||!/^[A-Z][A-Z0-9_]{2,90}$/.test(proof.reason)||
  (proof.scanOverflow&&(proof.returnCount!=='101'||proof.sourceConsistent))||
  (proof.sourceConsistent&&(proof.scanOverflow||
   !proof.receiptFound||!proof.payableFound||
   proof.verifiedReturnCount!==proof.returnCount||
   moneyOrNull.some(n=>n===null)||
   proof.carryingCostMinusCreditMinor===null))||
  (!proof.sourceConsistent&&(moneyOrNull.some(n=>n!==null)||
    proof.carryingCostMinusCreditMinor!==null))||
  (proof.returnCount!==adjustment.returnCount&&
   !(proof.scanOverflow&&BigInt(adjustment.returnCount)>100n)))
  throw Error('GL05BD_RETURN_COST_PROOF_INVALID');
 let status:'NO_RECORDED_RETURNS'|'CARRYING_COST_VERIFIED_NOT_GL'|
  'CARRYING_COST_CREDIT_VARIANCE'|'SOURCE_UNVERIFIED'|'SOURCE_SCAN_OVERFLOW';
 if(proof.scanOverflow)status='SOURCE_SCAN_OVERFLOW';
 else if(!proof.sourceConsistent)status='SOURCE_UNVERIFIED';
 else if(proof.returnCount==='0')status='NO_RECORDED_RETURNS';
 else if(proof.carryingCostMinusCreditMinor==='0')status='CARRYING_COST_VERIFIED_NOT_GL';
 else status='CARRYING_COST_CREDIT_VARIANCE';
 if(proof.sourceConsistent){
  const credit=BigInt(proof.returnCreditMinor!),cost=BigInt(proof.verifiedCarryingCostMinor!);
  if(cost-credit!==BigInt(proof.carryingCostMinusCreditMinor!)||
   (adjustment.sourceConsistent&&credit!==BigInt(adjustment.returnCreditMinor!))||
   proof.reason!==(status==='NO_RECORDED_RETURNS'?'NO_RECORDED_RETURNS':
    status==='CARRYING_COST_VERIFIED_NOT_GL'?
     'CARRYING_COST_EQUALS_CREDIT_NOT_SETTLEMENT':
     'CARRYING_COST_CREDIT_VARIANCE_REVIEW_REQUIRED'))
   throw Error('GL05BD_RETURN_COST_AMOUNT_OR_REASON_CONFLICT');
 }
 return {
  mode:'SUPPLIER_RETURN_CARRYING_COST_SOURCE_READONLY' as const,status,
  reason:proof.reason,returnCount:proof.returnCount,
  verifiedReturnCount:proof.verifiedReturnCount,
  returnCreditMinor:proof.returnCreditMinor,
  verifiedCarryingCostMinor:proof.verifiedCarryingCostMinor,
  carryingCostMinusCreditMinor:proof.carryingCostMinusCreditMinor,
  sourceVerified:proof.sourceConsistent,
  scanOverflow:proof.scanOverflow,
  supplierCreditIsNotInventoryCost:true as const,
  costVarianceIsNotProfit:true as const,
  bankOrCashDisbursementVerified:false as const,
  supplierReturnCompensatingJournalVerified:false as const,
  financialStatementsCertified:false as const,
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
 const adjustments=await tx.query<GrnApAdjustmentEvidenceRow>([
  'SELECT receipt_found AS "receiptFound",',
  'payable_found AS "payableFound",source_consistent AS "sourceConsistent",',
  'scan_overflow AS "scanOverflow",payment_count::text AS "paymentCount",',
  'return_count::text AS "returnCount",refund_receipt_count::text AS "refundReceiptCount",',
  'original_minor AS "originalMinor",recorded_payment_minor AS "recordedPaymentMinor",',
  'return_credit_minor AS "returnCreditMinor",ap_offset_minor AS "apOffsetMinor",',
  'refund_receivable_minor AS "refundReceivableMinor",',
  'recorded_refund_receipt_minor AS "recordedRefundReceiptMinor",',
  'recorded_due_minor AS "recordedDueMinor",reason',
  'FROM public.g17_grn_ap_adjustment_source_readback($1::uuid,$2::uuid)'
 ].join(' '),[shopId,receiptId]);
 if(adjustments.rows.length!==1)throw Error('GL05BC_ADJUSTMENT_PROOF_NOT_SINGLE');
 const adjustmentSource=projectGrnApRecordedAdjustments(base,adjustments.rows[0]);
 const returnCost=await tx.query<GrnApReturnCarryingCostRow>([
  'SELECT receipt_found AS "receiptFound",payable_found AS "payableFound",',
  'source_consistent AS "sourceConsistent",scan_overflow AS "scanOverflow",',
  'return_count::text AS "returnCount",',
  'verified_return_count::text AS "verifiedReturnCount",',
  'return_credit_minor AS "returnCreditMinor",',
  'verified_carrying_cost_minor AS "verifiedCarryingCostMinor",',
  'carrying_cost_minus_credit_minor AS "carryingCostMinusCreditMinor",reason',
  'FROM public.g17_grn_ap_supplier_return_cost_readback($1::uuid,$2::uuid)'
 ].join(' '),[shopId,receiptId]);
 if(returnCost.rows.length!==1)throw Error('GL05BD_RETURN_COST_NOT_SINGLE');
 const supplierReturnCost=projectGrnApReturnCarryingCost(adjustmentSource,returnCost.rows[0]);
 if(base.journal===null)return {...attachGrnApJournalReceipt(
  attachRecomputedGrnApDigest(base,null),null),adjustmentSource,supplierReturnCost};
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
 return {...attachGrnApJournalReceipt(source,receipt.rows[0]),adjustmentSource,supplierReturnCost};
}
