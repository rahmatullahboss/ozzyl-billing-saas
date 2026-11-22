import type {CreateTrackedOrderInput} from '../../shared/order-delivery-contract.js';
import {HttpError} from '../http-error.js';
import {calculateLines,quantityMills} from '../money.js';
import {calculateBillDiscount} from '../bill-discount.js';

type Group={inputLineNo:number;productId:string;quantity:string;unitPriceMinor:number;parts:{lineNo:number;sourceLocationId:string;quantity:string}[]};
const fail=(code:string):never=>{throw new HttpError(422,code,'G16: '+code);};
function netShares(gross:number[],net:number):bigint[]{
  const total=gross.reduce((a,b)=>a+BigInt(b),0n);
  if(total<=0n)return fail('G16_SPLIT_VALUE_REQUIRED');
  let sum=0n;
  return gross.map((v,i)=>{const share=i===gross.length-1?BigInt(net)-sum:BigInt(v)*BigInt(net)/total;sum+=share;return share;});
}
/** Normalize a logical checkout row BEFORE any persisted invoice or stock mutation.
 * Only ordinary integer PCS; preserve original gross, discount, and net credit
 * per input row, including the original last-line integer remainder contract.
 */
export function expandG16SourceAllocations<T extends CreateTrackedOrderInput>(body:T):{body:T;groups:Group[]}{
  if(!body.lineAllocations?.length)return {body,groups:[]};
  if(!body.sourceLocationId||body.handoverMethod==='TAKE_NOW')return fail('G16_SPLIT_DELAYED_ORDER_REQUIRED');
  if(body.lines.some(l=>!l.productId||!l.requiresDelivery||l.sellingUnitId||l.sellingPriceMode||l.bundleRecipeId||l.bundleQuantity||l.bundleRecipeVersion||l.scaleBarcode||l.serialNumbers?.length||l.physicalPackIds?.length||quantityMills(l.quantity)%1000n!==0n))
    return fail('G16_SPLIT_ORDINARY_PCS_REQUIRED');
  const grouped=new Map(body.lineAllocations.map(g=>[g.lineNo,g.allocations]));
  if(grouped.size!==body.lineAllocations.length||[...grouped.keys()].some(n=>!body.lines[n-1]))return fail('G16_SPLIT_INPUT_LINE_INVALID');
  const explicit=new Map((body.lineSources??[]).map(s=>[s.lineNo,s.sourceLocationId]));
  if([...explicit.keys()].some(n=>grouped.has(n)||!body.lines[n-1]))return fail('G16_SPLIT_LOCATION_CONFLICT');
  const lines:CreateTrackedOrderInput['lines']=[],lineSources:NonNullable<CreateTrackedOrderInput['lineSources']>=[],groups:Group[]=[];
  const positions:number[][]=[];
  for(const [index,line] of body.lines.entries()){
    const inputLineNo=index+1,allocations=grouped.get(inputLineNo),indices:number[]=[];
    if(!allocations){
      indices.push(lines.length);lines.push(line);
      const source=explicit.get(inputLineNo);if(source)lineSources.push({lineNo:lines.length,sourceLocationId:source});
    }else{
      if(allocations.length<2||new Set(allocations.map(a=>a.sourceLocationId.toLowerCase())).size!==allocations.length||
        allocations.some(a=>!(/^[1-9][0-9]{0,6}$/).test(a.quantity))||
        allocations.reduce((n,a)=>n+BigInt(a.quantity)*1000n,0n)!==quantityMills(line.quantity))
        return fail('G16_SPLIT_QUANTITY_MISMATCH');
      const parts:Group['parts']=[];
      for(const a of allocations){
        indices.push(lines.length);lines.push({...line,quantity:a.quantity});
        const part={lineNo:lines.length,sourceLocationId:a.sourceLocationId,quantity:a.quantity};
        parts.push(part);lineSources.push({lineNo:part.lineNo,sourceLocationId:part.sourceLocationId});
      }
      groups.push({inputLineNo,productId:line.productId!,quantity:line.quantity,unitPriceMinor:line.unitPriceMinor,parts});
    }
    positions.push(indices);
  }
  if(lines.length>50)return fail('G16_SPLIT_LINE_LIMIT');
  const before=calculateLines(body.lines),after=calculateLines(lines);
  if(before.totalMinor!==after.totalMinor)return fail('G16_SPLIT_VALUE_MISMATCH');
  const net=calculateBillDiscount(before.totalMinor,body.discount).netSubtotalMinor;
  const originalNet=netShares(before.lines.map(l=>l.lineTotalMinor),net),newNet=netShares(after.lines.map(l=>l.lineTotalMinor),net);
  if(positions.some((indices,i)=>indices.reduce((n,j)=>n+newNet[j],0n)!==originalNet[i]))
    return fail('G16_SPLIT_DISCOUNT_ROUNDING_CONFLICT');
  return {body:{...body,lines,lineSources,lineAllocations:undefined},groups};
}
