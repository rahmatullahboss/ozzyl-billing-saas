/** REST-07: owner-published versioned restaurant ingredient recipe and
 * bounded PREVIEW. No SQL stock movement, COGS, invoice or cash writer here.
 */
import {createHash} from 'node:crypto';
import {scopedTx} from './db.js';
import {RestaurantTicketError} from './restaurant-ticket-repository.js';
import {authorizeOwnerWrite,type RestaurantActor} from './restaurant-floor-repository.js';
import {quantityToBaseUnits,isUnitCode,type UnitCode} from '../shared/quantity-units.js';

const fail=(status:number,code:string,message:string):never=>{throw new RestaurantTicketError(status,code,message)};
export type RecipeInput={menuProductId:string;expectedRevision:number;components:Array<{ingredientProductId:string;quantity:string}>};
export type RecipeComponent={position:number;ingredientProductId:string;ingredientName:string;unitCode:UnitCode;baseUnitsPerPortion:string};
export const restaurantRecipeEnabled=()=>process.env.OZZYL_RESTAURANT_RECIPE_ENABLED==='true'&&
 process.env.OZZYL_RESTAURANT_ENABLED==='true';
const digest=(menuProductId:string,version:number,components:Array<{ingredientProductId:string;unitCode:string;baseUnitsPerPortion:string}>)=>
 createHash('sha256').update(JSON.stringify({menuProductId,version,components:components.map(c=>({ingredientProductId:c.ingredientProductId,unitCode:c.unitCode,baseUnitsPerPortion:c.baseUnitsPerPortion}))})).digest('hex');

