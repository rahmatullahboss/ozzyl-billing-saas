/** REST-08: immutable KOT-time recipe evidence assembled in the SAME
 * original Kitchen Queue transaction. No money, stock, COGS or GL writes.
 */
import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {RestaurantTicketError} from './restaurant-ticket-repository.js';
import {restaurantRecipeEnabled} from './restaurant-recipe-repository.js';
import {isUnitCode,type UnitCode} from '../shared/quantity-units.js';

type Tx=Pick<PoolClient,'query'>;
const fail=(code:string,message:string):never=>{throw new RestaurantTicketError(409,code,message)};
export const kotIngredientEvidenceEnabled=()=>restaurantRecipeEnabled()&&
 process.env.OZZYL_RESTAURANT_KOT_RECIPE_EVIDENCE_ENABLED==='true';
type Item={id:string;product_id:string|null;name_snapshot:string;qty:number};
type RecipeComponent={ingredientProductId:string;ingredientName:string;unitCode:UnitCode;perPortionBaseUnits:string;requiredBaseUnits:string};
export type KotIngredientEvidence={
 kind:'RESTAURANT_KOT_INGREDIENT_PLAN';version:1;
 recipes:Array<{ticketItemId:string;menuProductId:string;menuName:string;portions:number;
  recipeVersion:number;recipeSha256:string;components:RecipeComponent[]}>;
 missingItems:Array<{ticketItemId:string;menuName:string;reason:'NO_CATALOG_LINK'|'RECIPE_UNPUBLISHED'|'INGREDIENT_INACTIVE_OR_UNIT_CHANGED'}>;
 ingredientTotals:Array<{productId:string;ingredientName:string;unitCode:UnitCode;requiredBaseUnits:string}>;
 complete:boolean;stockPosted:false;cogsPosted:false;locationVerified:false;
};
export type KotIngredientEvidenceEnvelope={plan:KotIngredientEvidence;sha256:string};
function stableJson(value:unknown):string{
 if(value===null||typeof value!=='object')return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(stableJson).join(',')+']';
 const object=value as Record<string,unknown>;
 return '{'+Object.keys(object).sort().map(k=>JSON.stringify(k)+':'+stableJson(object[k])).join(',')+'}';
}
export function evidenceDigest(plan:KotIngredientEvidence):string{
 return createHash('sha256').update(stableJson(plan)).digest('hex');
}
export function verifyKotEvidence(data:unknown):KotIngredientEvidenceEnvelope{
 if(!data||typeof data!=='object')fail('KOT_INGREDIENT_EVIDENCE_INVALID','KOT Recipe evidence পাওয়া যায়নি');
 const envelope=data as KotIngredientEvidenceEnvelope;
 if(envelope.plan?.kind!=='RESTAURANT_KOT_INGREDIENT_PLAN'||
  envelope.plan?.version!==1||envelope.plan.stockPosted!==false||
  envelope.plan.cogsPosted!==false||envelope.plan.locationVerified!==false||
  !Array.isArray(envelope.plan.recipes)||!Array.isArray(envelope.plan.missingItems)||
  !Array.isArray(envelope.plan.ingredientTotals)||
  typeof envelope.sha256!=='string'||!new RegExp('^[a-f0-9]{64}$').test(envelope.sha256)||
  evidenceDigest(envelope.plan)!==envelope.sha256)
  fail('KOT_INGREDIENT_EVIDENCE_DRIFT','সংরক্ষিত KOT Recipe evidence পরিবর্তিত হয়েছে');
 return envelope;
}
function recipeSha(menuProductId:string,version:number,
 components:Array<{ingredientProductId:string;unitCode:UnitCode;baseUnitsPerPortion:string}>){
 return createHash('sha256').update(JSON.stringify({menuProductId,version,
  components:components.map(c=>({ingredientProductId:c.ingredientProductId,unitCode:c.unitCode,
   baseUnitsPerPortion:c.baseUnitsPerPortion}))})).digest('hex');
}
export async function createKotIngredientEvidenceTx(
 tx:Tx,shopId:string,items:readonly Item[]
):Promise<KotIngredientEvidenceEnvelope|null>{
 if(!kotIngredientEvidenceEnabled())return null;
 if(items.length===0||items.length>100)fail('KOT_ITEMS_BOUND','KOT item সংখ্যা অনুমোদিত সীমায় নেই');
 await tx.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('restaurant-recipe-shop:'||$1::text,0))",[shopId]);
 const recipes:KotIngredientEvidence['recipes']=[],missingItems:KotIngredientEvidence['missingItems']=[];
 const totals=new Map<string,{productId:string;ingredientName:string;unitCode:UnitCode;requiredBaseUnits:bigint}>();
 const lookup=new Map<string,{version:number;recipeSha256:string;
  components:Array<{ingredientProductId:string;ingredientName:string;unitCode:UnitCode;perPortionBaseUnits:string;healthy:boolean}>}|null>();
 for(const productId of [...new Set(items.flatMap(i=>i.product_id?[i.product_id]:[]))].sort()){
  // Use the exact per-menu advisory lock held by Owner publication; a
  // FOR SHARE row-lock requires elevated UPDATE permissions that the normal
  // runtime does not have. This locks the *publication decision* without
  // granting the KOT cashier recipe write privilege. Missing stays explicit.
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('restaurant-recipe:'||$1::text||':'||$2::text,0))",[shopId,productId]);
  const r=await tx.query<{recipe_version:number;component_count:number;snapshot_sha256:string}>(`
   SELECT c.recipe_version,v.component_count,v.snapshot_sha256
   FROM restaurant_recipe_current c
   JOIN restaurant_recipe_versions v
    ON v.shop_id=c.shop_id AND v.menu_product_id=c.menu_product_id AND v.version=c.recipe_version
   WHERE c.shop_id=$1 AND c.menu_product_id=$2`,[shopId,productId]);
  const current=r.rows[0];
  if(!current){lookup.set(productId,null);continue;}
  const details=await tx.query<{ingredient_product_id:string;ingredient_name:string;
    unit_code:string;current_unit:string;base_units_per_portion:string;
    active:boolean;track_stock:boolean}>(`
   SELECT d.ingredient_product_id,p.name AS ingredient_name,d.unit_code,
     p.unit_code AS current_unit,d.base_units_per_portion::text,
     p.active,p.track_stock
   FROM restaurant_recipe_components d
   JOIN catalog_products p ON p.shop_id=d.shop_id AND p.id=d.ingredient_product_id
   WHERE d.shop_id=$1 AND d.menu_product_id=$2 AND d.recipe_version=$3
   ORDER BY d.position`,[shopId,productId,current.recipe_version]);
  const components=details.rows.map(c=>{
   if(!isUnitCode(c.unit_code)||BigInt(c.base_units_per_portion)<=0n)
    fail('KOT_RECIPE_COMPONENT_INVALID','Recipe-এর ingredient পরিমাণ বা unit অসংগত');
   return {ingredientProductId:c.ingredient_product_id,ingredientName:c.ingredient_name,
    unitCode:c.unit_code as UnitCode,perPortionBaseUnits:c.base_units_per_portion,
    healthy:c.active&&c.track_stock&&c.unit_code===c.current_unit};
  });
  const source=components.map(c=>({ingredientProductId:c.ingredientProductId,
   unitCode:c.unitCode,baseUnitsPerPortion:c.perPortionBaseUnits}));
  const version=Number(current.recipe_version);
  if(components.length!==Number(current.component_count)||
   recipeSha(productId,version,source)!==current.snapshot_sha256)
   fail('KOT_RECIPE_EVIDENCE_DRIFT','প্রকাশিত Recipe-এর তথ্য মেলেনি');
  lookup.set(productId,{version,recipeSha256:current.snapshot_sha256,components});
 }
 for(const item of items){
  if(!Number.isSafeInteger(item.qty)||item.qty<1||item.qty>100000)
   fail('KOT_RECIPE_ITEM_QUANTITY','KOT-এর পরিমাণ সঠিক নয়');
  if(!item.product_id){missingItems.push({ticketItemId:item.id,menuName:item.name_snapshot,reason:'NO_CATALOG_LINK'});continue;}
  const data=lookup.get(item.product_id);
  if(!data){missingItems.push({ticketItemId:item.id,menuName:item.name_snapshot,reason:'RECIPE_UNPUBLISHED'});continue;}
  if(data.components.some(c=>!c.healthy)){
   missingItems.push({ticketItemId:item.id,menuName:item.name_snapshot,reason:'INGREDIENT_INACTIVE_OR_UNIT_CHANGED'});
   continue;
  }
  const components:RecipeComponent[]=[];
  for(const c of data.components){
   const required=BigInt(c.perPortionBaseUnits)*BigInt(item.qty);
   const existing=totals.get(c.ingredientProductId);
   const total=(existing?.requiredBaseUnits??0n)+required;
   if(total>1000000000n)fail('KOT_RECIPE_QUANTITY_OVERFLOW','Ingredient প্রয়োজন নির্ধারিত সীমা ছাড়িয়েছে');
   totals.set(c.ingredientProductId,{productId:c.ingredientProductId,
    ingredientName:c.ingredientName,unitCode:c.unitCode,requiredBaseUnits:total});
   components.push({ingredientProductId:c.ingredientProductId,ingredientName:c.ingredientName,
    unitCode:c.unitCode,perPortionBaseUnits:c.perPortionBaseUnits,requiredBaseUnits:String(required)});
  }
  recipes.push({ticketItemId:item.id,menuProductId:item.product_id,menuName:item.name_snapshot,
   portions:item.qty,recipeVersion:data.version,recipeSha256:data.recipeSha256,components});
 }
 const plan:KotIngredientEvidence={
  kind:'RESTAURANT_KOT_INGREDIENT_PLAN',version:1,recipes,missingItems,
  ingredientTotals:[...totals.values()].sort((a,b)=>a.productId.localeCompare(b.productId)).map(x=>({
   productId:x.productId,ingredientName:x.ingredientName,unitCode:x.unitCode,
   requiredBaseUnits:String(x.requiredBaseUnits)
  })),
  complete:missingItems.length===0,stockPosted:false,cogsPosted:false,locationVerified:false
 };
 // One bounded snapshot, never an unbounded encrypted data dump.
 if(Buffer.byteLength(stableJson(plan),'utf8')>512_000)
  fail('KOT_INGREDIENT_EVIDENCE_TOO_LARGE','Recipe evidence অনেক বড়');
 return {plan,sha256:evidenceDigest(plan)};
}
