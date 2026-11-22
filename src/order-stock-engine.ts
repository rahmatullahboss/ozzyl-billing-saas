/**
 * Transactional tracked order stock operations. Agent 00 must wire these hooks
 * into the same scopedTx as invoice, handover, payment, audit and idempotency.
 *
 * Migration 021 requirements (owned by Agent 01):
 * catalog_products.reserved_pieces BIGINT NOT NULL DEFAULT 0 with
 *   CHECK (reserved_pieces >= 0 AND reserved_pieces <= stock_on_hand);
 * invoice_lines.requires_delivery BOOLEAN NOT NULL DEFAULT true,
 *   delivered_quantity NUMERIC(12,3) NOT NULL DEFAULT 0,
 *   reserved_pieces BIGINT NOT NULL DEFAULT 0;
 * invoices.tracked_order BOOLEAN NOT NULL DEFAULT false, delivery_stage TEXT;
 * invoice_handovers(id,shop_id,invoice_id);
 * invoice_handover_lines(id,shop_id,handover_id,invoice_line_id,quantity)
 *   UNIQUE(shop_id,handover_id,invoice_line_id);
 * stock_movements.handover_line_id UUID, unique within shop when not null.
 * Legacy SALE/VOID uniqueness MUST remain for handover_line_id IS NULL;
 * the old unconditional UNIQUE(shop_id,invoice_line_id,kind) must be replaced
 * by a partial legacy-only unique index. A new SALE movement must carry its
 * immutable handover_line_id, FK'd to invoice_handover_lines(shop_id,id).
 *
 * Never commit here; an error must roll back the whole outer transaction.
 */
import {MAX_PIECES,StockError} from './stock.js';
import {recordSaleStock} from './stock-repository.js';
import {type UnitCode} from '../shared/quantity-units.js';
import {canonicalSellingBaseUnits} from './selling-unit-stock.js';
import {reserveG16TrackedOrderTx,handoverG16TrackedOrderTx,releaseG16UndeliveredOrderTx,
  type G16OrderContext} from './branch/g16-tracked-order.js';
import type {
  OrderStockTransaction,OrderStockBalance,ReservationResult,HandoverResult,
  CancellationStockResult,ImmediateStockLine,TrackedHandoverItem
} from './order-stock-types.js';

type InvoiceRow={id:string;status:string;tracked_order:boolean;paid_minor:string;delivery_stage:string|null};
type LineRow={
  id:string;product_id:string|null;description:string;quantity:string;
  delivered_quantity:string;reserved_pieces:string;requires_delivery:boolean;
  selling_factor?:string|null;selling_unit_id?:string|null
};
type ProductRow={
  id:string;name:string;active:boolean;track_stock:boolean;
  stock_on_hand:string;reserved_pieces:string;unit_code:UnitCode
};
type RecordedHandoverLine={id:string;invoice_line_id:string;quantity:string};

