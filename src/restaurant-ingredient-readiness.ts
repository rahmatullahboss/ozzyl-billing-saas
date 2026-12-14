/**
 * REST-09A: owner-only, read-only LOCATION + original COGS readiness of the
 * immutable KOT ingredient plan. This is not a consumption transaction.
 * Never calculate a "verified actual" COGS figure from mutable catalog cost.
 */
import {scopedTx} from './db.js';
import {RestaurantTicketError} from './restaurant-ticket-repository.js';
import {verifyKotEvidence,type KotIngredientEvidence} from './restaurant-kot-ingredient-evidence.js';
import {originalCogsProductHasSourceSql} from './retail/original-cogs-source-proof.js';
import {g16RuntimeEnabled} from './branch/g16-immediate-sale.js';
import {restaurantRecipeEnabled} from './restaurant-recipe-repository.js';
import {restaurantKitchenEnabled} from './restaurant-kitchen-feature.js';

export const restaurantIngredientReadinessEnabled=()=>restaurantRecipeEnabled()&&restaurantKitchenEnabled()&&
 process.env.OZZYL_RESTAURANT_INGREDIENT_READINESS_ENABLED==='true';

const reject=(status:number,code:string,message:string):never=>{
 throw new RestaurantTicketError(status,code,message);
};
const integer=(value:unknown,code:string):bigint=>{
 const v=String(value);
 if(!/^(?:0|[1-9][0-9]{0,18})$/.test(v))
  reject(409,code,'Ingredient পরিমাণ বা Stock evidence অসংগত');
 const n=BigInt(v);
 if(n>1000000000n)reject(409,code,'Ingredient Stock সর্বোচ্চ সীমার বাইরে');
 return n;
};
const money=(value:unknown):bigint|null=>{
 const v=String(value);
 if(!/^(?:0|[1-9][0-9]{0,15})$/.test(v))return null;
 const n=BigInt(v);
 return n<=9007199254740991n?n:null;
};
type IngredientRow={
 id:string;name:string;unit_code:string;active:boolean;track_stock:boolean;
 stock_on_hand:string;reserved_pieces:string;physical_base:string|null;
 reserved_base:string|null;location_count:string;
 global_location_physical:string;global_location_reserved:string;
 in_transit:string;claimed_reserved:string;
 valued_on_hand_base:string|null;unknown_base:string|null;
 known_asset_minor:string|null;valuation_version:string|null;has_source:boolean;
};
type Location={id:string;name:string;code:string;kind:string;active:boolean;branch_id:string|null;branch_active:boolean|null};
type KitchenRow={snapshot_json:unknown;ticket_version:string;ticket_status:string};
type Reason='KOT_RECIPE_INCOMPLETE'|'LOCATION_NOT_SALEABLE'|'G16_LOCATION_NOT_ACTIVE'|
 'INGREDIENT_MISSING_OR_CHANGED'|'INGREDIENT_LOCATION_UNAVAILABLE'|'GLOBAL_STOCK_UNRECONCILED'|
 'INSUFFICIENT_LOCATION_STOCK'|'COGS_SOURCE_UNVERIFIED'|'RECIPE_COMPONENT_UNIT_UNSUPPORTED'|
 'CANONICAL_RECIPE_WRITER_NOT_IMPLEMENTED';
const proofSql=originalCogsProductHasSourceSql('p');

