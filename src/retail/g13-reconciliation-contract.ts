import {createHash} from 'node:crypto';
import {z} from 'zod';

/** G13 evidence-only reconciliation. Neither imports nor previews attest provider success. */
export const G13_MAX_MINOR=9007199254740991n;
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(x=>{
  const d=new Date(x+'T00:00:00Z');
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===x;
},'Invalid calendar day');
const amount=z.string().regex(/^[1-9][0-9]{0,15}$/)
  .refine(x=>/^[1-9][0-9]{0,15}$/.test(x)&&BigInt(x)<=G13_MAX_MINOR,'Amount exceeds exact poisha range');
const fee=z.string().regex(/^(0|[1-9][0-9]{0,15})$/)
  .refine(x=>/^(0|[1-9][0-9]{0,15})$/.test(x)&&BigInt(x)<=G13_MAX_MINOR,'Fee exceeds exact poisha range');
const reference=z.string().trim().min(3).max(160);
export const g13Line=z.strictObject({
  reference,
  direction:z.enum(['IN','OUT']),
  entryKind:z.enum(['POSTED','PENDING','PARTIAL','FAILED','REVERSAL']),
  failureCode:z.string().trim().min(3).max(80).nullable().optional(),
  reversesReference:reference.nullable(),
  // Statement booking amount. For incoming receipts, source gross = booked + fee;
  // for outgoing payments, bank debit = source principal + fee. This is operator
  // evidence only: no fee expense, invoice payment, refund or bank balance is posted.
  amountMinor:amount,
  feeMinor:fee.default('0'),
  settledOn:day
}).refine(x=>x.entryKind==='REVERSAL' ? x.reversesReference!==null : x.reversesReference===null,
  'Reversal must name original provider reference')
  .refine(x=>x.entryKind==='FAILED' ? Boolean(x.failureCode) : !x.failureCode,
    'Only reported failures require a failure code')
  .refine(x=>x.entryKind==='POSTED'||x.feeMinor==='0','Only posted rows may carry a fee')
  .refine(x=>x.direction==='IN'||(fee.safeParse(x.feeMinor).success&&amount.safeParse(x.amountMinor).success&&BigInt(x.amountMinor)>BigInt(x.feeMinor)),
    'Outgoing booked amount must exceed fee');
export const g13Import=z.strictObject({
  providerCode:z.string().regex(/^[A-Z][A-Z0-9_]{1,31}$/),
  rail:z.enum(['BANK','MOBILE']),
  accountLabel:z.string().trim().min(2).max(80),
  periodStart:day,periodEnd:day,
  lines:z.array(g13Line).min(1).max(250)
}).refine(x=>x.periodStart<=x.periodEnd&&
  x.lines.every(y=>y.settledOn>=x.periodStart&&y.settledOn<=x.periodEnd),
  'Statement rows must be within the declared period');
export const g13Match=z.strictObject({
  statementLineId:z.string().uuid(),
  sourceKind:z.enum(['INVOICE_PAYMENT','REFUND_RECORD','EXPENSE_PAYMENT',
    'SUPPLIER_PAYMENT','SUPPLIER_REFUND_RECEIPT']),
  sourceId:z.string().uuid(),
  amountMinor:amount,
  reviewReason:z.string().trim().min(8).max(300)
});
export const g13Reversal=z.strictObject({
  reviewReason:z.string().trim().min(8).max(300)
});
export type G13Line=z.infer<typeof g13Line>;
export type G13Import=z.infer<typeof g13Import>;
export type G13Match=z.infer<typeof g13Match>;
export function canonicalReference(s:string):string{return s.trim().toUpperCase();}
export function statementDigest(statement:G13Import):string{
  // SHA only fingerprints operator input, never proves provider authenticity.
  return createHash('sha256').update(JSON.stringify(statement)).digest('hex');
}
export type G13Source={kind:G13Match['sourceKind'];id:string;method:'MANUAL_BANK'|'MANUAL_MOBILE'|'CASH';
  amountMinor:string;reference:string|null;eventOn:string|null};
export type G13MatchResult={
  eligible:boolean;reason:'MATCH'|'REVERSAL'|'PENDING_SETTLEMENT'|'REFERENCE_MISSING'|
    'REFERENCE_MISMATCH'|'RAIL_MISMATCH'|'DIRECTION_MISMATCH'|'AMOUNT_MISMATCH'|
    'DUPLICATE_REFERENCE'|'PARTIAL_SETTLEMENT'|'REPORTED_FAILURE';
  crossDate:boolean;providerVerified:false;feeMinor:string;
};
/** Candidate preview only; database trigger independently validates matching. */
export function evaluateG13Match(line:z.input<typeof g13Line>,rail:'BANK'|'MOBILE',
  source:G13Source,duplicateReference=false):G13MatchResult{
  const feeMinor=line.feeMinor??'0';
  const answer=(reason:G13MatchResult['reason']):G13MatchResult=>({
    eligible:reason==='MATCH',reason,
    crossDate:source.eventOn!==null&&line.settledOn!==source.eventOn,
    providerVerified:false,feeMinor
  });
  if(line.entryKind==='REVERSAL')return answer('REVERSAL');
  if(line.entryKind==='PENDING')return answer('PENDING_SETTLEMENT');
  if(line.entryKind==='FAILED')return answer('REPORTED_FAILURE');
  if(line.entryKind==='PARTIAL')return answer('PARTIAL_SETTLEMENT');
  if(duplicateReference)return answer('DUPLICATE_REFERENCE');
  if(!source.reference)return answer('REFERENCE_MISSING');
  if(canonicalReference(source.reference)!==canonicalReference(line.reference))
    return answer('REFERENCE_MISMATCH');
  if(rail==='BANK'&&source.method!=='MANUAL_BANK'||
     rail==='MOBILE'&&source.method!=='MANUAL_MOBILE')
    return answer('RAIL_MISMATCH');
  if((['INVOICE_PAYMENT','SUPPLIER_REFUND_RECEIPT'] as string[]).includes(source.kind)
    ? line.direction!=='IN' : line.direction!=='OUT')return answer('DIRECTION_MISMATCH');
  if(!amount.safeParse(source.amountMinor).success)return answer('AMOUNT_MISMATCH');
  const booked=BigInt(line.amountMinor),chargedFee=BigInt(feeMinor);
  const expected=line.direction==='IN'?booked+chargedFee:booked-chargedFee;
  if(expected<1n||expected>G13_MAX_MINOR||BigInt(source.amountMinor)!==expected)
    return answer('AMOUNT_MISMATCH');
  return answer('MATCH');
}
