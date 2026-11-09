import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {lockProduct,setStockPieces} from '../stock-repository.js';
import {StockError} from '../stock.js';
import {formatStockQuantity,type UnitCode} from '../../shared/quantity-units.js';
import type {
  StockAlertPage,StockAlertProduct,StockAlertPageResponse,StockAlertSettingsResponse,
  StockDamageInput,StockThresholdInput,StockDamageResponse
} from './stock-alert-schema.js';

type ProductSqlRow={
  id:string;name:string;sku:string|null;active:boolean;track_stock:boolean;
  stock_on_hand:string;min_stock_pieces:string;low_stock_enabled:boolean;barcode_code:string;unit_code:UnitCode
};
function productDto(row:ProductSqlRow):StockAlertProduct {
  return {
    id:row.id,name:row.name,sku:row.sku??'',active:row.active,
    trackStock:row.track_stock,stockOnHand:Number(row.stock_on_hand),
    minStockPieces:Number(row.min_stock_pieces),lowStockEnabled:row.low_stock_enabled,
    barcodeCode:row.barcode_code,unitCode:row.unit_code
  };
}
const productFields='id,name,sku,active,track_stock,stock_on_hand::text,min_stock_pieces::text,low_stock_enabled,barcode_code,unit_code';
const lowStockPredicate='shop_id=$1 AND track_stock=true AND low_stock_enabled=true AND stock_on_hand <= min_stock_pieces';

