/**
 * Future expense -> GL source admission contract (pure, no SQL, no routes).
 * Defines deterministic source digest and admission assessment for
 * EXPENSE_RECORDED and EXPENSE_PAYMENT_RECORDED. This slice is blocked by
 * default: no account mapping, no journal proposal, canPostJournal false.
 * A later posting slice must repeat source validation in its own locked tx.
 */
import {createHash} from 'node:crypto';

export type ExpenseSourceKind='EXPENSE_RECORDED'|'EXPENSE_PAYMENT_RECORDED';
export type ExpenseSourceStatus='RECORDED'|'VOIDED';
type ExpenseBase={
  shopId:string;amountMinor:string;occurredOn:string;recordedAt:string;recordedDhakaDay:string;status:ExpenseSourceStatus;
};
export type ExpenseRecordedSource=ExpenseBase&{sourceKind:'EXPENSE_RECORDED';expenseId:string};
export type ExpensePaymentRecordedSource=ExpenseBase&{sourceKind:'EXPENSE_PAYMENT_RECORDED';expensePaymentId:string;expenseId:string};
export type ExpenseSource=ExpenseRecordedSource|ExpensePaymentRecordedSource;

export type ExpenseSourceAdmission={
  mode:'EXPENSE_SOURCE_ADMISSION_ONLY';sourceKind:ExpenseSourceKind;status:'BLOCKED';
  blockers:string[];shopId:string|null;sourceId:string|null;effectiveDay:string|null;
  sourceKey:string|null;sourceDigest:string|null;proposal:null;check:null;
  canPostJournal:false;noAccountMapping:true;
};
export type ExpenseSourceReceipt={sourceKey:string;sourceDigest:string};

const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const day=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&s>='2000-01-01'&&s<='9998-12-31'&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const instant=(s:unknown):s is string=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(s)&&day(s.slice(0,10))&&Number.isFinite(Date.parse(s))&&Number(s.slice(11,13))<24&&Number(s.slice(14,16))<60&&Number(s.slice(17,19))<60;
const dhakaDay=(s:string)=>new Date(Date.parse(s)+21600000).toISOString().slice(0,10);
const positive=(s:unknown):s is string=>typeof s==='string'&&/^[1-9]\d{0,18}$/.test(s)&&BigInt(s)<=9223372036854775807n;
const hash=(data:unknown)=>createHash('sha256').update(JSON.stringify(data)).digest('hex');

const blocked=(sourceKind:ExpenseSourceKind,shopId:string|null,sourceId:string|null,effectiveDay:string|null,
  sourceKey:string|null,sourceDigest:string|null,blockers:string[]):ExpenseSourceAdmission=>({
  mode:'EXPENSE_SOURCE_ADMISSION_ONLY',sourceKind,status:'BLOCKED',blockers:[...new Set(blockers)],
  shopId,sourceId,effectiveDay,sourceKey,sourceDigest,proposal:null,check:null,canPostJournal:false,noAccountMapping:true
});

function sourceIdOf(source:ExpenseSource):unknown{
  return source.sourceKind==='EXPENSE_RECORDED'?source.expenseId:source.expensePaymentId;
}

function baseGuards(source:ExpenseSource,expectedShopId?:string):{shopId:string|null;sourceId:string|null;effectiveDay:string|null;blockers:string[]}{
  const blockers:string[]=[];
  const shopId=uuid(source.shopId)?source.shopId:null;
  const rawId=sourceIdOf(source);
  const sourceId=uuid(rawId)?String(rawId):null;
  if(!shopId||!sourceId)blockers.push('EXPENSE_TENANT_OR_ID_INVALID');
  if(expectedShopId!==undefined&&(!uuid(expectedShopId)||shopId===null||shopId!==expectedShopId))blockers.push('EXPENSE_TENANT_MISMATCH');
  if(source.sourceKind==='EXPENSE_PAYMENT_RECORDED'&&(!uuid(source.expenseId)))blockers.push('EXPENSE_TENANT_OR_ID_INVALID');
  if(source.status==='VOIDED')blockers.push('EXPENSE_SOURCE_VOIDED');
  else if(source.status!=='RECORDED')blockers.push('EXPENSE_SOURCE_STATUS_INVALID');
  if(!positive(source.amountMinor))blockers.push('NONPOSITIVE_OR_INVALID_AMOUNT');
  const hasRecorded=instant(source.recordedAt)&&day(source.recordedDhakaDay)&&source.recordedDhakaDay===dhakaDay(source.recordedAt);
  const hasOccurred=day(source.occurredOn);
  if(!hasRecorded||!hasOccurred)blockers.push('EXPENSE_DATE_EVIDENCE_INCOMPLETE');
  else if(source.occurredOn>source.recordedDhakaDay)blockers.push('EXPENSE_DATE_EVIDENCE_INCOMPLETE');
  const effectiveDay=hasOccurred?source.occurredOn:null;
  return {shopId,sourceId,effectiveDay,blockers};
}