function error(code:string,message:string,status=409):never{throw new StockError(code,message,status);}
function numericPieces(value:string,field:string):number{
  if(!/^(0|[1-9][0-9]*)$/.test(value))error('STOCK_INTEGRITY',field+' অবৈধ');
  const n=Number(value);
  if(!Number.isSafeInteger(n)||n<0||n>MAX_PIECES)error('STOCK_INTEGRITY',field+' সীমার বাইরে');
  return n;
}
function milli(value:string):bigint{
  if(!/^(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,3})?$/.test(value))
    error('INVALID_DELIVERY_QUANTITY','হস্তান্তরের পরিমাণ সঠিক নয়',422);
  const [whole,fraction='']=value.split('.');
  const units=BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
  if(units<=0n||units>999999999999n)error('INVALID_DELIVERY_QUANTITY','পরিমাণ সীমার বাইরে',422);
  return units;
}
function asQty(value:bigint):string{
  return String(value/1000n)+(value%1000n===0n?'':'.'+String(value%1000n).padStart(3,'0').replace(/0+$/,''));
}
function qtyMilli(value:string):bigint{
  const [whole,fraction='']=value.split('.');
  if(!/^[0-9]+$/.test(whole)||!/^[0-9]{0,3}$/.test(fraction))
    error('STOCK_INTEGRITY','সংরক্ষিত ইনভয়েস পরিমাণ অবৈধ');
  return BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
}
function balance(row:ProductRow):OrderStockBalance{
  const physical=numericPieces(row.stock_on_hand,'physical');
  const reserved=numericPieces(row.reserved_pieces,'reserved');
  if(reserved>physical)error('STOCK_INTEGRITY','রিজার্ভ স্টক প্রকৃত স্টকের বেশি');
  return {productId:row.id,physicalPieces:physical,reservedPieces:reserved,availablePieces:physical-reserved};
}
function sortedUnique(ids:string[]):string[]{return [...new Set(ids)].sort();}
async function lockInvoice(tx:OrderStockTransaction,shopId:string,invoiceId:string):Promise<InvoiceRow>{
  const r=await tx.query<InvoiceRow>(
    '/*order-stock:invoice*/ SELECT id,status,tracked_order,paid_minor::text,delivery_stage FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE',
    [shopId,invoiceId]
  );
  const invoice=r.rows[0];
  if(!invoice||!invoice.tracked_order)error('ORDER_NOT_FOUND','অর্ডার পাওয়া যায়নি',404);
  return invoice;
}
async function lockLines(tx:OrderStockTransaction,shopId:string,invoiceId:string):Promise<LineRow[]>{
  // A no-op on the mutable reservation column obtains row locks using its
  // existing column UPDATE grant. SELECT FOR UPDATE's table privilege check
  // must not be repaired by granting UPDATE on historical line snapshots.
  // The parent invoice is already locked, so these lines cannot race another
  // supported order writer; products are subsequently locked in sorted order.
  await tx.query(
    '/*order-stock:lock-lines*/ UPDATE invoice_lines SET reserved_pieces=reserved_pieces WHERE shop_id=$1 AND invoice_id=$2 RETURNING reserved_pieces',
    [shopId,invoiceId]
  );
  const r=await tx.query<LineRow>(
    `/*order-stock:lines*/ SELECT id,product_id,description,quantity::text,delivered_quantity::text,reserved_pieces::text,requires_delivery,
       COALESCE(to_jsonb(invoice_lines)->>'selling_factor',to_jsonb(invoice_lines)->>'bundle_base_factor') AS selling_factor,
       to_jsonb(invoice_lines)->>'selling_unit_id' AS selling_unit_id
       FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY id`,
    [shopId,invoiceId]
  );
  return r.rows;
}
async function lockProducts(tx:OrderStockTransaction,shopId:string,ids:string[]):Promise<Map<string,ProductRow>>{
  const products=new Map<string,ProductRow>();
  for(const id of sortedUnique(ids)){
    const r=await tx.query<ProductRow>(
      '/*order-stock:product*/ SELECT id,name,active,track_stock,stock_on_hand::text,reserved_pieces::text,unit_code FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',
      [shopId,id]
    );
    if(!r.rows[0])error('PRODUCT_NOT_FOUND','পণ্যটি দোকানে নেই',422);
    balance(r.rows[0]);
    products.set(id,r.rows[0]);
  }
  return products;
}
function assertPosted(invoice:InvoiceRow){
  if(invoice.status!=='POSTED'||invoice.delivery_stage==='CANCELLED')
    error('ORDER_CLOSED','বাতিল অর্ডারের স্টক পরিবর্তন করা যাবে না');
}
function checkLineProduct(line:LineRow,product:ProductRow){
  if(line.description!==product.name)
    error('PRODUCT_IDENTITY_MISMATCH','পণ্যের পরিচয় পরিবর্তিত হয়েছে',422);
}
/** Locks product rows in a stable order; returns a committed-or-rollback-safe snapshot. */
export async function getLockedStockAvailability(
  tx:OrderStockTransaction,shopId:string,productId:string
):Promise<OrderStockBalance>{
  const products=await lockProducts(tx,shopId,[productId]);
  return balance(products.get(productId)!);
}
/** For owner stock OUT/CORRECTION: call after invoice-safe locks, before writing stock_on_hand. */
export async function assertPhysicalStockAdjustmentAllowed(
  tx:OrderStockTransaction,shopId:string,productId:string,nextPhysicalPieces:number
):Promise<OrderStockBalance>{
  if(!Number.isSafeInteger(nextPhysicalPieces)||nextPhysicalPieces<0||nextPhysicalPieces>MAX_PIECES)
    error('STOCK_ADJUSTMENT_INVALID','স্টকের সংখ্যা সঠিক নয়',422);
  const b=await getLockedStockAvailability(tx,shopId,productId);
  if(nextPhysicalPieces<b.reservedPieces)
    error('STOCK_RESERVED','গ্রাহকের জন্য রিজার্ভ রাখা পণ্য স্টক থেকে বাদ দেওয়া যাবে না');
  return b;
}
/** On order creation. Caller must insert invoice + all lines first in this SAME transaction. */
export async function reserveTrackedOrderStock(
  tx:OrderStockTransaction,shopId:string,invoiceId:string,ctx?:G16OrderContext|null
):Promise<ReservationResult>{
  if(ctx)return reserveG16TrackedOrderTx(tx,shopId,invoiceId,ctx);
  const invoice=await lockInvoice(tx,shopId,invoiceId);
  assertPosted(invoice);
  const lines=await lockLines(tx,shopId,invoiceId);
  const products=await lockProducts(tx,shopId,
    lines.filter(l=>l.requires_delivery&&l.product_id).map(l=>l.product_id!));
  const needed=new Map<string,number>();
  const reservations:ReservationResult['reservedByLine']=[];
  for(const line of lines){
    if(!line.requires_delivery)continue;
    if(qtyMilli(line.delivered_quantity)!==0n||numericPieces(line.reserved_pieces,'line reserved')!==0)
      error('STOCK_ALREADY_RESERVED','অর্ডারের স্টক আগেই বরাদ্দ হয়েছে');
    if(!line.product_id)continue;
    const product=products.get(line.product_id)!;
    checkLineProduct(line,product);
    if(!product.active)error('PRODUCT_DISABLED','পণ্যটি বন্ধ আছে',422);
    if(!product.track_stock)continue;
    const count=canonicalSellingBaseUnits(line.quantity,product.unit_code,line.selling_factor,line.selling_unit_id);
    needed.set(product.id,(needed.get(product.id)??0)+count);
    reservations.push({invoiceLineId:line.id,productId:product.id,pieces:count});
  }
  for(const [id,count] of [...needed].sort(([a],[b])=>a.localeCompare(b))){
    const b=balance(products.get(id)!);
    if(!Number.isSafeInteger(count)||count>MAX_PIECES||count>b.availablePieces)
      error('INSUFFICIENT_STOCK','পর্যাপ্ত অবিক্রীত স্টক নেই');
    const r=await tx.query(
      '/*order-stock:reserve-product*/ UPDATE catalog_products SET reserved_pieces=reserved_pieces+$3,updated_at=now() WHERE shop_id=$1 AND id=$2 AND stock_on_hand-reserved_pieces >= $3 RETURNING id',
      [shopId,id,count]
    );
    if(r.rowCount!==1)error('INSUFFICIENT_STOCK','স্টক অন্য বিক্রয়ে রিজার্ভ হয়ে গেছে');
  }
  for(const line of reservations){
    const r=await tx.query(
      '/*order-stock:reserve-line*/ UPDATE invoice_lines SET reserved_pieces=$4 WHERE shop_id=$1 AND invoice_id=$2 AND id=$3 AND reserved_pieces=0 AND delivered_quantity=0 RETURNING id',
      [shopId,invoiceId,line.invoiceLineId,line.pieces]
    );
    if(r.rowCount!==1)error('STOCK_ALREADY_RESERVED','লাইন স্টক ইতিমধ্যে রিজার্ভ হয়েছে');
  }
  return {invoiceId,reservedByLine:reservations};
}
/**
 * Called ONLY after Agent 01 creates invoice_handovers parent event in scopedTx.
 * Engine owns immutable invoice_handover_lines insertion; replay with the SAME
 * handoverId + same lines is a no-op. Different event IDs are separate deliveries.
 */