export async function listStockAlerts(shopId:string,options:StockAlertPage):Promise<StockAlertPageResponse>{
  return scopedTx(shopId,async tx=>{
    const count=await tx.query<{count:string}>(`SELECT count(*)::text AS count FROM catalog_products WHERE ${lowStockPredicate}`,[shopId]);
    const results=await tx.query<ProductSqlRow>(
      `SELECT ${productFields} FROM catalog_products WHERE ${lowStockPredicate} ORDER BY stock_on_hand ASC,id ASC LIMIT $2 OFFSET $3`,
      [shopId,options.pageSize,(options.page-1)*options.pageSize]
    );
    return {count:Number(count.rows[0].count),alerts:results.rows.map(productDto),page:options.page,pageSize:options.pageSize};
  });
}
export async function listStockAlertSettings(shopId:string,options:StockAlertPage):Promise<StockAlertSettingsResponse>{
  return scopedTx(shopId,async tx=>{
    const count=await tx.query<{count:string}>(
      "SELECT count(*)::text AS count FROM catalog_products WHERE shop_id=$1 AND ($2::text='' OR name ILIKE '%'||$2||'%' OR COALESCE(sku,'') ILIKE '%'||$2||'%' OR barcode_code ILIKE '%'||$2||'%')",
      [shopId,options.search]
    );
    const results=await tx.query<ProductSqlRow>(
      `SELECT ${productFields} FROM catalog_products WHERE shop_id=$1 AND ($2::text='' OR name ILIKE '%'||$2||'%' OR COALESCE(sku,'') ILIKE '%'||$2||'%' OR barcode_code ILIKE '%'||$2||'%') ORDER BY name,id LIMIT $3 OFFSET $4`,
      [shopId,options.search,options.pageSize,(options.page-1)*options.pageSize]
    );
    return {total:Number(count.rows[0].count),products:results.rows.map(productDto),page:options.page,pageSize:options.pageSize};
  });
}
async function assertOwnerMutation(tx:PoolClient,shopId:string,actorId:string):Promise<void>{
  const membership=await tx.query<{
    active:boolean;role:string;active_until:Date;subscription_mode:string;subscription_disabled_at:Date|null
  }>(
    'SELECT m.active,m.role,s.active_until,s.subscription_mode,s.subscription_disabled_at FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE',
    [shopId,actorId]
  );
  const m=membership.rows[0];
  if(!m||!m.active||m.role!=='OWNER')throw new StockError('FORBIDDEN','শুধু দোকানের মালিক এই কাজ করতে পারবেন',403);
  if(m.subscription_disabled_at || (m.subscription_mode!=='ONGOING'&&new Date(m.active_until).getTime()<=Date.now()))
    throw new StockError('SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ হয়েছে',403);
}
export async function updateStockThreshold(shopId:string,productId:string,actorId:string,input:StockThresholdInput):Promise<StockAlertProduct>{
  return scopedTx(shopId,async tx=>{
    await assertOwnerMutation(tx,shopId,actorId);
    const before=await tx.query<ProductSqlRow>(
      `SELECT ${productFields} FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[shopId,productId]
    );
    if(!before.rowCount)throw new StockError('PRODUCT_NOT_FOUND','পণ্য পাওয়া যায়নি',404);
    const prior=before.rows[0];
    if(Number(prior.min_stock_pieces)!==input.minStockPieces||prior.low_stock_enabled!==input.lowStockEnabled){
      const result=await tx.query<ProductSqlRow>(
        `UPDATE catalog_products SET min_stock_pieces=$3,low_stock_enabled=$4,updated_at=now() WHERE shop_id=$1 AND id=$2 RETURNING ${productFields}`,
        [shopId,productId,input.minStockPieces,input.lowStockEnabled]
      );
      await tx.query(
        "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'STOCK_ALERT_THRESHOLD_CHANGED',$3,$4)",
        [shopId,actorId,productId,JSON.stringify({
          before:{minStockPieces:Number(prior.min_stock_pieces),lowStockEnabled:prior.low_stock_enabled},
          after:input
        })]
      );
      return productDto(result.rows[0]);
    }
    return productDto(prior);
  });
}
export async function recordStockDamage(
  shopId:string,productId:string,actorId:string,input:StockDamageInput,key:string
):Promise<StockDamageResponse>{
  const action='stock_damage_'+actorId+'_'+productId;
  const hash=createHash('sha256').update(JSON.stringify(input)).digest('hex');
  return scopedTx(shopId,async tx=>{
    await assertOwnerMutation(tx,shopId,actorId);
    // The idempotency row serializes same-key parallel retries before the stock lock.
    await tx.query(
      'INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [shopId,action,key,hash]
    );
    const prior=await tx.query<{request_hash:string;response_json:StockDamageResponse|null}>(
      'SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',
      [shopId,action,key]
    );
    if(prior.rows[0].request_hash!==hash)
      throw new StockError('IDEMPOTENCY_MISMATCH','একই অনুরোধ আইডিতে ভিন্ন ক্ষতির তথ্য পাঠানো হয়েছে',409);
    if(prior.rows[0].response_json)return {...prior.rows[0].response_json,replayed:true};
    const product=await lockProduct(tx,shopId,productId);
    if(!product)throw new StockError('PRODUCT_NOT_FOUND','এই দোকানে পণ্য পাওয়া যায়নি',404);
    if(!product.track_stock)throw new StockError('TRACKING_DISABLED','এই পণ্যে স্টক ট্র্যাকিং বন্ধ আছে',409);
    const before=Number(product.stock_on_hand);
    if(before<input.quantity)throw new StockError('INSUFFICIENT_STOCK',`পর্যাপ্ত স্টক নেই: আছে ${formatStockQuantity(before,product.unit_code)}`,409);
    const after=before-input.quantity;
    await setStockPieces(tx,shopId,productId,after);
    const saved=await tx.query<{id:string}>(
      "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason) VALUES($1,$2,$3,'DAMAGE',$4,$5,$6,$7) RETURNING id",
      [shopId,productId,actorId,-input.quantity,before,after,input.reason]
    );
    await tx.query(
      "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'STOCK_DAMAGED',$3,$4)",
      [shopId,actorId,productId,JSON.stringify({
        movementId:saved.rows[0].id,quantity:input.quantity,reason:input.reason,
        beforePieces:before,afterPieces:after
      })]
    );
    const response:StockDamageResponse={
      ok:true,productId,movementId:saved.rows[0].id,beforePieces:before,
      afterPieces:after,stockOnHand:after,replayed:false
    };
    await tx.query(
      'UPDATE idempotency_keys SET response_json=$1 WHERE shop_id=$2 AND action=$3 AND idem_key=$4',
      [JSON.stringify(response),shopId,action,key]
    );
    return response;
  });
}
