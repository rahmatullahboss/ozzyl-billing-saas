import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {defineSellingUnits,type SellingUnitDefinition} from '../../shared/selling-units.js';
import {RetailCatalogError} from './catalog-repository.js';
import type {SellingUnitInput,SellingUnitUpdate,SellingUnitView} from './selling-unit-schema.js';

type Owner={id:string;shopId:string};
type DbUnit={
 id:string;product_id:string;code:string;label:string;base_units_per_unit:string;
 retail_price_minor:string;wholesale_price_minor:string|null;
 wholesale_min_quantity:string|null;parent_code:string|null;parent_unit_id:string|null;
 barcode_code:string|null;is_default:boolean;active:boolean;version:number;
};
const fail=(status:number,code:string,message:string):never=>{throw new RetailCatalogError(status,code,message);};
const productSql='SELECT id,unit_code,unit_price_minor,active,variant_parent,barcode_code FROM catalog_products WHERE shop_id=$1 AND id=$2';
const profileSql=`SELECT u.id,u.product_id,u.code,u.label,u.base_units_per_unit::text,
 u.retail_price_minor::text,u.wholesale_price_minor::text,u.wholesale_min_quantity::text,
 u.parent_unit_id,parent.code AS parent_code,u.barcode_code,u.is_default,u.active,u.version
 FROM product_selling_units u LEFT JOIN product_selling_units parent
 ON parent.shop_id=u.shop_id AND parent.product_id=u.product_id AND parent.id=u.parent_unit_id
 WHERE u.shop_id=$1 AND u.product_id=$2 ORDER BY u.is_default DESC,u.code`;