export async function handoverTrackedOrderStock(
  tx:OrderStockTransaction,shopId:string,invoiceId:string,handoverId:string,
  items:TrackedHandoverItem[],actorId:string,ctx?:G16OrderContext|null
):Promise<HandoverResult>{
  if(ctx){
    if(ctx.actorId!==actorId)error('G16_ORDER_ACTOR_MISMATCH','অর্ডারের কর্মী পরিচয় মেলেনি',403);
    return handoverG16TrackedOrderTx(tx,shopId,invoiceId,handoverId,items,ctx);
  }
  if(items.length===0||items.length>200||new Set(items.map(i=>i.invoiceLineId)).size!==items.length)
    error('INVALID_HANDOVER','হস্তান্তরের লাইন পুনরাবৃত্ত বা ফাঁকা',422);
  const requested=new Map<string,{quantity:string;units:bigint}>();
  for(const item of items)requested.set(item.invoiceLineId,{quantity:item.quantity,units:milli(item.quantity)});
  const invoice=await lockInvoice(tx,shopId,invoiceId);
  assertPosted(invoice);
  const lines=await lockLines(tx,shopId,invoiceId);
  const parent=await tx.query<{invoice_id:string}>(
    '/*order-stock:handover-parent*/ SELECT invoice_id FROM invoice_handovers WHERE shop_id=$1 AND id=$2',
    [shopId,handoverId]
  );
  if(parent.rows[0]?.invoice_id!==invoiceId)error('HANDOVER_NOT_FOUND','হস্তান্তরের রেকর্ড পাওয়া যায়নি',404);
  const previous=await tx.query<RecordedHandoverLine>(
    '/*order-stock:handover-previous*/ SELECT id,invoice_line_id,quantity::text FROM invoice_handover_lines WHERE shop_id=$1 AND handover_id=$2 ORDER BY invoice_line_id',
    [shopId,handoverId]
  );
  if(previous.rows.length){
    if(previous.rows.length!==requested.size||
       previous.rows.some(p=>requested.get(p.invoice_line_id)?.units!==qtyMilli(p.quantity)))
      error('IDEMPOTENCY_MISMATCH','হস্তান্তর আইডিতে আগের থেকে ভিন্ন পণ্য আছে');
    return {invoiceId,handoverId,replayed:true,items:previous.rows.map(p=>({
      invoiceLineId:p.invoice_line_id,handoverLineId:p.id,quantity:p.quantity,stockPieces:0
    }))};
  }
  const byId=new Map(lines.map(line=>[line.id,line]));
  // A returned-but-not-handed-over quantity is cancelled permanently, even
  // though the immutable original invoice line.quantity never changes.
  const unavailable=await tx.query<{invoice_line_id:string;qty:string}>(
    `/*order-stock:handover-returns*/ SELECT invoice_line_id,COALESCE(SUM(unhanded_quantity),0)::text AS qty
     FROM invoice_order_partial_return_lines WHERE shop_id=$1 AND invoice_id=$2
     GROUP BY invoice_line_id`,[shopId,invoiceId]);
  const returnedUnhanded=new Map(unavailable.rows.map(l=>[l.invoice_line_id,qtyMilli(l.qty)]));
  for(const [id,q] of requested){
    const line=byId.get(id);
    if(!line||!line.requires_delivery)error('DELIVERY_LINE_NOT_FOUND','এই পণ্য ডেলিভারি উপযোগী নয়',422);
    if(q.units+qtyMilli(line.delivered_quantity)+(returnedUnhanded.get(id)??0n)>qtyMilli(line.quantity))
      error('OVER_DELIVERY','রিটার্ন করা বা আগেই ডেলিভারি দেওয়া পণ্যের বেশি দেওয়া যাবে না');
  }
  // Also lock currently tracked products with zero reserved pieces. A product
  // enabled for stock tracking after issue must not silently leave as an
  // unreserved physical handover; Agent 00 must reconcile/guard that toggle.
  const products=await lockProducts(tx,shopId,lines
    .filter(l=>requested.has(l.id)&&l.product_id)
    .map(l=>l.product_id!));
  const result:HandoverResult={invoiceId,handoverId,replayed:false,items:[]};
  for(const id of [...requested.keys()].sort()){
    const line=byId.get(id)!;
    const req=requested.get(id)!;
    const remaining=numericPieces(line.reserved_pieces,'line reserved');
    // Fail closed if a tracked product has no reservation for an outstanding
    // delivery; this avoids silently handing out currently tracked goods.
    if(line.product_id&&products.get(line.product_id)?.track_stock&&remaining===0)
      error('STOCK_NOT_RESERVED','স্টকযুক্ত পণ্যের জন্য সক্রিয় রিজার্ভ পাওয়া যায়নি');
    let stockPieces=0;
    if(remaining>0){
      stockPieces=canonicalSellingBaseUnits(req.quantity,products.get(line.product_id!)!.unit_code,line.selling_factor,line.selling_unit_id);
      if(stockPieces>remaining)error('OVER_DELIVERY','রিজার্ভ করা পরিমাণের বেশি পণ্য দেওয়া যাবে না');
      if(!line.product_id)error('STOCK_INTEGRITY','রিজার্ভ লাইনে পণ্য আইডি নেই');
      if(!products.has(line.product_id))error('STOCK_INTEGRITY','পণ্যের লক নেই');
    }
    const event=await tx.query<{id:string}>(
      '/*order-stock:handover-line*/ INSERT INTO invoice_handover_lines(shop_id,handover_id,invoice_line_id,quantity) VALUES($1,$2,$3,$4::numeric) RETURNING id',
      [shopId,handoverId,id,req.quantity]
    );
    const handoverLineId=event.rows[0]?.id;
    if(!handoverLineId)error('HANDOVER_WRITE_FAILED','হস্তান্তরের লাইন সংরক্ষিত হয়নি');
    const updated=await tx.query(
      '/*order-stock:deliver-line*/ UPDATE invoice_lines SET delivered_quantity=delivered_quantity+$4::numeric,reserved_pieces=reserved_pieces-$5 WHERE shop_id=$1 AND invoice_id=$2 AND id=$3 AND delivered_quantity+$4::numeric<=quantity AND reserved_pieces >= $5 RETURNING id',
      [shopId,invoiceId,id,req.quantity,stockPieces]
    );
    if(updated.rowCount!==1)error('OVER_DELIVERY','হস্তান্তরের পরিমাণ পরিবর্তিত হয়েছে');
    if(stockPieces){
      const product=products.get(line.product_id!)!;
      const b=balance(product);
      if(b.reservedPieces<stockPieces||b.physicalPieces<stockPieces)
        error('STOCK_INTEGRITY','প্রকৃত ও রিজার্ভ স্টক মিলছে না');
      const changed=await tx.query(
        '/*order-stock:deliver-product*/ UPDATE catalog_products SET stock_on_hand=stock_on_hand-$3,reserved_pieces=reserved_pieces-$3,updated_at=now() WHERE shop_id=$1 AND id=$2 AND stock_on_hand >= $3 AND reserved_pieces >= $3 RETURNING id',
        [shopId,product.id,stockPieces]
      );
      if(changed.rowCount!==1)error('STOCK_INTEGRITY','স্টকের পরিমাণ বদলে গেছে');
      const recorded=await tx.query(
        "/*order-stock:movement*/ INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason,invoice_line_id,handover_line_id) VALUES($1,$2,$3,'SALE',$4,$5,$6,$7,$8,$9) RETURNING id",
        [shopId,product.id,actorId,-stockPieces,b.physicalPieces,b.physicalPieces-stockPieces,'অর্ডার হস্তান্তরে পণ্য বিক্রি',id,handoverLineId]
      );
      if(recorded.rowCount!==1)error('STOCK_MOVEMENT_FAILED','অপরিবর্তনীয় স্টক ইতিহাস সংরক্ষিত হয়নি');
      product.stock_on_hand=String(b.physicalPieces-stockPieces);
      product.reserved_pieces=String(b.reservedPieces-stockPieces);
    }
    result.items.push({invoiceLineId:id,handoverLineId,quantity:req.quantity,stockPieces});
  }
  return result;
}
/** Owner-only caller checks permission; this re-checks DB money, delivery and order. */
export async function releaseUnpaidUndeliveredOrderStock(
  tx:OrderStockTransaction,shopId:string,invoiceId:string,ctx?:G16OrderContext|null
):Promise<CancellationStockResult>{
  if(ctx)return releaseG16UndeliveredOrderTx(tx,shopId,invoiceId,ctx);
  return releaseUndeliveredStock(tx,shopId,invoiceId,false);
}
/** Only the owner return transaction may release a prepaid, wholly unhanded order. */
export async function releaseFullyPaidUndeliveredOrderStock(
  tx:OrderStockTransaction,shopId:string,invoiceId:string
):Promise<CancellationStockResult>{
  return releaseUndeliveredStock(tx,shopId,invoiceId,true);
}
async function releaseUndeliveredStock(
  tx:OrderStockTransaction,shopId:string,invoiceId:string,prepaid:boolean
):Promise<CancellationStockResult>{
  const invoice=await lockInvoice(tx,shopId,invoiceId);
  if(invoice.status!=='POSTED')error('ORDER_CLOSED','অর্ডার বাতিল করা যাবে না');
  if(!prepaid&&BigInt(invoice.paid_minor)!==0n)error('PAID_ORDER_CANNOT_CANCEL','টাকা নেওয়া অর্ডার ফেরতের নিয়ম ছাড়া বাতিল নয়');
  if(prepaid){
    const paid=await tx.query<{valid:boolean}>(
      'SELECT (paid_minor=total_minor AND total_minor>0) AS valid FROM invoices WHERE shop_id=$1 AND id=$2',[shopId,invoiceId]);
    if(!paid.rows[0]?.valid)error('FULLY_PAID_REQUIRED','পূর্ণ পরিশোধ ছাড়া এই রিটার্ন সমর্থিত নয়');
  }
  const lines=await lockLines(tx,shopId,invoiceId);
  if(lines.some(l=>qtyMilli(l.delivered_quantity)>0n))
    error('DELIVERED_ORDER_CANNOT_CANCEL','পণ্য দেওয়া অর্ডার বাতিল করা যাবে না');
  const totals=new Map<string,number>();
  for(const line of lines){
    const qty=numericPieces(line.reserved_pieces,'line reserved');
    if(qty>0){
      if(!line.product_id)error('STOCK_INTEGRITY','রিজার্ভ লাইনে পণ্য নেই');
      totals.set(line.product_id,(totals.get(line.product_id)??0)+qty);
    }
  }
  const products=await lockProducts(tx,shopId,[...totals.keys()]);
  const releasedByProduct:CancellationStockResult['releasedByProduct']=[];
  for(const [id,qty] of [...totals].sort(([a],[b])=>a.localeCompare(b))){
    if(qty>balance(products.get(id)!).reservedPieces)
      error('STOCK_INTEGRITY','রিজার্ভ হিসাব মিলছে না');
    const r=await tx.query(
      '/*order-stock:release-product*/ UPDATE catalog_products SET reserved_pieces=reserved_pieces-$3,updated_at=now() WHERE shop_id=$1 AND id=$2 AND reserved_pieces >= $3 RETURNING id',
      [shopId,id,qty]
    );
    if(r.rowCount!==1)error('STOCK_INTEGRITY','রিজার্ভ রিলিজ করা যায়নি');
    releasedByProduct.push({productId:id,pieces:qty});
  }
  for(const line of lines){
    const qty=numericPieces(line.reserved_pieces,'line reserved');
    if(!qty)continue;
    const r=await tx.query(
      '/*order-stock:release-line*/ UPDATE invoice_lines SET reserved_pieces=0 WHERE shop_id=$1 AND invoice_id=$2 AND id=$3 AND reserved_pieces=$4 RETURNING id',
      [shopId,invoiceId,line.id,qty]
    );
    if(r.rowCount!==1)error('STOCK_INTEGRITY','রিজার্ভ লাইন পরিবর্তিত হয়েছে');
  }
  return {invoiceId,releasedByProduct,alreadyReleased:releasedByProduct.length===0};
}
/** Owner-confirmed terminal FULL_RETURN. Original handovers, SALE events and
 * invoice values are immutable. Stock is restored ONLY for original tracked
 * SALE pieces, and only after the operator confirms each delivered line was
 * physically received and inspected. All locks are invoice -> lines -> sorted
 * product rows and writes stay inside the caller's one scoped transaction.
 */
