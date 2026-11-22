/**
 * PostgreSQL stock repository. No HTTP/framework imports and no runtime Node APIs.
 * The transaction is supplied by the caller; this module never commits or opens a connection.
 * A future Hono adapter can reuse this contract with a compatible PostgreSQL transaction client.
 */
import type {PoolClient} from 'pg';

export type StockTransaction=Pick<PoolClient,'query'>;
export type ProductStockRow={
  id:string;name:string;active:boolean;track_stock:boolean;stock_on_hand:string;unit_code:import('../shared/quantity-units.js').UnitCode;
};
export type SoldStockRow={
  id:string;product_id:string;delta_pieces:string;movement_id:string;
};
export async function lockProduct(tx:StockTransaction,shopId:string,productId:string){
  const result=await tx.query<ProductStockRow>(
    'SELECT id,name,active,track_stock,unit_code,stock_on_hand::text AS stock_on_hand FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',
    [shopId,productId]
  );
  return result.rows[0]??null;
}
export async function setStockPieces(tx:StockTransaction,shopId:string,productId:string,count:number){
  return tx.query('UPDATE catalog_products SET stock_on_hand=$3,updated_at=now() WHERE shop_id=$1 AND id=$2',[shopId,productId,count]);
}
export async function recordSaleStock(
  tx:StockTransaction,shopId:string,actorId:string,productId:string,
  qty:number,before:number,after:number,lineId:string
){
  return tx.query(
    "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id) VALUES($1,$2,$3,'SALE',$4,$5,$6,$7,$8)",
    [shopId,productId,actorId,-qty,before,after,'বিলের পণ্য বিক্রি',lineId]
  );
}
export async function saleMovementsForVoid(tx:StockTransaction,shopId:string,billId:string){
  const result=await tx.query<SoldStockRow>(
    `SELECT l.id,l.product_id,m.delta_pieces::text,m.id AS movement_id
     FROM invoice_lines l JOIN stock_movements m ON m.shop_id=l.shop_id AND m.invoice_line_id=l.id AND m.kind='SALE'
     WHERE l.shop_id=$1 AND l.invoice_id=$2 ORDER BY l.product_id,l.line_no`,
    [shopId,billId]
  );
  return result.rows;
}
export async function lockStockCount(tx:StockTransaction,shopId:string,productId:string){
  const result=await tx.query<{stock_on_hand:string}>(
    'SELECT stock_on_hand::text FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',
    [shopId,productId]
  );
  return result.rows[0]?Number(result.rows[0].stock_on_hand):null;
}
export async function recordVoidStock(
  tx:StockTransaction,shopId:string,actorId:string,productId:string,
  qty:number,before:number,after:number,lineId:string,saleMovementId:string
){
  return tx.query(
    "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,reverses_id) VALUES($1,$2,$3,'VOID',$4,$5,$6,$7,$8,$9)",
    [shopId,productId,actorId,qty,before,after,'বাতিল বিলের স্টক ফেরত',lineId,saleMovementId]
  );
}

/**
 * G16: canonical location posting extension to THIS repository, never a
 * separate stock writer. Requires the same shop-scoped, authenticated,
 * transaction-scoped SQL executor that owns the transfer/idempotency claim.
 * A00 must approve the unnumbered schema and stock authority cutover.
 */
export type G16LocationMovementKind='CUTOVER'|'TRANSFER_DISPATCH'|'TRANSFER_ACCEPT'|
  'TRANSFER_QUARANTINE'|'TRANSFER_RETURN'|'SALE'|'RESERVE'|'RELEASE'|
  'HANDOVER'|'RETURN'|'ADJUST';