function view(row:DbUnit,owner:boolean):SellingUnitView{
 return {
  id:row.id,productId:row.product_id,code:row.code,label:row.label,
  baseUnitsPerUnit:row.base_units_per_unit,retailPriceMinor:row.retail_price_minor,
  wholesalePriceMinor:owner?row.wholesale_price_minor:null,
  wholesaleMinQuantity:owner?row.wholesale_min_quantity:null,
  wholesaleAvailable:row.wholesale_price_minor!==null,
  parentCode:row.parent_code,parentUnitId:row.parent_unit_id,barcode:row.barcode_code,
  isDefault:row.is_default,active:row.active,version:row.version
 };
}
async function authorize(tx:PoolClient,owner:Owner){
 const {rows}=await tx.query(`SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,
 s.subscription_disabled_at FROM memberships m JOIN shops s ON s.id=m.shop_id
 WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE`,[owner.shopId,owner.id]);
 const m=rows[0];
 if(!m||m.role!=='OWNER'||!m.active||m.invite_revoked_at)
  fail(403,'FORBIDDEN','শুধু সক্রিয় দোকান-মালিক ইউনিটের মূল্য পরিবর্তন করতে পারবেন');
 if(m.subscription_disabled_at||(m.subscription_mode!=='ONGOING'&&
    new Date(m.active_until).getTime()<=Date.now()))
  fail(403,'SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ');
 // Metadata for immutable trigger events; not a substitute for HTTP authorization.
 await tx.query("SELECT set_config('app.actor_id',$1,true)",[owner.id]);
}
function validState(product:Record<string,unknown>,rows:DbUnit[],change:{oldCode?:string;input:SellingUnitInput}){
 if(product.variant_parent)fail(409,'VARIANT_PARENT_NOT_SELLABLE','Variant group বিক্রয়যোগ্য পণ্য নয়');
 const candidate: SellingUnitDefinition[] = rows.filter(r=>!r.is_default && r.code!==change.oldCode)
   .map(r=>({code:r.code,label:r.label,baseUnitsPerUnit:r.base_units_per_unit,
     retailPriceMinor:r.retail_price_minor,wholesalePriceMinor:r.wholesale_price_minor,
     wholesaleMinQuantity:r.wholesale_min_quantity,parentCode:r.parent_code,
     barcode:r.barcode_code,active:r.active}));
 candidate.push(change.input);
 try{
  const profiles=defineSellingUnits({
   defaultUnitCode:product.unit_code as Parameters<typeof defineSellingUnits>[0]['defaultUnitCode'],
   defaultRetailPriceMinor:String(product.unit_price_minor),extraUnits:candidate
  });
  const byCode=new Map(profiles.map(p=>[p.code,p]));
  for(const p of profiles){
   if(p.active&&p.parentCode&&!byCode.get(p.parentCode)?.active)
    fail(422,'PARENT_INACTIVE','সক্রিয় ইউনিটের parent নিষ্ক্রিয় হতে পারে না');
  }
 }catch(error){
  if(error instanceof RetailCatalogError)throw error;
  if(error instanceof RangeError){
   const conflict=error.message==='SELLING_UNIT_BARCODE_DUPLICATE'||error.message==='SELLING_UNIT_DUPLICATE';
   fail(conflict?409:422,error.message,conflict?'ইউনিট বা বারকোডটি আগে থেকেই ব্যবহৃত হচ্ছে':'ইউনিট/দাম/পরিমাণ/রেশিও সঠিক নয়');
  }
  throw error;
 }
}
async function rowsFor(tx:PoolClient,shopId:string,productId:string,lock=false):Promise<DbUnit[]>{
 const result=await tx.query(profileSql+(lock?' FOR UPDATE OF u':''),[shopId,productId]);
 return result.rows as DbUnit[];
}
async function audit(tx:PoolClient,owner:Owner,action:string,unitId:string,detail:object){
 await tx.query('INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
  [owner.shopId,owner.id,action,unitId,JSON.stringify(detail)]);
}
export async function listProductSellingUnits(shopId:string,productId:string,isOwner:boolean){
 return scopedTx(shopId,async tx=>{
  const product=await tx.query(productSql,[shopId,productId]);
  if(!product.rowCount)fail(404,'PRODUCT_NOT_FOUND','পণ্য পাওয়া যায়নি');
  const units=await rowsFor(tx,shopId,productId);
  return {productId,units:units.filter(u=>isOwner||u.active).map(u=>view(u,isOwner))};
 },{isolation:'REPEATABLE READ',readOnly:true});
}
export async function createProductSellingUnit(owner:Owner,productId:string,input:SellingUnitInput){
 return scopedTx(owner.shopId,async tx=>{
  await authorize(tx,owner);
  const product=await tx.query(productSql+' FOR UPDATE',[owner.shopId,productId]);
  if(!product.rowCount)fail(404,'PRODUCT_NOT_FOUND','পণ্য পাওয়া যায়নি');
  const rows=await rowsFor(tx,owner.shopId,productId,true);
  if(rows.some(r=>r.code===input.code))
   fail(409,'UNIT_CODE_EXISTS','এই পণ্যের ইউনিট কোড আগে থেকেই রয়েছে');
  validState(product.rows[0],rows,{input});
  const parent=rows.find(r=>r.code===input.parentCode);
  if(input.parentCode&&!parent)fail(422,'PARENT_UNIT_NOT_FOUND','Parent unit পাওয়া যায়নি');
  const result=await tx.query(`INSERT INTO product_selling_units
  (shop_id,product_id,code,label,base_units_per_unit,parent_unit_id,retail_price_minor,
   wholesale_price_minor,wholesale_min_quantity,barcode_code,active,is_default)
  VALUES($1,$2,$3,$4,$5::bigint,$6,$7::bigint,$8::bigint,$9::numeric,$10,$11,false)
  RETURNING id`,[
   owner.shopId,productId,input.code,input.label,input.baseUnitsPerUnit,parent?.id??null,
   input.retailPriceMinor,input.wholesalePriceMinor,input.wholesaleMinQuantity,input.barcode,input.active
  ]);
  await audit(tx,owner,'SELLING_UNIT_CREATED',result.rows[0].id,{productId,code:input.code});
  const units=await rowsFor(tx,owner.shopId,productId);
  return {unit:view(units.find(r=>r.id===result.rows[0].id)!,true)};
 });
}
export async function updateProductSellingUnit(owner:Owner,productId:string,unitId:string,input:SellingUnitUpdate){
 return scopedTx(owner.shopId,async tx=>{
  await authorize(tx,owner);
  const product=await tx.query(productSql+' FOR UPDATE',[owner.shopId,productId]);
  if(!product.rowCount)fail(404,'PRODUCT_NOT_FOUND','পণ্য পাওয়া যায়নি');
  const rows=await rowsFor(tx,owner.shopId,productId,true);
  const old=rows.find(r=>r.id===unitId);
  if(!old)throw new RetailCatalogError(404,'SELLING_UNIT_NOT_FOUND','ইউনিট পাওয়া যায়নি');
  if(old.is_default)fail(409,'DEFAULT_UNIT_LOCKED','ডিফল্ট ইউনিটের মূল্য মূল পণ্য সম্পাদনা থেকে বদলান');
  if(old.version!==input.expectedVersion)
   fail(409,'SELLING_UNIT_VERSION_CONFLICT','ইউনিট ইতিমধ্যে পরিবর্তিত হয়েছে; রিফ্রেশ করুন');
  if(input.code!==old.code)
   fail(409,'UNIT_CODE_IMMUTABLE','ইউনিটের পরিচয় বদলানো যাবে না; নতুন ইউনিট তৈরি করুন');
  validState(product.rows[0],rows,{oldCode:old.code,input});
  const parent=rows.find(r=>r.code===input.parentCode);
  if(input.parentCode&&!parent)fail(422,'PARENT_UNIT_NOT_FOUND','Parent unit পাওয়া যায়নি');
  if(rows.some(r=>r.active&&r.parent_code===old.code)&&!input.active)
   fail(409,'UNIT_HAS_ACTIVE_CHILD','Child unit সক্রিয় থাকলে parent বন্ধ করা যাবে না');
  const changed=await tx.query(`UPDATE product_selling_units SET
  label=$4,base_units_per_unit=$5::bigint,parent_unit_id=$6,
  retail_price_minor=$7::bigint,wholesale_price_minor=$8::bigint,
  wholesale_min_quantity=$9::numeric,barcode_code=$10,active=$11,change_reason=$12
  WHERE shop_id=$1 AND product_id=$2 AND id=$3 AND version=$13
  RETURNING id`,[
   owner.shopId,productId,unitId,input.label,input.baseUnitsPerUnit,parent?.id??null,
   input.retailPriceMinor,input.wholesalePriceMinor,input.wholesaleMinQuantity,input.barcode,
   input.active,input.reason,input.expectedVersion
  ]);
  if(!changed.rowCount)fail(409,'SELLING_UNIT_VERSION_CONFLICT','ইউনিটের সংস্করণ বদলেছে');
  await audit(tx,owner,'SELLING_UNIT_CHANGED',unitId,{productId,code:old.code,
    fromVersion:old.version,reason:input.reason});
  const units=await rowsFor(tx,owner.shopId,productId);
  return {unit:view(units.find(r=>r.id===unitId)!,true)};
 });
}
export async function sellingUnitHistory(owner:Owner,productId:string,unitId:string){
 return scopedTx(owner.shopId,async tx=>{
  // Explicit OWNER read: pricing archives are never exposed to cashiers.
  const m=await tx.query(`SELECT 1 FROM memberships WHERE shop_id=$1 AND user_id=$2
    AND role='OWNER' AND active AND invite_revoked_at IS NULL`,[owner.shopId,owner.id]);
  if(!m.rowCount)fail(403,'FORBIDDEN','মালিকের অনুমতি প্রয়োজন');
  const unit=await tx.query('SELECT id FROM product_selling_units WHERE shop_id=$1 AND product_id=$2 AND id=$3',
    [owner.shopId,productId,unitId]);
  if(!unit.rowCount)fail(404,'SELLING_UNIT_NOT_FOUND','ইউনিট পাওয়া যায়নি');
  const history=await tx.query(`SELECT version,previous_snapshot,new_snapshot,reason,actor_user_id,
    recorded_at FROM product_selling_unit_versions
    WHERE shop_id=$1 AND product_id=$2 AND unit_id=$3 ORDER BY version DESC LIMIT 100`,
    [owner.shopId,productId,unitId]);
  const prices=await tx.query(`SELECT unit_version,old_retail_price_minor::text,
    new_retail_price_minor::text,old_wholesale_price_minor::text,
    new_wholesale_price_minor::text,old_min_quantity::text,new_min_quantity::text,
    actor_user_id,recorded_at FROM product_selling_unit_price_events
    WHERE shop_id=$1 AND product_id=$2 AND unit_id=$3 ORDER BY unit_version DESC LIMIT 100`,
    [owner.shopId,productId,unitId]);
  return {unitId,history:history.rows,priceHistory:prices.rows};
 },{isolation:'REPEATABLE READ',readOnly:true});
}