export async function releaseAndReceiveFullReturnedOrder(
  tx:OrderStockTransaction,shopId:string,invoiceId:string,returnId:string,
  actorId:string,receivedItems:Array<{invoiceLineId:string;quantity:string}>
){
  const invoice=await lockInvoice(tx,shopId,invoiceId);
  if(invoice.status!=='POSTED')error('ORDER_CLOSED','অর্ডারটি আর ফেরতযোগ্য নয়');
  const lines=await lockLines(tx,shopId,invoiceId);
  if(!lines.length||lines.some(l=>!l.requires_delivery))
    error('SERVICE_RETURN_UNSUPPORTED','সার্ভিস বা ফাঁকা মেমো এই রিটার্নে সমর্থিত নয়');
  const received=new Map(receivedItems.map(x=>[x.invoiceLineId,x.quantity]));
  if(received.size!==receivedItems.length)
    error('DUPLICATE_RECEIPT','একই পণ্য একাধিকবার রিসিভ দেখানো হয়েছে',422);
  const byId=new Map(lines.map(l=>[l.id,l]));
  for(const [id,quantity] of received){
    const line=byId.get(id);
    if(!line||qtyMilli(line.delivered_quantity)===0n||
       qtyMilli(quantity)!==qtyMilli(line.delivered_quantity))
      error('RECEIPT_EVIDENCE_MISMATCH','যত পণ্য ডেলিভারি হয়েছে ততটুকুর প্রকৃত ফেরত নিশ্চিত করুন');
  }
  for(const line of lines){
    const delivered=qtyMilli(line.delivered_quantity);
    if((delivered>0n)!==received.has(line.id))
      error('PHYSICAL_RECEIPT_REQUIRED','হস্তান্তরিত প্রতিটি পণ্য ফেরত পেয়ে পরীক্ষা করার নিশ্চিতকরণ দরকার');
  }
  const sales=await tx.query<{invoice_line_id:string;product_id:string;delta_pieces:string;unit_code:UnitCode}>(
    `SELECT m.invoice_line_id,m.product_id,m.delta_pieces::text,p.unit_code FROM stock_movements m
     JOIN catalog_products p ON p.shop_id=m.shop_id AND p.id=m.product_id
     WHERE m.shop_id=$1 AND m.invoice_line_id=ANY($2::uuid[]) AND m.kind='SALE'`,
    [shopId,lines.map(l=>l.id)]
  );
  const salePieces=new Map<string,number>();
  for(const move of sales.rows){
    const line=byId.get(move.invoice_line_id);
    if(!line||move.product_id!==line.product_id)
      error('STOCK_HISTORY_MISMATCH','পুরোনো বিক্রয় স্টকের পরিচয় মেলেনি');
    const piecesSold=-Number(move.delta_pieces);
    if(!Number.isSafeInteger(piecesSold)||piecesSold<=0)
      error('STOCK_HISTORY_MISMATCH','বিক্রয়ের স্টক মুভমেন্ট সঠিক নয়');
    const cumulative=(salePieces.get(line.id)??0)+piecesSold;
    if(!Number.isSafeInteger(cumulative)||cumulative>MAX_PIECES||
       BigInt(cumulative)>BigInt(canonicalSellingBaseUnits(line.delivered_quantity,move.unit_code,line.selling_factor,line.selling_unit_id)))
      error('STOCK_HISTORY_MISMATCH','ডেলিভারির চেয়ে বেশি স্টক বিক্রয় দেখানো হয়েছে');
    salePieces.set(line.id,cumulative);
  }
  const previouslyReturned=await tx.query(
    `SELECT 1 FROM stock_movements WHERE shop_id=$1 AND invoice_line_id=ANY($2::uuid[])
       AND kind IN ('RETURN','REFUND') LIMIT 1`,
    [shopId,lines.map(l=>l.id)]);
  if(previouslyReturned.rowCount)error('ALREADY_RESTOCKED','এই অর্ডারের স্টক আগে ফেরত হয়েছে');

  const products=await lockProducts(tx,shopId,lines.filter(l=>
    Number(l.reserved_pieces)>0||(salePieces.get(l.id)??0)>0).map(l=>l.product_id!));
  const released=new Map<string,number>(),restocked=new Map<string,number>();
  const effects:Array<{invoiceLineId:string;releasedPieces:number;restockedPieces:number}>=[];
  for(const line of [...lines].sort((a,b)=>
    (a.product_id??'').localeCompare(b.product_id??'')||a.id.localeCompare(b.id))){
    const reserved=numericPieces(line.reserved_pieces,'line reserved');
    const restore=salePieces.get(line.id)??0;
    if((reserved||restore)&&!line.product_id)
      error('STOCK_INTEGRITY','স্টক মুভমেন্টে পণ্য নেই');
    if(reserved||restore){
      const product=products.get(line.product_id!)!;
      const before=balance(product);
      const next=before.physicalPieces+restore;
      if(next>MAX_PIECES||reserved>before.reservedPieces)
        error('STOCK_OVERFLOW','ফেরত পণ্যের স্টক নিরাপদ সীমার বাইরে');
      const changed=await tx.query(
        `UPDATE catalog_products
         SET reserved_pieces=reserved_pieces-$3,stock_on_hand=stock_on_hand+$4,updated_at=now()
         WHERE shop_id=$1 AND id=$2 AND reserved_pieces >= $3
           AND stock_on_hand+$4 <= $5 RETURNING id`,
        [shopId,line.product_id,reserved,restore,MAX_PIECES]);
      if(changed.rowCount!==1)error('STOCK_CONCURRENT_CHANGE','স্টক ফেরতের সময় হিসাব বদলে গেছে');
      product.stock_on_hand=String(next);
      product.reserved_pieces=String(before.reservedPieces-reserved);
      if(reserved)released.set(line.product_id!, (released.get(line.product_id!)??0)+reserved);
      if(restore)restocked.set(line.product_id!, (restocked.get(line.product_id!)??0)+restore);
    }
    if(reserved){
      const changed=await tx.query(
        `UPDATE invoice_lines SET reserved_pieces=0 WHERE shop_id=$1 AND invoice_id=$2
         AND id=$3 AND reserved_pieces=$4 RETURNING id`,
        [shopId,invoiceId,line.id,reserved]);
      if(changed.rowCount!==1)error('STOCK_CONCURRENT_CHANGE','রিজার্ভ লাইন বদলে গেছে');
    }
    await tx.query(
      `INSERT INTO invoice_order_return_lines
       (shop_id,return_id,invoice_id,invoice_line_id,quantity,released_pieces,physical_restocked_pieces)
       VALUES($1,$2,$3,$4,$5::numeric,$6,$7)`,
      [shopId,returnId,invoiceId,line.id,line.quantity,reserved,restore]);
    if(restore){
      const product=products.get(line.product_id!)!;
      const after=Number(product.stock_on_hand);
      await tx.query(
        `INSERT INTO stock_movements
         (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,
          reason,invoice_line_id,order_return_id)
         VALUES($1,$2,$3,'RETURN',$4,$5,$6,$7,$8,$9)`,
        [shopId,line.product_id,actorId,restore,after-restore,after,
          'শারীরিকভাবে ফেরত পেয়ে যাচাই করা tracked-order return',line.id,returnId]);
    }
    effects.push({invoiceLineId:line.id,releasedPieces:reserved,restockedPieces:restore});
  }
  return {releasedByProduct:[...released].map(([productId,pieces])=>({productId,pieces})),
    restockedByProduct:[...restocked].map(([productId,pieces])=>({productId,pieces})),effects};
}