const g16Bound=(value:bigint,code:string)=>{
  if(value<0n||value>1000000000n)throw Object.assign(new Error(code),{code});
  return value;
};
export async function postG16LocationMovementTx(
  tx:StockTransaction,input:{
    shopId:string;locationId:string;productId:string;actorId:string;
    sourceKind:G16LocationMovementKind;sourceId:string;
    physicalDelta:bigint;reservedDelta:bigint;
  }
):Promise<{physicalBase:string;reservedBase:string;revision:string}>{
  if(input.physicalDelta===0n&&input.reservedDelta===0n)
    throw Object.assign(new Error('G16_EMPTY_LOCATION_EVENT'),{code:'G16_EMPTY_LOCATION_EVENT'});
  const result=await tx.query<{
    physical_base:string;reserved_base:string;revision:string
  }>(`SELECT physical_base::text,reserved_base::text,revision::text FROM location_stock
    WHERE shop_id=$1 AND location_id=$2 AND product_id=$3 FOR UPDATE`,
    [input.shopId,input.locationId,input.productId]);
  const before=result.rows[0];
  if(!before)throw Object.assign(new Error('G16_LOCATION_STOCK_UNPROVEN'),{code:'G16_LOCATION_STOCK_UNPROVEN'});
  const p=g16Bound(BigInt(before.physical_base)+input.physicalDelta,'G16_LOCATION_PHYSICAL_BOUNDS');
  const r=g16Bound(BigInt(before.reserved_base)+input.reservedDelta,'G16_LOCATION_RESERVED_BOUNDS');
  if(r>p)throw Object.assign(new Error('G16_RESERVED_STOCK_PROTECTED'),{code:'G16_RESERVED_STOCK_PROTECTED'});
  const next=await tx.query<{revision:string}>(`UPDATE location_stock
    SET physical_base=$4,reserved_base=$5,revision=revision+1
    WHERE shop_id=$1 AND location_id=$2 AND product_id=$3 AND revision=$6
    RETURNING revision::text`,
    [input.shopId,input.locationId,input.productId,p.toString(),r.toString(),before.revision]);
  if(next.rowCount!==1)throw Object.assign(new Error('G16_STOCK_REVISION_CONFLICT'),{code:'G16_STOCK_REVISION_CONFLICT'});
  await tx.query(`INSERT INTO location_stock_events(
    shop_id,location_id,product_id,source_kind,source_id,
    before_physical_base,delta_physical_base,after_physical_base,
    before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [input.shopId,input.locationId,input.productId,input.sourceKind,input.sourceId,
      before.physical_base,input.physicalDelta.toString(),p.toString(),
      before.reserved_base,input.reservedDelta.toString(),r.toString(),input.actorId]);
  return {physicalBase:p.toString(),reservedBase:r.toString(),revision:next.rows[0].revision};
}

/**
 * Explicitly owner-approved, evidenced in-transit LOSS only. Existing
 * stock_movements is the physical reduction evidence and catalog row the
 * compatibility projection; transfer movements must NOT independently alter
 * this shop-wide balance.
 */
export async function postG16RecognizedLossTx(
  tx:StockTransaction,input:{shopId:string;productId:string;actorId:string;quantity:bigint;transferEventId:string;sessionHash?:string}
):Promise<void>{
  const qty=g16Bound(input.quantity,'G16_INVALID_LOSS_QUANTITY');
  if(qty===0n)throw Object.assign(new Error('G16_EMPTY_LOSS'),{code:'G16_EMPTY_LOSS'});
  const ready=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_post_original_transfer_loss(uuid,uuid,text,uuid,uuid,bigint)') IS NOT NULL AS ready");
  if(ready.rows[0]?.ready){
    if(!input.sessionHash)throw Object.assign(new Error('G16_LOSS_SESSION_REQUIRED'),{code:'G16_LOSS_SESSION_REQUIRED'});
    const result=await tx.query<{id:string}>('SELECT public.g16_post_original_transfer_loss($1,$2,$3,$4,$5,$6::bigint) AS id',
      [input.shopId,input.actorId,input.sessionHash,input.transferEventId,input.productId,qty.toString()]);
    if(!result.rows[0]?.id)throw Object.assign(new Error('G16_LOSS_MOVEMENT_REQUIRED'),{code:'G16_LOSS_MOVEMENT_REQUIRED'});
    return;
  }
  const p=await tx.query<{stock_on_hand:string;reserved_pieces:string}>(`
    SELECT stock_on_hand::text,reserved_pieces::text FROM catalog_products
    WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[input.shopId,input.productId]);
  if(p.rowCount!==1)throw Object.assign(new Error('G16_PRODUCT_NOT_FOUND'),{code:'G16_PRODUCT_NOT_FOUND'});
  const before=BigInt(p.rows[0].stock_on_hand),reserved=BigInt(p.rows[0].reserved_pieces);
  const after=g16Bound(before-qty,'G16_SHOP_STOCK_INSUFFICIENT');
  if(after<reserved)throw Object.assign(new Error('G16_GLOBAL_RESERVED_PROTECTED'),{code:'G16_GLOBAL_RESERVED_PROTECTED'});
  await tx.query(`UPDATE catalog_products SET stock_on_hand=$3,updated_at=now()
    WHERE shop_id=$1 AND id=$2`,[input.shopId,input.productId,after.toString()]);
  await tx.query(`INSERT INTO stock_movements(
    shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason)
    VALUES($1,$2,$3,'OUT',$4,$5,$6,$7)`,
    [input.shopId,input.productId,input.actorId,(-qty).toString(),before.toString(),after.toString(),
      'G16 approved transfer loss '+input.transferEventId]);
}
