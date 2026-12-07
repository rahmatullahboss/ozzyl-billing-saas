/**
 * Pure candidate policy resolver for the existing Dealer program.
 * No DB writes, receipt verification, contract amendment, accrual or payout.
 * Existing signed 50% contracts/CP66-73 remain unchanged until a forward
 * compatible persistence and signed policy migration is integrated.
 */
export type CommissionEvent = 'FIRST' | 'RENEWAL';
export type CommissionRounding = 'FLOOR' | 'HALF_UP';
export type CommissionTerms =
  | { mode:'DISABLED' }
  | { mode:'PERCENT'; rateBps:number }
  | { mode:'FIXED'; fixedMinor:string }
  | { mode:'COMBINED'; rateBps:number; fixedMinor:string };
export type CommissionRule = {
  policyId:string; version:number;
  partnerId?:string; groupId?:string; planId?:string; event?:CommissionEvent;
  effectiveFromMs:number; effectiveToMs?:number;
  terms:CommissionTerms; rounding:CommissionRounding;
};
export type CommissionContext = {
  partnerId:string; groupIds:readonly string[]; planId:string;
  event:CommissionEvent; settledAtMs:number;
  /** Exact eligible base, established separately by verified receipt evidence. */
  eligibleMinor:string;
};
const DENOM=10000n;
const MAX_MINOR=999999999999999n;
const fail=(code:string):never=>{throw new Error(code)};
function money(value:string):bigint {
  if(typeof value!=='string'||! /^(0|[1-9]\d{0,14})$/.test(value))return fail('INVALID_COMMISSION_MONEY');
  return BigInt(value);
}
function timestamp(v:number):boolean{return Number.isSafeInteger(v)&&v>=0}
function nonempty(v:unknown):boolean{return typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=160}
function checkRule(r:CommissionRule){
  if(!nonempty(r.policyId)||!Number.isSafeInteger(r.version)||r.version<1||
    !timestamp(r.effectiveFromMs)||(r.effectiveToMs!==undefined&&
    (!timestamp(r.effectiveToMs)||r.effectiveToMs<=r.effectiveFromMs))||
    [r.partnerId,r.groupId,r.planId].some(v=>v!==undefined&&!nonempty(v))||
    (r.partnerId!==undefined&&r.groupId!==undefined)||
    (r.event!==undefined&&r.event!=='FIRST'&&r.event!=='RENEWAL')||
    (r.rounding!=='FLOOR'&&r.rounding!=='HALF_UP'))fail('INVALID_COMMISSION_RULE');
  const t=r.terms;
  if(!t||!['DISABLED','PERCENT','FIXED','COMBINED'].includes(t.mode))fail('INVALID_COMMISSION_TERMS');
  if(t.mode==='PERCENT'||t.mode==='COMBINED'){
    if(!Number.isInteger(t.rateBps)||t.rateBps<0||t.rateBps>10000)fail('INVALID_COMMISSION_RATE');
  }
  if(t.mode==='FIXED'||t.mode==='COMBINED')money(t.fixedMinor);
}
/** Partner overrides outrank group/plan rules, then global default.
 * Within a scope, plan specificity outranks event-only. Group+plan outranks
 * group-only and plan-only; group-only and plan-only are intentionally tied
 * so overlapping equally specific policies fail closed.
 */
function rank(r:CommissionRule):number {
  const event=r.event===undefined?0:1;
  if(r.partnerId!==undefined)return 100+(r.planId===undefined?0:2)+event;
  return (r.groupId===undefined?0:2)+(r.planId===undefined?0:2)+event;
}
export function previewConfiguredCommission(rules:readonly CommissionRule[],c:CommissionContext){
  if(!nonempty(c.partnerId)||!nonempty(c.planId)||!Array.isArray(c.groupIds)||
    c.groupIds.some(v=>!nonempty(v))||!timestamp(c.settledAtMs)||
    (c.event!=='FIRST'&&c.event!=='RENEWAL'))fail('INVALID_COMMISSION_CONTEXT');
  const base=money(c.eligibleMinor);
  for(const r of rules)checkRule(r);
  const matches=rules.filter(r=>
    r.effectiveFromMs<=c.settledAtMs&&(r.effectiveToMs===undefined||c.settledAtMs<r.effectiveToMs)&&
    (r.partnerId===undefined||r.partnerId===c.partnerId)&&
    (r.groupId===undefined||c.groupIds.includes(r.groupId))&&
    (r.planId===undefined||r.planId===c.planId)&&(r.event===undefined||r.event===c.event));
  const boundary={earningPosted:false as const,payoutAuthorized:false as const,collectionVerified:false as const};
  if(!matches.length)return {status:'UNCONFIGURED' as const,...boundary};
  const best=Math.max(...matches.map(rank));
  const winners=matches.filter(r=>rank(r)===best);
  if(winners.length!==1)return fail('AMBIGUOUS_COMMISSION_POLICY');
  const r=winners[0]!;
  const snapshot={policyId:r.policyId,version:r.version,partnerId:c.partnerId,planId:c.planId,
    event:c.event,settledAtMs:c.settledAtMs,eligibleMinor:base.toString(),
    terms:{...r.terms},rounding:r.rounding};
  if(r.terms.mode==='DISABLED')return {status:'DISABLED' as const,snapshot,...boundary};
  const bps=r.terms.mode==='FIXED'?0:r.terms.rateBps;
  const fixed=r.terms.mode==='PERCENT'?0n:money(r.terms.fixedMinor);
  const numerator=base*BigInt(bps)+fixed*DENOM;
  const floor=numerator/DENOM;
  const remainder=numerator%DENOM;
  const rounded=floor+(r.rounding==='HALF_UP'&&remainder>=5000n?1n:0n);
  // No implicit exception for commission greater than the eligible base.
  if(numerator>base*DENOM||rounded>MAX_MINOR)fail('COMMISSION_EXCEEDS_ELIGIBLE_BASE');
  return {status:'PREVIEW' as const,snapshot,commissionMinor:rounded.toString(),
    exactFloorMinor:floor.toString(),fractionalPaisaBps:Number(remainder),...boundary};
}