/**
 * Repeated partial-return stock batches. Every line has a (shop, event, line)
 * identity and a separate physical receipt/disposition. Original handovers,
 * SALE movements and invoice-line price/quantity are never rewritten.
 */
export async function applyPartialOrderReturnStock(
  tx:OrderStockTransaction,shopId:string,invoiceId:string,eventId:string,actorId:string,
  items:Array<{invoiceLineId:string;quantity:string;unhandedQuantity:string;
    receivedQuantity:string;inspected:boolean;restockable:boolean;creditMinor:string;
    originalSaleMovementId?:string;originalBatchSaleEventId?:string}>
){
  const invoice=await lockInvoice(tx,shopId,invoiceId);
  assertPosted(invoice);
  const lines=await lockLines(tx,shopId,invoiceId),byId=new Map(lines.map(l=>[l.id,l]));
  const ids=items.map(i=>i.invoiceLineId);
  if(!items.length||new Set(ids).size!==ids.length)error('INVALID_RETURN_LINES','ফেরতের পণ্য পুনরাবৃত্ত বা ফাঁকা',422);
  const history=await tx.query<{invoice_line_id:string;returned:string;unhanded:string;received:string}>(
    `SELECT invoice_line_id,COALESCE(SUM(quantity),0)::text AS returned,
       COALESCE(SUM(unhanded_quantity),0)::text AS unhanded,
       COALESCE(SUM(received_quantity),0)::text AS received
     FROM invoice_order_partial_return_lines
     WHERE shop_id=$1 AND invoice_id=$2 GROUP BY invoice_line_id`,[shopId,invoiceId]);
  const prior=new Map(history.rows.map(r=>[r.invoice_line_id,r]));
  const handovers=await tx.query<{invoice_line_id:string;qty:string}>(
    `SELECT invoice_line_id,COALESCE(SUM(quantity),0)::text AS qty
     FROM invoice_handover_lines WHERE shop_id=$1 AND invoice_id=$2 GROUP BY invoice_line_id`,
    [shopId,invoiceId]);
  const handed=new Map(handovers.rows.map(r=>[r.invoice_line_id,qtyMilli(r.qty)]));
  const sold=await tx.query<{invoice_line_id:string;product_id:string;total:string}>(
    `SELECT invoice_line_id,product_id,(-SUM(delta_pieces))::text AS total
     FROM stock_movements WHERE shop_id=$1 AND invoice_line_id=ANY($2::uuid[])
       AND kind='SALE' GROUP BY invoice_line_id,product_id`,[shopId,ids]);
  const soldById=new Map<string,number>();
  for(const m of sold.rows){
    const line=byId.get(m.invoice_line_id);
    if(!line||m.product_id!==line.product_id||soldById.has(m.invoice_line_id))
      error('STOCK_HISTORY_MISMATCH','পূর্ববর্তী স্টক বিক্রয়ের পরিচয় মিলছে না');
    soldById.set(m.invoice_line_id,numericPieces(m.total,'sold pieces'));
  }
  // Validate all quantities and original delivery evidence before stock writes.
  const effects:Array<{invoiceLineId:string;releasedPieces:number;restockedPieces:number;
    returnedQuantity:string;receivedQuantity:string;creditMinor:string}>=[];
  const products=await lockProducts(tx,shopId,items.flatMap(item=>{
    const l=byId.get(item.invoiceLineId);
    return l?.product_id?[l.product_id]:[];
  }));
  // Only enrolled pharmacy lines need exact source attribution. The generic
  // checkout role can READ these controls; the DB return trigger validates
  // immutable original SALE ownership and remaining batch quantity at commit.
  const pharmacy=await tx.query<{product_id:string}>(
    `SELECT product_id FROM pharmacy_product_controls WHERE shop_id=$1
      AND product_id=ANY($2::uuid[])`,
    [shopId,[...products.keys()]]);
  const pharmacyProducts=new Set(pharmacy.rows.map(x=>x.product_id));
  const originalMovements=pharmacyProducts.size?await tx.query<{
    invoice_line_id:string;count:string
  }>(`SELECT invoice_line_id,COUNT(*)::text AS count FROM stock_movements
      WHERE shop_id=$1 AND kind='SALE'
        AND invoice_line_id=ANY($2::uuid[])
        AND product_id=ANY($3::uuid[])
      GROUP BY invoice_line_id`,
    [shopId,items.map(x=>x.invoiceLineId),[...pharmacyProducts]]):{rows:[]};
  const originalCount=new Map(originalMovements.rows.map(x=>[x.invoice_line_id,Number(x.count)]));
  for(const item of [...items].sort((a,b)=>
    (byId.get(a.invoiceLineId)?.product_id??'').localeCompare(byId.get(b.invoiceLineId)?.product_id??'')
    ||a.invoiceLineId.localeCompare(b.invoiceLineId))){
    const line=byId.get(item.invoiceLineId);
    if(!line||!line.requires_delivery)
      error('RETURN_LINE_NOT_FOUND','পণ্যটি এই দোকানের ডেলিভারিযোগ্য লাইনে নেই',422);
    const count=qtyMilli(item.quantity),received=qtyMilli(item.receivedQuantity),
      unhanded=qtyMilli(item.unhandedQuantity);
    const old=prior.get(line.id);
    const previousReturned=qtyMilli(old?.returned??'0'),
      previousUnhanded=qtyMilli(old?.unhanded??'0'),
      previousReceived=qtyMilli(old?.received??'0');
    const original=qtyMilli(line.quantity),delivered=qtyMilli(line.delivered_quantity);
    if(handed.get(line.id)!==delivered&&!(handed.get(line.id)===undefined&&delivered===0n))
      error('DELIVERY_HISTORY_MISMATCH','হস্তান্তরের মূল হিসাব মেলেনি');
    if(!count||count!==received+unhanded||previousReturned+count>original||
      unhanded+previousUnhanded+delivered>original||
      received+previousReceived>delivered)
      error('OVER_RETURN','অর্ডারে অবশিষ্ট পরিমাণের চেয়ে বেশি ফেরত',409);
    if(received>0n&&!item.inspected)
      error('INSPECTION_REQUIRED','প্রকৃত ফেরতের inspection নিশ্চিত করুন');
    const isPharmacy=Boolean(line.product_id&&pharmacyProducts.has(line.product_id));
    if(isPharmacy&&received>0n){
      // In a pharmacy return, restockable means physically received into
      // custody. The 094 trigger always quarantines it, never saleable.
      if(!item.restockable)
        error('PHARMACY_RETURN_CUSTODY_REQUIRED',
          'ফেরত ওষুধকে quarantine custody-তে নিতে হবে; সরাসরি বিক্রয়যোগ্য নয়',422);
      if((originalCount.get(line.id)??0)!==1&&!item.originalSaleMovementId)
        error('PHARMACY_EXACT_HANDOVER_REQUIRED',
          'একাধিক হ্যান্ডওভারের মধ্যে কোন SALE থেকে ওষুধ ফেরত এসেছে তা নির্বাচন করুন',422);
    }else if(item.originalSaleMovementId||item.originalBatchSaleEventId){
      error('PHARMACY_ORIGINAL_SOURCE_NOT_APPLICABLE',
        'এই ফেরত লাইনে Pharmacy original SALE সূত্র দেওয়া যাবে না',422);
    }
    const soldPieces=soldById.get(line.id)??0;
    const existingReserved=numericPieces(line.reserved_pieces,'line reserved');
    let release=0,restore=0;
    if(existingReserved){
      if(!line.product_id)error('STOCK_INTEGRITY','রিজার্ভ লাইনে পণ্য নেই');
      release=unhanded>0n?canonicalSellingBaseUnits(item.unhandedQuantity,products.get(line.product_id!)!.unit_code,line.selling_factor,line.selling_unit_id):0;
      if(release>existingReserved)
        error('OVER_RETURN','রিজার্ভ পণ্যের চেয়ে বেশি ফেরত',409);
    }
    if(item.restockable){
      if(received===0n||!line.product_id||soldPieces===0)
        error('PHYSICAL_RESTOCK_UNSUPPORTED','বিক্রিত স্টক ও প্রকৃত ফেরতের প্রমাণ নেই');
      restore=canonicalSellingBaseUnits(item.receivedQuantity,products.get(line.product_id)!.unit_code,line.selling_factor,line.selling_unit_id);
    }
    let originalSaleMovementId=item.originalSaleMovementId;
    if(isPharmacy&&restore>0){
      const origins=await tx.query<{id:string;movement_id:string;remaining:string}>(
        `SELECT e.id,e.stock_movement_id AS movement_id,
           (e.pieces-COALESCE((SELECT SUM(r.pieces) FROM pharmacy_batch_events r
             WHERE r.shop_id=e.shop_id AND r.original_sale_event_id=e.id),0))::text AS remaining
         FROM pharmacy_batch_events e JOIN stock_movements m
           ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
         WHERE e.shop_id=$1 AND e.product_id=$2 AND m.invoice_line_id=$3
           AND e.kind='SALE' AND m.kind='SALE'
           AND ($4::uuid IS NULL OR m.id=$4) ORDER BY e.id`,
        [shopId,line.product_id,line.id,item.originalSaleMovementId??null]);
      if(origins.rows.some(o=>BigInt(o.remaining)<0n))error('PHARMACY_RETURN_HISTORY_DRIFT','মূল ব্যাচের ফেরতের হিসাব অসঙ্গত',409);
      const available=origins.rows.filter(o=>BigInt(o.remaining)>0n);
      if(item.originalBatchSaleEventId){
        const target=available.find(o=>o.id===item.originalBatchSaleEventId);
        if(!target||BigInt(target.remaining)<BigInt(restore))error('PHARMACY_BATCH_RETURN_SOURCE_INVALID','সঠিক মূল ব্যাচ ও পরিমাণ নির্বাচন করুন',409);
        originalSaleMovementId=target!.movement_id;
        const installed=await tx.query<{ready:boolean}>(`SELECT EXISTS(SELECT 1 FROM pg_attribute
          WHERE attrelid='public.stock_movements'::regclass AND attname='pharmacy_original_batch_sale_event_id'
            AND NOT attisdropped) AS ready`);
        if(!installed.rows[0]?.ready)error('PHARMACY_EXACT_BATCH_MIGRATION_REQUIRED','মূল ব্যাচ ফেরত মাইগ্রেশন প্রয়োজন',503);
      }else{
        // Legacy clients may return an entire original handover or an unambiguous single remaining batch.
        const capacity=available.reduce((sum,o)=>sum+BigInt(o.remaining),0n);
        if(!available.length||new Set(available.map(o=>o.movement_id)).size!==1||
           BigInt(restore)>capacity||(available.length>1&&BigInt(restore)!==capacity))
          error('PHARMACY_EXACT_BATCH_REQUIRED','একাধিক মূল ব্যাচ থেকে সঠিক ব্যাচ নির্বাচন করুন',409);
        originalSaleMovementId=available[0].movement_id;
      }
    }
    if(soldPieces>0&&soldPieces!==canonicalSellingBaseUnits(line.delivered_quantity,products.get(line.product_id!)!.unit_code,line.selling_factor,line.selling_unit_id))
      error('STOCK_HISTORY_MISMATCH','বিক্রিত পণ্যের মূল পরিমাণ মেলেনি');
    if(soldPieces>0&&previousReceived+received>0n&&BigInt(canonicalSellingBaseUnits(asQty(previousReceived+received),products.get(line.product_id!)!.unit_code,line.selling_factor,line.selling_unit_id))>BigInt(soldPieces))
      error('OVER_RESTOCK','বিক্রিত স্টকের চেয়ে বেশি ফেরত',409);
    if((release||restore)&&!line.product_id)
      error('STOCK_INTEGRITY','স্টক পণ্যের পরিচয় নেই');
    if(release||restore){
      const product=products.get(line.product_id!)!;
      const oldStock=balance(product);
      if(release>oldStock.reservedPieces||
        oldStock.physicalPieces+restore>MAX_PIECES)
        error('STOCK_OVERFLOW','স্টক ফেরতের নিরাপদ সীমা অতিক্রম করেছে');
      const changed=await tx.query(
        `UPDATE catalog_products
         SET reserved_pieces=reserved_pieces-$3,stock_on_hand=stock_on_hand+$4,updated_at=now()
         WHERE shop_id=$1 AND id=$2 AND reserved_pieces >= $3
           AND stock_on_hand+$4 <= $5 RETURNING id`,
        [shopId,line.product_id,release,restore,MAX_PIECES]);
      if(changed.rowCount!==1)error('STOCK_CONCURRENT_CHANGE','স্টক অন্য অনুরোধে পরিবর্তিত হয়েছে');
      product.reserved_pieces=String(oldStock.reservedPieces-release);
      product.stock_on_hand=String(oldStock.physicalPieces+restore);
    }
    if(release){
      const changed=await tx.query(
        `UPDATE invoice_lines SET reserved_pieces=reserved_pieces-$4
         WHERE shop_id=$1 AND invoice_id=$2 AND id=$3
           AND reserved_pieces >= $4 RETURNING id`,
        [shopId,invoiceId,line.id,release]);
      if(changed.rowCount!==1)error('STOCK_CONCURRENT_CHANGE','লাইন রিজার্ভ অন্য অনুরোধে বদলেছে');
    }
    await tx.query(
      `INSERT INTO invoice_order_partial_return_lines
       (shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,unhanded_quantity,
        received_quantity,released_pieces,restocked_pieces,credit_minor,inspected,restockable)
       VALUES($1,$2,$3,$4,$5::numeric,$6::numeric,$7::numeric,$8,$9,$10,$11,$12)`,
      [shopId,eventId,invoiceId,line.id,item.quantity,item.unhandedQuantity,
        item.receivedQuantity,release,restore,item.creditMinor,item.inspected,item.restockable]);
    if(restore){
      const product=products.get(line.product_id!)!;
      const after=numericPieces(product.stock_on_hand,'physical');
      await tx.query(
        `INSERT INTO stock_movements
         (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,
          reason,invoice_line_id,order_partial_return_id,pharmacy_original_sale_movement_id${item.originalBatchSaleEventId?',pharmacy_original_batch_sale_event_id':''})
         VALUES($1,$2,$3,'RETURN',$4,$5,$6,$7,$8,$9,$10${item.originalBatchSaleEventId?',$11':''})`,
        [shopId,line.product_id,actorId,restore,after-restore,after,
          'Partial return: physically received, inspected and restockable',line.id,eventId,
           originalSaleMovementId??null,...(item.originalBatchSaleEventId?[item.originalBatchSaleEventId]:[])]);
    }
    effects.push({invoiceLineId:line.id,releasedPieces:release,restockedPieces:restore,
      returnedQuantity:item.quantity,receivedQuantity:item.receivedQuantity,creditMinor:item.creditMinor});
  }
  return {effects,releasedByProduct:effects.filter(x=>x.releasedPieces).map(x=>({
      invoiceLineId:x.invoiceLineId,pieces:x.releasedPieces
    })),
    restockedByProduct:effects.filter(x=>x.restockedPieces).map(x=>({
      invoiceLineId:x.invoiceLineId,pieces:x.restockedPieces
    }))};
}