export async function listRestaurantIngredientLocations(shopId:string){
 return scopedTx(shopId,async tx=>{
  const setting=await tx.query<{mode:string}>(
   'SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[shopId]);
  const r=await tx.query<Location>(`
   SELECT l.id,l.name,l.code,l.kind,l.active,l.branch_id,
     b.active AS branch_active
   FROM inventory_locations l
   LEFT JOIN branches b ON b.shop_id=l.shop_id AND b.id=l.branch_id
   WHERE l.shop_id=$1 AND l.kind='SALEABLE' AND l.active
     AND b.active=true
   ORDER BY l.name,l.id LIMIT 100`,[shopId]);
  return {locations:r.rows.map(x=>({id:x.id,name:x.name,code:x.code,branchId:x.branch_id})),
   g16Mode:setting.rows[0]?.mode??'LEGACY',g16RuntimeEnabled:g16RuntimeEnabled(),
   isPreviewOnly:true,stockPostingEnabled:false};
 },{isolation:'REPEATABLE READ',readOnly:true});
}

export async function previewKotIngredientLocationReadiness(shopId:string,ticketId:string,locationId:string){
 return scopedTx(shopId,async tx=>{
  const row=await tx.query<KitchenRow>(`
    SELECT k.snapshot_json,k.ticket_version::text,t.status AS ticket_status
    FROM restaurant_kitchen_dispatches k
    JOIN restaurant_tickets t ON t.shop_id=k.shop_id AND t.id=k.ticket_id
    WHERE k.shop_id=$1 AND k.ticket_id=$2`,[shopId,ticketId]);
  const saved=row.rows[0];
  if(!saved)reject(404,'KOT_NOT_QUEUED','এই Ticket-এর Kitchen Queue পাওয়া যায়নি');
  const snapshot=saved.snapshot_json as {ingredientEvidence?:unknown};
  if(!snapshot?.ingredientEvidence)
   reject(409,'KOT_RECIPE_EVIDENCE_MISSING','পুরোনো KOT-এ immutable Recipe evidence নেই; Stock হিসাব অনুমান করা যাবে না');
  const {plan,sha256}=verifyKotEvidence(snapshot.ingredientEvidence);
  // Versioned source is not reconstructed from the owner's latest Recipe;
  // it comes only from the immutable original Kitchen dispatch.
  const g16=await tx.query<{mode:string;epoch:string}>(
   'SELECT mode,epoch::text FROM g16_shop_authority WHERE shop_id=$1',[shopId]);
  const active=g16RuntimeEnabled()&&g16.rows[0]?.mode==='ACTIVE';
  const loc=await tx.query<Location>(`
   SELECT l.id,l.name,l.code,l.kind,l.active,l.branch_id,
     b.active AS branch_active
   FROM inventory_locations l LEFT JOIN branches b
     ON b.shop_id=l.shop_id AND b.id=l.branch_id
   WHERE l.shop_id=$1 AND l.id=$2`,[shopId,locationId]);
  const location=loc.rows[0]??null;
  const saleable=location?.kind==='SALEABLE'&&location.active===true&&
   location.branch_active===true&&location.branch_id!==null;
  if(plan.ingredientTotals.length>100)
   reject(409,'KOT_RECIPE_COST_PREVIEW_TOO_LARGE','এই KOT-এ অতিরিক্ত উপকরণ আছে; ছোট Ticket ব্যবহার করুন');
  const blockers=new Set<Reason>();
  if(!plan.complete||plan.ingredientTotals.length===0)blockers.add('KOT_RECIPE_INCOMPLETE');
  if(!saleable)blockers.add('LOCATION_NOT_SALEABLE');
  if(!active)blockers.add('G16_LOCATION_NOT_ACTIVE');
  const distinct=new Set<string>();
  const items=[];
  // Postgres query below uses the same original WAC source-validity
  // predicate as the verified COGS coverage dashboard; not a catalog guess.
  for(const item of plan.ingredientTotals){
   if(distinct.has(item.productId))reject(409,'KOT_INGREDIENT_DUPLICATE','KOT-এ ingredient দুইবার রয়েছে');
   distinct.add(item.productId);
   const need=integer(item.requiredBaseUnits,'KOT_INGREDIENT_UNSAFE');
   if(need<=0n)reject(409,'KOT_INGREDIENT_ZERO','শূন্য ingredient গ্রহণযোগ্য নয়');
   const r=await tx.query<IngredientRow>(`
    SELECT p.id,p.name,p.unit_code,p.active,p.track_stock,
      p.stock_on_hand::text,p.reserved_pieces::text,
      ls.physical_base::text,ls.reserved_base::text,
      (SELECT count(*)::text FROM location_stock x
        WHERE x.shop_id=p.shop_id AND x.product_id=p.id) AS location_count,
      (SELECT COALESCE(sum(x.physical_base),0)::text FROM location_stock x
        WHERE x.shop_id=p.shop_id AND x.product_id=p.id) AS global_location_physical,
      (SELECT COALESCE(sum(x.reserved_base),0)::text FROM location_stock x
        WHERE x.shop_id=p.shop_id AND x.product_id=p.id) AS global_location_reserved,
      (SELECT COALESCE(sum(x.dispatched_base-x.accepted_base-x.quarantined_base-
        x.lost_base-x.return_received_base),0)::text
        FROM branch_transfer_lines x WHERE x.shop_id=p.shop_id
         AND x.product_id=p.id) AS in_transit,
      (SELECT COALESCE(sum(x.reserved_base),0)::text FROM line_location_reservations x
       WHERE x.shop_id=p.shop_id AND x.product_id=p.id) AS claimed_reserved,
      v.on_hand_base::text AS valued_on_hand_base,
      v.unknown_base::text,v.known_asset_minor::text,
      v.version::text AS valuation_version,
      ${proofSql} AS has_source
    FROM catalog_products p
    LEFT JOIN location_stock ls ON ls.shop_id=p.shop_id
     AND ls.product_id=p.id AND ls.location_id=$3
    LEFT JOIN cogs_product_valuations v ON v.shop_id=p.shop_id AND v.product_id=p.id
    WHERE p.shop_id=$1 AND p.id=$2`,[shopId,item.productId,locationId]);
   const product=r.rows[0]??null;
   const reasons:Reason[]=[];
   if(!product||product.active!==true||product.track_stock!==true||
     product.unit_code!==item.unitCode){reasons.push('INGREDIENT_MISSING_OR_CHANGED');blockers.add('INGREDIENT_MISSING_OR_CHANGED');}
   const physical=integer(product?.physical_base??'0','LOCATION_BALANCE_INVALID'),
     reserved=integer(product?.reserved_base??'0','LOCATION_BALANCE_INVALID');
   const stockAvailable=physical>=reserved?physical-reserved:0n;
   if(!product||product.location_count==='0'||product.physical_base===null){
    reasons.push('INGREDIENT_LOCATION_UNAVAILABLE');blockers.add('INGREDIENT_LOCATION_UNAVAILABLE');
   }
   const totalPhysical=integer(product?.global_location_physical??'0','GLOBAL_BALANCE_INVALID');
   const totalReserved=integer(product?.global_location_reserved??'0','GLOBAL_BALANCE_INVALID');
   const transit=integer(product?.in_transit??'0','TRANSFER_BALANCE_INVALID');
   const claimed=integer(product?.claimed_reserved??'0','RESERVATION_BALANCE_INVALID');
   const globalPhysical=integer(product?.stock_on_hand??'0','GLOBAL_BALANCE_INVALID');
   const globalReserved=integer(product?.reserved_pieces??'0','GLOBAL_BALANCE_INVALID');
   const consistent=totalPhysical+transit===globalPhysical&&totalReserved===globalReserved&&
     claimed===globalReserved&&globalPhysical>=globalReserved;
   if(!consistent){reasons.push('GLOBAL_STOCK_UNRECONCILED');blockers.add('GLOBAL_STOCK_UNRECONCILED');}
   if(stockAvailable<need||globalPhysical-globalReserved<need){
    reasons.push('INSUFFICIENT_LOCATION_STOCK');blockers.add('INSUFFICIENT_LOCATION_STOCK');
   }
   // No typed ingredient recipe sale path currently exists in G16; it
   // supports direct PCS matching the invoice product only.
   const unitCompatible=item.unitCode==='PCS';
   if(!unitCompatible){reasons.push('RECIPE_COMPONENT_UNIT_UNSUPPORTED');blockers.add('RECIPE_COMPONENT_UNIT_UNSUPPORTED');}
   const valued=product?.valued_on_hand_base===product?.stock_on_hand;
   const known=product?.unknown_base==='0'&&product?.has_source===true&&valued&&
    money(product.known_asset_minor)!==null&&globalPhysical>0n;
   if(!known){reasons.push('COGS_SOURCE_UNVERIFIED');blockers.add('COGS_SOURCE_UNVERIFIED');}
   let costEstimate:string|null=null;
   if(known&&need<=globalPhysical&&stockAvailable>=need&&consistent){
    const asset=money(product!.known_asset_minor)!;
    costEstimate=((2n*asset*need+globalPhysical)/(2n*globalPhysical)).toString();
   }
   items.push({productId:item.productId,name:item.ingredientName,
    unitCode:item.unitCode,requiredBaseUnits:need.toString(),
    locationPhysicalBaseUnits:physical.toString(),locationReservedBaseUnits:reserved.toString(),
    locationAvailableBaseUnits:stockAvailable.toString(),locationSufficient:stockAvailable>=need,
    globalConservationVerified:consistent,valuationSourceVerified:known,
    valuationVersion:known?product!.valuation_version:null,
    projectedWacCostMinor:costEstimate,skuPcsCompatible:unitCompatible,
    reasons});
  }
  blockers.add('CANONICAL_RECIPE_WRITER_NOT_IMPLEMENTED');
  return {ticketId,ticketVersion:Number(saved.ticket_version),ticketStatus:saved.ticket_status,
   kotIngredientEvidenceSha256:sha256,recipeComplete:plan.complete,
   location:location?{id:location.id,name:location.name,code:location.code,
     saleable:!!saleable}:null,
   g16Mode:g16.rows[0]?.mode??'LEGACY',g16RuntimeEnabled:g16RuntimeEnabled(),
   ingredients:items,missingItems:plan.missingItems,blockers:[...blockers],
   costIsProjectionOnly:true,stockIsSnapshotOnly:true,locationReservationMade:false,
   verifiedStockPosted:false,verifiedCogsPosted:false,canPost:false};
 },{isolation:'REPEATABLE READ',readOnly:true});
}
