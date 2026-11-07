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
import {MAX_PIECES,piecesFromQuantity,StockError} from './stock.js';
import {recordSaleStock} from './stock-repository.js';
import type {
  OrderStockTransaction,OrderStockBalance,ReservationResult,HandoverResult,
  CancellationStockResult,ImmediateStockLine,TrackedHandoverItem
} from './order-stock-types.js';

type InvoiceRow={id:string;status:string;tracked_order:boolean;paid_minor:string;delivery_stage:string|null};
type LineRow={
  id:string;product_id:string|null;description:string;quantity:string;
  delivered_quantity:string;reserved_pieces:string;requires_delivery:boolean
};
type ProductRow={
  id:string;name:string;active:boolean;track_stock:boolean;
  stock_on_hand:string;reserved_pieces:string
};
type RecordedHandoverLine={id:string;invoice_line_id:string;quantity:string};

function error(code:string,message:string,status=409):never{throw new StockError(code,message,status);}
function pieces(value:string):number{
  return piecesFromQuantity(value);
}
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
    '/*order-stock:lines*/ SELECT id,product_id,description,quantity::text,delivered_quantity::text,reserved_pieces::text,requires_delivery FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY id',
    [shopId,invoiceId]
  );
  return r.rows;
}
async function lockProducts(tx:OrderStockTransaction,shopId:string,ids:string[]):Promise<Map<string,ProductRow>>{
  const products=new Map<string,ProductRow>();
  for(const id of sortedUnique(ids)){
    const r=await tx.query<ProductRow>(
      '/*order-stock:product*/ SELECT id,name,active,track_stock,stock_on_hand::text,reserved_pieces::text FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',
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
  tx:OrderStockTransaction,shopId:string,invoiceId:string
):Promise<ReservationResult>{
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
    const count=pieces(line.quantity);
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
  items:TrackedHandoverItem[],actorId:string
):Promise<HandoverResult>{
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
  for(const [id,q] of requested){
    const line=byId.get(id);
    if(!line||!line.requires_delivery)error('DELIVERY_LINE_NOT_FOUND','এই পণ্য ডেলিভারি উপযোগী নয়',422);
    if(q.units+qtyMilli(line.delivered_quantity)>qtyMilli(line.quantity))
      error('OVER_DELIVERY','বিলের চেয়ে বেশি পণ্য দেওয়া যাবে না');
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
      stockPieces=pieces(req.quantity);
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
  tx:OrderStockTransaction,shopId:string,invoiceId:string
):Promise<CancellationStockResult>{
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
    const qty=pieces(line.quantity);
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
    const qty=pieces(line.quantity),b=balance(p);
    const changed=await tx.query(
      '/*order-stock:legacy-sale*/ UPDATE catalog_products SET stock_on_hand=stock_on_hand-$3,updated_at=now() WHERE shop_id=$1 AND id=$2 AND stock_on_hand-reserved_pieces >= $3 RETURNING id',
      [shopId,p.id,qty]
    );
    if(changed.rowCount!==1)error('INSUFFICIENT_STOCK','স্টক ইতিমধ্যে বিক্রি হয়েছে');
    await recordSaleStock(tx,shopId,actorId,p.id,qty,b.physicalPieces,b.physicalPieces-qty,line.invoiceLineId);
    p.stock_on_hand=String(b.physicalPieces-qty);
  }
}