export async function publishRestaurantRecipe(actor:RestaurantActor,input:RecipeInput){
 if(!restaurantRecipeEnabled())fail(503,'RESTAURANT_RECIPE_DISABLED','Restaurant Recipe Mapping বন্ধ আছে');
 if(input.components.length<1||input.components.length>30)fail(422,'RECIPE_INGREDIENT_COUNT','১–৩০টি উপকরণ নির্বাচন করুন');
 const ingredientIds=input.components.map(x=>x.ingredientProductId);
 if(new Set(ingredientIds).size!==ingredientIds.length||ingredientIds.includes(input.menuProductId))
  fail(422,'RECIPE_DUPLICATE_OR_SELF','একই উপকরণ দুইবার বা খাবার নিজেই উপকরণ হতে পারে না');
 return scopedTx(actor.shopId,async tx=>{
  await authorizeOwnerWrite(tx,actor);
  // Exclusive shop recipe-publication fence pairs with shared fence on all
  // canonical checkout / KOT evidence reads. Existing concurrent cashiers
  // may still post in parallel; publish waits until those reads finish.
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('restaurant-recipe-shop:'||$1::text,0))",[actor.shopId]);
  // SERIALIZE initial publication too (when current row does not exist).
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('restaurant-recipe:'||$1::text||':'||$2::text,0))",
   [actor.shopId,input.menuProductId]);
  const menu=await tx.query<{id:string;name:string;active:boolean;track_stock:boolean}>(
   'SELECT id,name,active,track_stock FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR SHARE',
   [actor.shopId,input.menuProductId]);
  if(!menu.rows[0]?.active)fail(422,'RECIPE_MENU_NOT_FOUND','সক্রিয় মেনু পণ্য পাওয়া যায়নি');
  if(menu.rows[0].track_stock)fail(422,'RECIPE_MENU_TRACKED','Menu product নিজেই Stock-tracked হলে ingredient দ্বিগুণ কমতে পারে');
  const curr=await tx.query<{revision:number;recipe_version:number}>(
   'SELECT revision,recipe_version FROM restaurant_recipe_current WHERE shop_id=$1 AND menu_product_id=$2 FOR UPDATE',
   [actor.shopId,input.menuProductId]);
  const previous=curr.rows[0],revision=Number(previous?.revision??0);
  if(input.expectedRevision!==revision)fail(409,'RECIPE_STALE_REVISION','Recipe ইতিমধ্যে পরিবর্তিত হয়েছে; Refresh করুন');
  const version=Number(previous?.recipe_version??0)+1;
  if(version>2147483647)fail(409,'RECIPE_VERSION_EXHAUSTED','Recipe version সীমা পূর্ণ');
  // Ingredient locks/queries in canonical sorted product order. Quantity is
  // converted by the existing unit parser; never float arithmetic.
  const byId=new Map<string,{id:string;name:string;active:boolean;track_stock:boolean;unit_code:string}>();
  for(const id of [...ingredientIds].sort()){
   const r=await tx.query<{id:string;name:string;active:boolean;track_stock:boolean;unit_code:string}>(
    'SELECT id,name,active,track_stock,unit_code FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR SHARE',
    [actor.shopId,id]);
   const ingredient=r.rows[0];
   if(!ingredient?.active||!ingredient.track_stock||!isUnitCode(ingredient.unit_code))
    fail(422,'RECIPE_INGREDIENT_UNTRACKED','সক্রিয় Stock-tracked ingredient প্রয়োজন');
   byId.set(id,ingredient);
  }
  const components:RecipeComponent[]=input.components.map((item,position)=>{
   const product=byId.get(item.ingredientProductId)!;
   let amount:number;
   try{amount=quantityToBaseUnits(item.quantity,product.unit_code as UnitCode);}
   catch{fail(422,'RECIPE_EXACT_UNIT_REQUIRED','উপকরণের পরিমাণ নির্ভুল unit-এ দিতে হবে');}
   if(!Number.isSafeInteger(amount!)||amount!<1||amount!>1000000000)
    fail(422,'RECIPE_INGREDIENT_LIMIT','উপকরণের পরিমাণ সীমার বাইরে');
   return {position,ingredientProductId:product.id,ingredientName:product.name,
    unitCode:product.unit_code as UnitCode,baseUnitsPerPortion:String(amount!)};
  });
  const sha=digest(input.menuProductId,version,components);
  await tx.query(
   'INSERT INTO restaurant_recipe_versions(shop_id,menu_product_id,version,component_count,snapshot_sha256,published_by) VALUES($1,$2,$3,$4,$5,$6)',
   [actor.shopId,input.menuProductId,version,components.length,sha,actor.id]);
  for(const c of components)await tx.query(
   'INSERT INTO restaurant_recipe_components(shop_id,menu_product_id,recipe_version,position,ingredient_product_id,unit_code,base_units_per_portion) VALUES($1,$2,$3,$4,$5,$6,$7)',
   [actor.shopId,input.menuProductId,version,c.position,c.ingredientProductId,c.unitCode,c.baseUnitsPerPortion]);
  if(previous){
   const update=await tx.query(
    'UPDATE restaurant_recipe_current SET recipe_version=$3,revision=revision+1,published_by=$4,updated_at=transaction_timestamp() WHERE shop_id=$1 AND menu_product_id=$2 AND revision=$5 RETURNING revision',
    [actor.shopId,input.menuProductId,version,actor.id,revision]);
   if(update.rowCount!==1)fail(409,'RECIPE_STALE_REVISION','Recipe version সংঘর্ষ');
  }else{
   await tx.query('INSERT INTO restaurant_recipe_current(shop_id,menu_product_id,recipe_version,revision,published_by) VALUES($1,$2,$3,1,$4)',
    [actor.shopId,input.menuProductId,version,actor.id]);
  }
  await tx.query("INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'RESTAURANT_RECIPE_PUBLISHED',$3,$4::jsonb)",
   [actor.shopId,actor.id,input.menuProductId,JSON.stringify({version,revision:revision+1,snapshotSha256:sha,components:components.length})]);
  return {menuProductId:input.menuProductId,menuName:menu.rows[0].name,version,revision:revision+1,
    snapshotSha256:sha,components,postingEnabled:false};
 });
}
export async function listRestaurantRecipes(shopId:string){
 if(!restaurantRecipeEnabled())fail(503,'RESTAURANT_RECIPE_DISABLED','Restaurant Recipe Mapping বন্ধ আছে');
 return scopedTx(shopId,async tx=>{
  const rows=await tx.query(
   `SELECT r.menu_product_id,r.recipe_version,r.revision,m.name AS menu_name,
      v.snapshot_sha256,v.component_count
    FROM restaurant_recipe_current r
    JOIN restaurant_recipe_versions v ON v.shop_id=r.shop_id AND v.menu_product_id=r.menu_product_id AND v.version=r.recipe_version
    JOIN catalog_products m ON m.shop_id=r.shop_id AND m.id=r.menu_product_id
    WHERE r.shop_id=$1 ORDER BY lower(m.name),r.menu_product_id LIMIT 200`,
   [shopId]);
  return {recipes:rows.rows.map(x=>({menuProductId:x.menu_product_id,menuName:x.menu_name,
    version:Number(x.recipe_version),revision:Number(x.revision),snapshotSha256:x.snapshot_sha256,
    componentCount:Number(x.component_count)})),stockPostingEnabled:false};
 },{readOnly:true});
}
export async function getRestaurantRecipe(shopId:string,menuProductId:string){
 if(!restaurantRecipeEnabled())fail(503,'RESTAURANT_RECIPE_DISABLED','Restaurant Recipe Mapping বন্ধ আছে');
 return scopedTx(shopId,async tx=>{
  const v=await tx.query<{recipe_version:number;revision:number;snapshot_sha256:string;component_count:number;menu_name:string}>(
   `SELECT c.recipe_version,c.revision,v.snapshot_sha256,v.component_count,m.name AS menu_name
    FROM restaurant_recipe_current c
    JOIN restaurant_recipe_versions v ON v.shop_id=c.shop_id AND v.menu_product_id=c.menu_product_id AND v.version=c.recipe_version
    JOIN catalog_products m ON m.shop_id=c.shop_id AND m.id=c.menu_product_id
    WHERE c.shop_id=$1 AND c.menu_product_id=$2`,[shopId,menuProductId]);
  if(!v.rowCount)fail(404,'RECIPE_NOT_FOUND','এই খাবারের Recipe পাওয়া যায়নি');
  const parts=await tx.query(
   `SELECT c.position,c.ingredient_product_id,c.unit_code,c.base_units_per_portion::text,p.name AS ingredient_name
    FROM restaurant_recipe_components c
    JOIN catalog_products p ON p.shop_id=c.shop_id AND p.id=c.ingredient_product_id
    WHERE c.shop_id=$1 AND c.menu_product_id=$2 AND c.recipe_version=$3
    ORDER BY c.position`,[shopId,menuProductId,v.rows[0].recipe_version]);
  const components=parts.rows.map(x=>({position:Number(x.position),ingredientProductId:x.ingredient_product_id,
   ingredientName:x.ingredient_name,unitCode:x.unit_code,baseUnitsPerPortion:String(x.base_units_per_portion)}));
  const header=v.rows[0],expected=digest(menuProductId,Number(header.recipe_version),components);
  if(components.length!==Number(header.component_count)||expected!==header.snapshot_sha256)
   fail(409,'RECIPE_EVIDENCE_DRIFT','Recipe evidence অসংগত; Stock preview বন্ধ');
  return {menuProductId,menuName:header.menu_name,version:Number(header.recipe_version),
   revision:Number(header.revision),snapshotSha256:header.snapshot_sha256,components,postingEnabled:false};
 },{readOnly:true});
}
export async function previewRestaurantIngredientStock(shopId:string,ticketId:string){
 if(!restaurantRecipeEnabled())fail(503,'RESTAURANT_RECIPE_DISABLED','Restaurant Recipe Mapping বন্ধ আছে');
 return scopedTx(shopId,async tx=>{
  const ticket=await tx.query('SELECT id,status,version FROM restaurant_tickets WHERE shop_id=$1 AND id=$2',
   [shopId,ticketId]);
  if(!ticket.rowCount)fail(404,'RECIPE_TICKET_NOT_FOUND','টিকিট পাওয়া যায়নি');
  if(['BILLED','VOIDED','CANCELLED'].includes(String(ticket.rows[0].status)))
   fail(409,'RECIPE_HISTORICAL_CONSUMPTION_NOT_VERIFIED','বন্ধ টিকিটের ঐতিহাসিক ingredient stock অনুমান করা যাবে না');
  const lines=await tx.query(
   "SELECT id,product_id,name_snapshot,qty FROM restaurant_ticket_items WHERE shop_id=$1 AND ticket_id=$2 AND status<>'VOIDED' ORDER BY created_at,id LIMIT 101",
   [shopId,ticketId]);
  if(lines.rows.length>100)fail(409,'RECIPE_TICKET_TOO_MANY_LINES','টিকিটে অতিরিক্ত আইটেম আছে');
  const missing:string[]=[],out=new Map<string,{productId:string;name:string;unitCode:UnitCode;required:bigint;onHand:bigint;reserved:bigint;active:boolean;trackStock:boolean}>();
  const menuRecipeVersion:Record<string,number>={};
  for(const l of lines.rows){
   if(!l.product_id){missing.push(String(l.name_snapshot));continue;}
   const current=await tx.query(
    `SELECT v.version,v.component_count,v.snapshot_sha256 FROM restaurant_recipe_current c
     JOIN restaurant_recipe_versions v ON v.shop_id=c.shop_id AND v.menu_product_id=c.menu_product_id AND v.version=c.recipe_version
     WHERE c.shop_id=$1 AND c.menu_product_id=$2`,[shopId,l.product_id]);
   if(!current.rows[0]){missing.push(String(l.name_snapshot));continue;}
   const ver=Number(current.rows[0].version);
   const components=await tx.query(
    `SELECT c.ingredient_product_id,c.unit_code,c.base_units_per_portion::text,p.name,
      p.active,p.track_stock,p.unit_code AS current_unit,p.stock_on_hand::text,p.reserved_pieces::text
      FROM restaurant_recipe_components c JOIN catalog_products p ON p.shop_id=c.shop_id AND p.id=c.ingredient_product_id
      WHERE c.shop_id=$1 AND c.menu_product_id=$2 AND c.recipe_version=$3 ORDER BY c.position`,
     [shopId,l.product_id,ver]);
   const evidence=components.rows.map(c=>({ingredientProductId:c.ingredient_product_id,
    unitCode:c.unit_code,baseUnitsPerPortion:c.base_units_per_portion}));
   if(evidence.length!==Number(current.rows[0].component_count)||
     digest(l.product_id,ver,evidence)!==current.rows[0].snapshot_sha256)
    fail(409,'RECIPE_EVIDENCE_DRIFT','Recipe evidence অসংগত');
   menuRecipeVersion[String(l.product_id)]=ver;
   const qty=BigInt(l.qty);
   for(const c of components.rows){
    if(!isUnitCode(c.unit_code)||c.unit_code!==c.current_unit)
     fail(409,'RECIPE_INGREDIENT_UNIT_CHANGED','Ingredient unit পরিবর্তিত হয়েছে');
    const required=BigInt(c.base_units_per_portion)*qty;
    const old=out.get(c.ingredient_product_id);
    const total=required+(old?.required??0n);
    if(total>1000000000n)fail(422,'RECIPE_STOCK_LIMIT','Required quantity সীমা অতিক্রম');
    out.set(c.ingredient_product_id,{productId:c.ingredient_product_id,name:c.name,
     unitCode:c.unit_code,required:total,onHand:BigInt(c.stock_on_hand),reserved:BigInt(c.reserved_pieces),
     active:c.active,trackStock:c.track_stock});
   }
  }
  return {ticketId,ticketVersion:Number(ticket.rows[0].version),ticketStatus:ticket.rows[0].status,
   missingMenuRecipes:missing,menuRecipeVersion,
   ingredients:[...out.values()].sort((a,b)=>a.productId.localeCompare(b.productId)).map(x=>({
    productId:x.productId,name:x.name,unitCode:x.unitCode,requiredBaseUnits:x.required.toString(),
    physicalBaseUnits:x.onHand.toString(),reservedBaseUnits:x.reserved.toString(),
    availableBaseUnits:(x.onHand-x.reserved).toString(),
    sufficient:x.active&&x.trackStock&&x.onHand>=x.reserved&&x.onHand-x.reserved>=x.required
   })),
   advisoryOnly:true,stockPostingEnabled:false,locationAllocationVerified:false};
 },{readOnly:true});
}
