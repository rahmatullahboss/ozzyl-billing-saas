import {createHash} from 'node:crypto';
import {z} from 'zod';

/** G13 evidence-only rail reconciliation. Not a PSP integration or a source of money. */
export const G13_MAX_MINOR=9007199254740991n;
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(x=>{
  const d=new Date(x+'T00:00:00Z');
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===x;
},'Invalid calendar day');
const amount=z.string().regex(/^[1-9][0-9]{0,15}$/)
  .refine(x=>/^[1-9][0-9]{0,15}$/.test(x)&&BigInt(x)<=G13_MAX_MINOR,'Amount exceeds exact poisha range');
const reference=z.string().trim().min(3).max(160);
export const g13Line=z.strictObject({
  reference,
  direction:z.enum(['IN','OUT']),
  entryKind:z.enum(['POSTED','REVERSAL']),
  reversesReference:reference.nullable(),
  amountMinor:amount,
  settledOn:day
}).refine(x=>x.entryKind==='REVERSAL' ? x.reversesReference!==null : x.reversesReference===null,
  'Reversal must name original provider reference');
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
  // The digest fingerprints the imported JSON, not an authenticated bank file.
  return createHash('sha256').update(JSON.stringify(statement)).digest('hex');
}
export type G13Source={kind:G13Match['sourceKind'];id:string;method:'MANUAL_BANK'|'MANUAL_MOBILE'|'CASH';
  amountMinor:string;reference:string|null;eventOn:string|null};
export type G13MatchResult={
  eligible:boolean;reason:'MATCH'|'REVERSAL'|'REFERENCE_MISSING'|'REFERENCE_MISMATCH'|
    'RAIL_MISMATCH'|'DIRECTION_MISMATCH'|'AMOUNT_MISMATCH'|'DUPLICATE_REFERENCE';
  crossDate:boolean;providerVerified:false;
};
/** Use for candidate preview ONLY. An owner-reviewed match must also pass SQL trigger validation. */
export function evaluateG13Match(line:G13Line,rail:'BANK'|'MOBILE',
  source:G13Source,duplicateReference=false):G13MatchResult{
  const answer=(reason:G13MatchResult['reason']):G13MatchResult=>({
    eligible:reason==='MATCH',reason,
    crossDate:source.eventOn!==null&&line.settledOn!==source.eventOn,
    providerVerified:false
  });
  if(line.entryKind!=='POSTED')return answer('REVERSAL');
  if(duplicateReference)return answer('DUPLICATE_REFERENCE');
  if(!source.reference)return answer('REFERENCE_MISSING');
  if(canonicalReference(source.reference)!==canonicalReference(line.reference))
    return answer('REFERENCE_MISMATCH');
  if(rail==='BANK'&&source.method!=='MANUAL_BANK'||
     rail==='MOBILE'&&source.method!=='MANUAL_MOBILE')
    return answer('RAIL_MISMATCH');
  if((['INVOICE_PAYMENT','SUPPLIER_REFUND_RECEIPT'] as string[]).includes(source.kind)
    ? line.direction!=='IN' : line.direction!=='OUT')return answer('DIRECTION_MISMATCH');
  // Reconciliation reads old manually recorded values as well as imported
  // statement rows. Do not let a malformed/overflowing legacy amount throw
  // or match: no money is verified by this preview.
  if(!amount.safeParse(source.amountMinor).success||
     !amount.safeParse(line.amountMinor).success||
     BigInt(source.amountMinor)!==BigInt(line.amountMinor))return answer('AMOUNT_MISMATCH');
  return answer('MATCH');
}
