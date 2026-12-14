/** REST-09B planning boundary. No stock, financial or reservation mutation.
 * A future restricted writer must load prior prepared portions under the same
 * ticket/stock transaction locks; neither request data nor a preview is proof.
 */
import {createHash} from 'node:crypto';
import {isUnitCode,type UnitCode} from '../shared/quantity-units.js';
import {verifyKotEvidence} from './restaurant-kot-ingredient-evidence.js';
import {RestaurantTicketError} from './restaurant-ticket-repository.js';

type Portion={ticketItemId:string;portions:number};
type Ingredient={productId:string;unitCode:UnitCode;requiredBaseUnits:string};
const max=1000000000n;
const invalid=(message:string):never=>{throw new RestaurantTicketError(409,'KOT_CONSUMPTION_INVALID',message);};
function quantity(v:unknown):bigint{
 if(typeof v!=='string'||!/^[1-9][0-9]{0,9}$/.test(v))return invalid('Invalid ingredient quantity');
 const n=BigInt(v);
 if(n>max)return invalid('Ingredient quantity exceeds limit');
 return n;
}
function portions(v:unknown):number{
 if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>100000)return invalid('Invalid prepared portion count');
 return v;
}
function identity(v:unknown):string{
 if(typeof v!=='string'||!v||v.length>128)return invalid('Invalid source identity');
 return v;
}
type Accumulator=Map<string,{unitCode:UnitCode;quantity:bigint}>;
function add(out:Accumulator,id:string,unitCode:UnitCode,n:bigint){
 const old=out.get(id);
 if(old&&old.unitCode!==unitCode)return invalid('Conflicting ingredient units');
 const total=(old?.quantity??0n)+n;
 if(total>max)return invalid('Aggregate ingredient quantity exceeds limit');
 out.set(id,{unitCode,quantity:total});
}
function sorted(out:Accumulator):Ingredient[]{
 return [...out.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0)
  .map(([productId,v])=>({productId,unitCode:v.unitCode,requiredBaseUnits:String(v.quantity)}));
}
function portionMap(rows:readonly Portion[]):Map<string,number>{
 if(!Array.isArray(rows)||rows.length>100)return invalid('Invalid portion list');
 const result=new Map<string,number>();
 for(const r of rows){
  const id=identity(r?.ticketItemId);
  if(result.has(id))return invalid('Duplicate ticket item');
  result.set(id,portions(r.portions));
 }
 return result;
}
export function planKotPreparedPortions(
 evidence:unknown,
 previouslyPrepared:readonly Portion[],
 requested:readonly Portion[],
){
 const {plan,sha256}=verifyKotEvidence(evidence);
 if(plan.complete!==true||plan.missingItems.length!==0||plan.recipes.length<1||
   plan.recipes.length>100||plan.ingredientTotals.length>100)
  return invalid('Complete bounded KOT evidence required');
 const previous=portionMap(previouslyPrepared),next=portionMap(requested);
 if(next.size===0)return invalid('No prepared portions requested');
 const full:Accumulator=new Map(),delta:Accumulator=new Map();
 const seen=new Set<string>();
 for(const recipe of plan.recipes){
  const id=identity(recipe?.ticketItemId);
  if(seen.has(id))return invalid('Duplicate recipe ticket item');
  seen.add(id);
  identity(recipe.menuProductId);
  const total=portions(recipe.portions);
  const version=recipe.recipeVersion;
  if(!Number.isSafeInteger(version)||version<1||!Array.isArray(recipe.components)||
   recipe.components.length<1||recipe.components.length>100)
   return invalid('Invalid recipe version or components');
  const before=previous.get(id)??0,now=next.get(id)??0;
  if(before+now>total)return invalid('Prepared portions exceed original KOT');
  const seenComponents=new Set<string>();
  const digestComponents=[];
  for(const c of recipe.components){
   const productId=identity(c?.ingredientProductId);
   if(seenComponents.has(productId)||!isUnitCode(c.unitCode))
    return invalid('Duplicate ingredient or invalid unit');
   seenComponents.add(productId);
   const per=quantity(c.perPortionBaseUnits);
   const required=quantity(c.requiredBaseUnits);
   if(required!==per*BigInt(total))return invalid('Recipe portion quantity mismatch');
   digestComponents.push({ingredientProductId:productId,unitCode:c.unitCode,baseUnitsPerPortion:String(per)});
   add(full,productId,c.unitCode,required);
   if(now>0)add(delta,productId,c.unitCode,per*BigInt(now));
  }
  const digest=createHash('sha256').update(JSON.stringify({menuProductId:recipe.menuProductId,
   version,components:digestComponents})).digest('hex');
  if(digest!==recipe.recipeSha256)return invalid('Recipe source digest mismatch');
 }
 for(const id of [...previous.keys(),...next.keys()]){
  if(!seen.has(id))return invalid('Unknown KOT ticket item');
 }
 const stated:Accumulator=new Map();
 for(const row of plan.ingredientTotals){
  const id=identity(row?.productId);
  if(stated.has(id)||!isUnitCode(row.unitCode))return invalid('Invalid aggregate ingredient identity');
  add(stated,id,row.unitCode,quantity(row.requiredBaseUnits));
 }
 if(JSON.stringify(sorted(full))!==JSON.stringify(sorted(stated)))
  return invalid('KOT aggregate quantity mismatch');
 if(full.size>100||delta.size===0)return invalid('Ingredient planning bound exceeded');
 return {
  kind:'RESTAURANT_PREPARED_PORTION_PLAN' as const,kotIngredientEvidenceSha256:sha256,
  portions:[...next.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0)
   .map(([ticketItemId,n])=>({ticketItemId,previouslyPreparedPortions:previous.get(ticketItemId)??0,
    newlyPreparedPortions:n,cumulativePreparedPortions:(previous.get(ticketItemId)??0)+n})),
  ingredients:sorted(delta),canPost:false as const,stockPosted:false as const,cogsPosted:false as const,
 };
}
