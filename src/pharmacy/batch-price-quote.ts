import {createHash} from 'node:crypto';
import {PharmacyAllocationError} from './fefo-allocation.js';
type Lot=Readonly<{batchId:string;expiresOn:string;freeBase:string;printedMrpMinor:string|null;printedMrpBaseUnits:string|null}>;
type Input=Readonly<{lots:readonly Lot[];today:string;quantity:string;factor:string;configuredPriceMinor:string}>;
const fail=(code:string):never=>{throw new PharmacyAllocationError(code)};
function integer(v:string,max:bigint,allowZero=false):bigint{
 if(typeof v!=='string'||!(/^(0|[1-9][0-9]{0,15})$/).test(v))fail('PHARMACY_PRICE_QUOTE_INTEGER');
 const n=BigInt(v);if(n>max||(!allowZero&&n===0n))fail('PHARMACY_PRICE_QUOTE_RANGE');return n;
}
function day(v:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(v))fail('PHARMACY_PRICE_QUOTE_DATE');
 const d=new Date(v+'T00:00:00.000Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==v)fail('PHARMACY_PRICE_QUOTE_DATE');
}
const max=1000000000n,moneyMax=10000000000n;
/** Advisory-only whole-unit FEFO price split. Caller provides current eligible,
 * location-proven, reservation-adjusted stock. No allocation or sale authority.
 * Never raises a configured price, blends lots inside a selling unit, or
 * invents MRP for legacy lots. Floor to whole poisha rather than exceed MRP.
 */
export function planBatchPriceQuote(input:Input){
 day(input.today);
 const factor=integer(input.factor,max),quantity=integer(input.quantity,max),price=integer(input.configuredPriceMinor,moneyMax,true);
 if(quantity*factor>max||!Array.isArray(input.lots)||input.lots.length>5000)fail('PHARMACY_PRICE_QUOTE_LIMIT');
 const seen=new Set<string>();
 const lots=input.lots.map(l=>{
  if(!l.batchId||seen.has(l.batchId))fail('PHARMACY_PRICE_QUOTE_DUPLICATE_LOT');
  seen.add(l.batchId);day(l.expiresOn);
  const free=integer(l.freeBase,max,true);
  if((l.printedMrpMinor===null)!==(l.printedMrpBaseUnits===null))fail('PHARMACY_PRICE_QUOTE_INVALID_MRP');
  const ceiling=l.printedMrpMinor===null?null:integer(l.printedMrpMinor,moneyMax)*factor/integer(l.printedMrpBaseUnits!,max);
  return {...l,free,ceiling};
 }).filter(l=>l.expiresOn>input.today&&l.free>=factor).sort((a,b)=>a.expiresOn.localeCompare(b.expiresOn)||a.batchId.localeCompare(b.batchId));
 let left=quantity,total=0n,unknown=0n;
 const allocations:{batchId:string;expiresOn:string;quantity:string;baseUnits:string;ceilingMinor:string|null;suggestedUnitPriceMinor:string;printedMrpMinor:string|null;printedMrpBaseUnits:string|null}[]=[];
 for(const l of lots){
  if(!left)break;
  const units=l.free/factor<left?l.free/factor:left;
  const suggested=l.ceiling!==null&&l.ceiling<price?l.ceiling:price;
  if(l.ceiling===null)unknown+=units;
  allocations.push({batchId:l.batchId,expiresOn:l.expiresOn,quantity:String(units),baseUnits:String(units*factor),ceilingMinor:l.ceiling===null?null:String(l.ceiling),suggestedUnitPriceMinor:String(suggested),printedMrpMinor:l.printedMrpMinor,printedMrpBaseUnits:l.printedMrpBaseUnits});
  total+=units*suggested;left-=units;
 }
 if(left)fail('PHARMACY_PRICE_QUOTE_STOCK_SHORTFALL');
 const lines:{quantity:string;unitPriceMinor:string;batchIds:string[]}[]=[];
 for(const a of allocations){
  const last=lines.at(-1);
  if(last&&last.unitPriceMinor===a.suggestedUnitPriceMinor){last.quantity=String(BigInt(last.quantity)+BigInt(a.quantity));last.batchIds.push(a.batchId);}
  else lines.push({quantity:a.quantity,unitPriceMinor:a.suggestedUnitPriceMinor,batchIds:[a.batchId]});
 }
 const digest=createHash('sha256').update(JSON.stringify({today:input.today,factor:input.factor,quantity:input.quantity,configuredPriceMinor:input.configuredPriceMinor,allocations})).digest('hex');
 return {allocations,lines,totalMinor:String(total),unknownMrpQuantity:String(unknown),requiresPriceChange:allocations.some(a=>a.suggestedUnitPriceMinor!==input.configuredPriceMinor),mixedPrice:lines.length>1,requiresManualReview:unknown>0n||allocations.some(a=>a.suggestedUnitPriceMinor==='0'),quoteDigest:digest,advisoryOnly:true as const,saleAllowed:false as const};
}