export function expenseSourceKey(sourceKind:ExpenseSourceKind,shopId:string,sourceId:string):string{
  return hash(['GL_SOURCE_V1',shopId,sourceKind,sourceId]);
}

export function computeExpenseRecordedSourceDigest(source:Omit<ExpenseRecordedSource,'sourceKind'>):string{
  return hash(['GL_EXPENSE_SOURCE_V1',source.shopId,source.expenseId,source.amountMinor,
    source.occurredOn,source.recordedAt,source.recordedDhakaDay,source.status]);
}

export function computeExpensePaymentRecordedSourceDigest(source:Omit<ExpensePaymentRecordedSource,'sourceKind'>):string{
  return hash(['GL_EXPENSE_PAYMENT_SOURCE_V1',source.shopId,source.expensePaymentId,source.expenseId,
    source.amountMinor,source.occurredOn,source.recordedAt,source.recordedDhakaDay,source.status]);
}

export function computeExpenseSourceDigest(source:ExpenseSource):string{
  return source.sourceKind==='EXPENSE_RECORDED'
    ?computeExpenseRecordedSourceDigest(source)
    :computeExpensePaymentRecordedSourceDigest(source);
}

const IDENTITY_BLOCKERS=new Set(['EXPENSE_TENANT_OR_ID_INVALID','EXPENSE_TENANT_MISMATCH','EXPENSE_SOURCE_STATUS_INVALID','NONPOSITIVE_OR_INVALID_AMOUNT','EXPENSE_DATE_EVIDENCE_INCOMPLETE']);

function assess(source:ExpenseSource,expectedShopId?:string):ExpenseSourceAdmission{
  const {shopId,sourceId,effectiveDay,blockers}=baseGuards(source,expectedShopId);
  const identityOk=shopId!==null&&sourceId!==null&&!blockers.some(b=>b==='EXPENSE_TENANT_OR_ID_INVALID'||b==='EXPENSE_TENANT_MISMATCH');
  const sourceKey=identityOk?expenseSourceKey(source.sourceKind,shopId,sourceId):null;
  const digestOk=sourceKey!==null&&!blockers.some(b=>IDENTITY_BLOCKERS.has(b));
  const sourceDigest=digestOk?computeExpenseSourceDigest(source):null;
  // A valid source is still blocked: no account mapping / no proposal in this slice.
  if(blockers.length>0)return blocked(source.sourceKind,shopId,sourceId,effectiveDay,sourceKey,sourceDigest,blockers);
  return blocked(source.sourceKind,shopId,sourceId,effectiveDay,sourceKey,sourceDigest,['NO_ACCOUNT_MAPPING']);
}

export function assessExpenseRecordedSource(source:Omit<ExpenseRecordedSource,'sourceKind'>,expectedShopId?:string):ExpenseSourceAdmission{
  return assess({...source,sourceKind:'EXPENSE_RECORDED'},expectedShopId);
}
export function assessExpensePaymentRecordedSource(source:Omit<ExpensePaymentRecordedSource,'sourceKind'>,expectedShopId?:string):ExpenseSourceAdmission{
  return assess({...source,sourceKind:'EXPENSE_PAYMENT_RECORDED'},expectedShopId);
}

/** Compare a retry against a stored source receipt. A candidate is comparable only
 * when its source identity is valid and it carries no guard blocker besides the
 * expected no-mapping block; otherwise replay/conflict cannot be trusted. */
export function compareExpenseSourceReceipt(
  candidate:Pick<ExpenseSourceAdmission,'sourceKey'|'sourceDigest'|'blockers'>,
  receipt:ExpenseSourceReceipt|null
):'INVALID'|'NO_RECEIPT'|'EXACT_REPLAY'|'SOURCE_CONFLICT'{
  if(!candidate.sourceKey||!candidate.sourceDigest)return 'INVALID';
  const comparableBlockers=candidate.blockers.filter(b=>b!=='NO_ACCOUNT_MAPPING');
  if(comparableBlockers.length>0)return 'INVALID';
  if(!receipt)return 'NO_RECEIPT';
  return receipt.sourceKey===candidate.sourceKey&&receipt.sourceDigest===candidate.sourceDigest
    ?'EXACT_REPLAY':'SOURCE_CONFLICT';
}