/** Replacement hook for legacy applySaleStock: barcodes and legacy SALE/VOID stay unchanged. */
export async function applyReservationAwareImmediateSale(
  tx:OrderStockTransaction,shopId:string,actorId:string,lines:ImmediateStockLine[]
):Promise<void>{
  const products=await lockProducts(tx,shopId,lines.flatMap(l=>l.productId?[l.productId]:[]));
  const aggregated=new Map<string,number>();
  for(const line of lines){
    if(!line.productId)continue;
    const p=products.get(line.productId)!;
    if(!p.active)error('PRODUCT_DISABLED','পণ্যটি বন্ধ আছে',422);
    if(line.description!==p.name)error('PRODUCT_IDENTITY_MISMATCH','পণ্যের নাম পরিবর্তিত হয়েছে',422);
    if(!p.track_stock)continue;
    const qty=canonicalSellingBaseUnits(line.quantity,p.unit_code,line.sellingFactor,line.sellingUnitId);
    aggregated.set(p.id,(aggregated.get(p.id)??0)+qty);
  }
  for(const [id,qty] of aggregated){
    if(!Number.isSafeInteger(qty)||qty>balance(products.get(id)!).availablePieces)
      error('INSUFFICIENT_STOCK',`রিজার্ভ বাদে পর্যাপ্ত পণ্য নেই: ${products.get(id)!.name} — বিক্রয়যোগ্য ${balance(products.get(id)!).availablePieces} পিস`);
  }
  for(const line of lines){
    if(!line.productId)continue;
    const p=products.get(line.productId)!;
    if(!p.track_stock)continue;
    const qty=canonicalSellingBaseUnits(line.quantity,p.unit_code,line.sellingFactor,line.sellingUnitId),b=balance(p);
    const changed=await tx.query(
      '/*order-stock:legacy-sale*/ UPDATE catalog_products SET stock_on_hand=stock_on_hand-$3,updated_at=now() WHERE shop_id=$1 AND id=$2 AND stock_on_hand-reserved_pieces >= $3 RETURNING id',
      [shopId,p.id,qty]
    );
    if(changed.rowCount!==1)error('INSUFFICIENT_STOCK','স্টক ইতিমধ্যে বিক্রি হয়েছে');
    await recordSaleStock(tx,shopId,actorId,p.id,qty,b.physicalPieces,b.physicalPieces-qty,line.invoiceLineId);
    p.stock_on_hand=String(b.physicalPieces-qty);
  }
}
