export type OriginalPaymentAllocation={paymentId:string;amountMinor:number};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The original payment IDs, not only the sum, must match the frozen preview. */
export function verifyImmediateRefundAllocations(value:unknown,expected:readonly OriginalPaymentAllocation[],total:number):boolean{
  if(!Array.isArray(value)||!Array.isArray(expected)||!value.length||value.length!==expected.length)return false;
  if(expected.some(p=>!p||typeof p.paymentId!=='string'||!uuid.test(p.paymentId)||!Number.isSafeInteger(p.amountMinor)||p.amountMinor<=0))return false;
  const byId=new Map(expected.map(p=>[p.paymentId,p.amountMinor]));
  if(byId.size!==expected.length)return false;
  const seen=new Set<string>();let sum=0n;
  for(const p of value){
    if(!p||typeof p.paymentId!=='string'||seen.has(p.paymentId)||!Number.isSafeInteger(p.amountMinor)||p.amountMinor<=0||byId.get(p.paymentId)!==p.amountMinor)return false;
    seen.add(p.paymentId);sum+=BigInt(p.amountMinor);
  }
  return Number.isSafeInteger(total)&&total>0&&sum===BigInt(total);
}
