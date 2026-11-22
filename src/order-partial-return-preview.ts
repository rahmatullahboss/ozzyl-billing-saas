import type {z} from 'zod';
import type {ShopActor} from './auth.js';
import type {partialReturnPreviewInput} from './order-delivery-schema.js';
import {orderFail,type OrderTx} from './order-delivery-repository.js';
import {MAX_PIECES} from './stock.js';
import {type UnitCode} from '../shared/quantity-units.js';
import {canonicalSellingBaseUnits} from './selling-unit-stock.js';
import {mixedPackRestockBase,type OriginalReturnPack} from '../shared/tracked-mixed-pack-return.js';

type Draft=z.infer<typeof partialReturnPreviewInput>;
const MAX=BigInt(Number.MAX_SAFE_INTEGER);
const money=(v:bigint)=>{
  if(v<0n||v>MAX)orderFail('AMOUNT_OVERFLOW','টাকার হিসাব নিরাপদ সীমার বাইরে',422);
  return Number(v);
};
function mills(v:string):bigint{
  if(!/^(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,3})?$/.test(v))
    orderFail('INVALID_RETURN_QUANTITY','পণ্যের পরিমাণ অবৈধ',422);
  const [a,b='']=v.split('.');
  return BigInt(a)*1000n+BigInt(b.padEnd(3,'0'));
}
const asQty=(n:bigint)=>String(n/1000n)+(n%1000n?'.'+String(n%1000n).padStart(3,'0').replace(/0+$/,''):'');
const safeStock=(v:unknown):number=>{
  const x=Number(v);
  if(!Number.isSafeInteger(x)||x<0||x>MAX_PIECES)
    orderFail('STOCK_INTEGRITY','স্টকের পরিমাণ মিলছে না',409);
  return x;
};

/** Strictly READ ONLY. The financial credit algorithm matches the locked
 * PARTIAL_ITEMS poster; the posting request still revalidates under locks.
 * Never creates an event, refund, stock movement, audit row or idempotency key.
 */
export async function previewPartialTrackedReturn(tx:OrderTx,actor:ShopActor,id:string,draft:Draft){
  const shop=actor.shopId;
  // A read-only RR transaction cannot SELECT ... FOR SHARE. Recheck membership
  // and subscription without row locks, then let posting recheck under locks.
  const auth=await tx.query(
    `SELECT m.role,m.active,s.active_until,s.subscription_mode,s.subscription_disabled_at
     FROM shops s JOIN memberships m ON m.shop_id=s.id
     WHERE s.id=$1 AND m.user_id=$2 AND m.invite_revoked_at IS NULL`,
    [shop,actor.id]);
  const a=auth.rows[0];
  if(!a||a.role!=='OWNER'||!a.active)
    orderFail('FORBIDDEN','এই দোকানে অনুমতি নেই',403);
  if(a.subscription_disabled_at||
     (a.subscription_mode!=='ONGOING'&&new Date(a.active_until).getTime()<=Date.now()))
    orderFail('SUBSCRIPTION_EXPIRED','সাবস্ক্রিপশন সক্রিয় নেই',403);

  const result=await tx.query(
    `SELECT id,status,tracked_order,total_minor::text,paid_minor::text,
       discount_minor::text,updated_at
     FROM invoices WHERE shop_id=$1 AND id=$2`,[shop,id]);
  const inv=result.rows[0];
  if(!inv?.tracked_order)orderFail('NOT_FOUND','অর্ডার পাওয়া যায়নি',404);
  if(inv.status!=='POSTED')orderFail('ORDER_CLOSED','বন্ধ অর্ডার ফেরতযোগ্য নয়',409);
  const total=BigInt(inv.total_minor),paid=BigInt(inv.paid_minor);
  if(total<=0n||paid<0n||paid>total||total>MAX)
    orderFail('INVALID_FINANCIAL_HISTORY','মেমোর মূল আর্থিক তথ্য মেলেনি');

  const rows=await tx.query(
    `SELECT id,line_no,product_id,quantity::text,total_minor::text,
       delivered_quantity::text,reserved_pieces::text,requires_delivery,
       COALESCE(to_jsonb(invoice_lines)->>'selling_factor',to_jsonb(invoice_lines)->>'bundle_base_factor') AS selling_factor,
       to_jsonb(invoice_lines)->>'selling_unit_id' AS selling_unit_id
     FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY line_no,id`,
    [shop,id]);
  const lines=rows.rows;
  if(!lines.length||lines.some(l=>!l.requires_delivery))
    orderFail('SERVICE_RETURN_UNSUPPORTED','সার্ভিস বা খালি মেমো ফেরতযোগ্য নয়');
  const gross=lines.reduce((sum,l)=>sum+BigInt(l.total_minor),0n);
  if(gross<=0n||gross-BigInt(inv.discount_minor)!==total)
    orderFail('RETURN_HISTORY_MISMATCH','মূল লাইন ও ডিসকাউন্ট মেলেনি');

  const allocated=new Map<string,bigint>();
  let totalAllocated=0n;
  lines.forEach((l,i)=>{
    const value=i===lines.length-1?total-totalAllocated:BigInt(l.total_minor)*total/gross;
    if(value<0n)orderFail('RETURN_HISTORY_MISMATCH','ডিসকাউন্টের ভাগ অবৈধ');
    allocated.set(l.id,value);totalAllocated+=value;
  });
  if(totalAllocated!==total)orderFail('RETURN_HISTORY_MISMATCH','মোট credit হিসাব মেলেনি');

  const past=await tx.query(
    `SELECT invoice_line_id,COALESCE(SUM(quantity),0)::text qty,
       COALESCE(SUM(credit_minor),0)::text credit,
       COALESCE(SUM(unhanded_quantity),0)::text unhanded,
       COALESCE(SUM(received_quantity),0)::text received
     FROM invoice_order_partial_return_lines
     WHERE shop_id=$1 AND invoice_id=$2 GROUP BY invoice_line_id`,[shop,id]);
  const previous=new Map(past.rows.map(x=>[x.invoice_line_id,x]));
  const funds=await tx.query(
    `SELECT
       (SELECT COALESCE(SUM(amount_minor),0)::text FROM invoice_payments
        WHERE shop_id=$1 AND invoice_id=$2) AS collected,
       (SELECT COALESCE(SUM(credit_minor),0)::text FROM invoice_order_partial_returns
        WHERE shop_id=$1 AND invoice_id=$2) AS previous_credit,
       (SELECT COALESCE(SUM(amount_minor),0)::text FROM refund_records
        WHERE shop_id=$1 AND invoice_id=$2) AS previous_refund,
       EXISTS(SELECT 1 FROM invoice_order_returns
        WHERE shop_id=$1 AND invoice_id=$2) AS full_returned,
       EXISTS(SELECT 1 FROM refund_records
        WHERE shop_id=$1 AND invoice_id=$2 AND partial_return_id IS NULL) AS legacy_refund`,
    [shop,id]);
  const f=funds.rows[0];
  const oldCredit=BigInt(f.previous_credit),oldRefund=BigInt(f.previous_refund);
  if(f.full_returned||f.legacy_refund||BigInt(f.collected)!==paid||
      oldCredit<0n||oldCredit>total||oldRefund<0n||oldRefund>paid)
    orderFail('RETURN_HISTORY_MISMATCH','পূর্বের জমা/ফেরতের হিসাব মেলেনি');

  const lineIds=lines.map(l=>l.id);
  const handovers=await tx.query(
    `SELECT invoice_line_id,COALESCE(SUM(quantity),0)::text AS qty
     FROM invoice_handover_lines WHERE shop_id=$1 AND invoice_id=$2
     GROUP BY invoice_line_id`,[shop,id]);
  const handed=new Map<string,bigint>(handovers.rows.map(h=>[h.invoice_line_id,mills(h.qty)]));
  const sales=await tx.query(
    `SELECT invoice_line_id,product_id,(-SUM(delta_pieces))::text AS sold
     FROM stock_movements WHERE shop_id=$1 AND invoice_line_id=ANY($2::uuid[])
       AND kind='SALE' GROUP BY invoice_line_id,product_id`,[shop,lineIds]);
  const byId=new Map(lines.map(l=>[l.id,l]));
  const soldById=new Map<string,number>();
  for(const s of sales.rows){
    const line=byId.get(s.invoice_line_id);
    if(!line||line.product_id!==s.product_id||soldById.has(s.invoice_line_id))
      orderFail('STOCK_HISTORY_MISMATCH','আগের স্টক বিক্রয়ের পরিচয় অবৈধ');
    soldById.set(s.invoice_line_id,safeStock(s.sold));
  }

  const productIds=[...new Set(lines.map(l=>l.product_id).filter(Boolean))];
  const prs=productIds.length?await tx.query(
    `SELECT id,stock_on_hand::text,reserved_pieces::text,unit_code FROM catalog_products
     WHERE shop_id=$1 AND id=ANY($2::uuid[])`,[shop,productIds]):{rows:[]};
  const products=new Map<string,{physical:number;reserved:number;unitCode:UnitCode}>();
  for(const p of prs.rows){
    const physical=safeStock(p.stock_on_hand),reserved=safeStock(p.reserved_pieces);
    if(reserved>physical)orderFail('STOCK_INTEGRITY','রিজার্ভ স্টক মূল স্টকের বেশি');
    products.set(p.id,{physical,reserved,unitCode:p.unit_code});
  }

  const requested=new Map(draft.items.map(item=>[item.invoiceLineId,item]));
  if(requested.size!==draft.items.length||[...requested.keys()].some(k=>!byId.has(k)))
    orderFail('FOREIGN_RETURN_LINE','ফেরত পণ্যের লাইন অবৈধ',422);
  let credit=0n,allReturned=true;
  const effects:Array<{invoiceLineId:string;returnedQuantity:string;receivedQuantity:string;
    creditMinor:string;releasedPieces:number;restockedPieces:number}>=[];
  const changes=new Map<string,{release:number;restore:number}>();
  for(const line of lines){
    const old=previous.get(line.id);
    const prevQty=mills(old?.qty??'0'),prevCredit=BigInt(old?.credit??'0');
    const original=mills(line.quantity),delivered=mills(line.delivered_quantity);
    const prevUnhanded=mills(old?.unhanded??'0'),prevReceived=mills(old?.received??'0');
    const lineNet=allocated.get(line.id)!;
    if(original<=0n||prevQty>original||prevCredit!==lineNet*prevQty/original||
      (handed.get(line.id)??0n)!==delivered)
      orderFail('RETURN_HISTORY_MISMATCH','আগের return বা delivery ইতিহাস অবৈধ');
    const sold=soldById.get(line.id)??0;
    if(sold>0&&sold!==canonicalSellingBaseUnits(line.delivered_quantity,products.get(line.product_id!)!.unitCode,line.selling_factor,line.selling_unit_id))
      orderFail('STOCK_HISTORY_MISMATCH','স্টক বিক্রয় ও ডেলিভারি মেলেনি');
    const selected=requested.get(line.id);
    if(!selected){
      if(prevQty<original)allReturned=false;
      continue;
    }
    const qty=mills(selected.quantity),received=mills(selected.receivedQuantity),unhanded=qty-received;
    if(qty<=0n||received>qty||prevQty+qty>original||
       unhanded+prevUnhanded+delivered>original||
       received+prevReceived>delivered)
      orderFail('OVER_RETURN','ফেরত পণ্যের পরিমাণ বেশি',409);
    if(received>0n&&!selected.inspected)
      orderFail('INSPECTION_REQUIRED','পণ্য হাতে পেয়ে পরীক্ষা করুন',422);
    const next=lineNet*(prevQty+qty)/original;
    const part=next-prevCredit;credit+=part;
    if(prevQty+qty<original)allReturned=false;
    const reserved=safeStock(line.reserved_pieces);
    const release=reserved&&unhanded>0n?canonicalSellingBaseUnits(asQty(unhanded),products.get(line.product_id!)!.unitCode,line.selling_factor,line.selling_unit_id):0;
    if(release>reserved)
      orderFail('OVER_RETURN','রিজার্ভ স্টকের চেয়ে বেশি ফেরত',409);
    let restore=0;
    if(selected.restockable){
      if(received===0n||!line.product_id||sold===0)
        orderFail('PHYSICAL_RESTOCK_UNSUPPORTED','বিক্রিত স্টক বা inspection প্রমাণ নেই');
      restore=canonicalSellingBaseUnits(asQty(received),products.get(line.product_id)!.unitCode,line.selling_factor,line.selling_unit_id);
      if(selected.damagedPackSerialNumbers?.length){
        const ready=(await tx.query<{ready:boolean}>("SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.invoice_order_partial_return_lines'::regclass AND attname='damaged_unit_ids' AND NOT attisdropped) AS ready")).rows[0]?.ready;
        if(!ready)orderFail('G16_PARTIAL_MIXED_PACK_SCHEMA_PENDING','Mixed condition return unavailable',409);
        const groups=await tx.query<OriginalReturnPack>(`SELECT g.container_id AS "physicalId",g.selling_factor::int AS factor,g.serial_keys AS "serialKeys"
          FROM electronics_serial_pack_invoice_groups g JOIN electronics_serial_pack_containers c ON c.shop_id=g.shop_id AND c.id=g.container_id
          WHERE g.shop_id=$1 AND g.invoice_line_id=$2 AND g.container_id=ANY($3::uuid[]) AND g.source_kind='RESERVE'
          AND c.state='SEALED' AND c.parent_carton_id IS NULL AND g.selling_factor=(SELECT selling_factor FROM invoice_lines WHERE shop_id=$1 AND id=$2)
          AND g.selling_factor=(SELECT count(*) FROM electronics_serial_units u JOIN electronics_serial_pack_memberships m
           ON m.shop_id=u.shop_id AND m.unit_id=u.id AND m.product_id=u.product_id AND m.receipt_line_id=u.receipt_line_id
           WHERE u.shop_id=g.shop_id AND u.id=ANY(g.unit_ids) AND u.invoice_line_id=g.invoice_line_id AND u.state='DELIVERED'
           AND u.custody_phase IN('ORIGIN','AT_LOCATION') AND coalesce(u.custody_location_id,m.location_id)=g.location_id AND m.location_id=g.location_id AND m.box_id=ANY(g.box_ids))`,[shop,line.id,selected.physicalPackIds??[]]);
        const actual=mixedPackRestockBase({receivedQuantity:selected.receivedQuantity,sellingFactor:line.selling_factor,physicalPackIds:selected.physicalPackIds,damagedPackSerialNumbers:selected.damagedPackSerialNumbers,intactSealsInspected:selected.intactSealsInspected,groups:groups.rows});
        if(actual===null||actual>=restore)orderFail('SERIAL_PARTIAL_MIXED_PARTITION_INVALID','Exact original damaged and intact groups required',409);
        restore=actual;
      }
    }
    if(sold>0&&(prevReceived+received)>0n&&BigInt(canonicalSellingBaseUnits(asQty(prevReceived+received),products.get(line.product_id!)!.unitCode,line.selling_factor,line.selling_unit_id))>BigInt(sold))
      orderFail('OVER_RESTOCK','মূল বিক্রয়ের চেয়ে বেশি ফেরত');
    if(release||restore){
      if(!line.product_id||!products.has(line.product_id))
        orderFail('STOCK_INTEGRITY','পণ্যের স্টক পাওয়া যায়নি');
      const oldValue=changes.get(line.product_id)??{release:0,restore:0};
      changes.set(line.product_id,{release:oldValue.release+release,restore:oldValue.restore+restore});
    }
    effects.push({invoiceLineId:line.id,returnedQuantity:selected.quantity,
      receivedQuantity:selected.receivedQuantity,creditMinor:part.toString(),
      releasedPieces:release,restockedPieces:restore});
  }
  for(const [id,delta] of changes){
    const p=products.get(id)!;
    if(delta.release>p.reserved||p.physical+delta.restore>MAX_PIECES)
      orderFail('STOCK_OVERFLOW','স্টক পরিমাণ নিরাপদ নয়');
  }
  if(credit<=0n||credit>total-oldCredit)
    orderFail('RETURN_CREDIT_INVALID','ফেরত পণ্যের credit সঠিক নয়',409);
  const refund=BigInt(draft.refundAmountMinor);
  if(refund>credit||refund>paid-oldRefund)
    orderFail('OVER_REFUND','আসলে নেওয়া টাকার বেশি ফেরত নয়');
  const adjusted=total-oldCredit-credit,netReceived=paid-oldRefund-refund;
  if(netReceived<0n||adjusted<netReceived)
    orderFail('NEGATIVE_DUE','credit-এর তুলনায় টাকা ফেরত কম; সমন্বয় করুন');
  if(allReturned&&(adjusted!==0n||netReceived!==0n))
    orderFail('RETURN_HISTORY_MISMATCH','সব পণ্য ফেরত হলে বাকি টাকা রাখা যায় না');
  return {
    scope:'PARTIAL_ITEMS' as const,invoiceId:id,
    orderUpdatedAt:new Date(inv.updated_at).toISOString(),verified:true as const,
    quotedAt:new Date().toISOString(),expectedCreditBeforeMinor:money(oldCredit),
    expectedCreditMinor:money(credit),refundAmountMinor:money(refund),
    cumulativeCreditMinor:money(oldCredit+credit),cumulativeRefundMinor:money(oldRefund+refund),
    adjustedTotalMinor:money(adjusted),netReceivedMinor:money(netReceived),dueMinor:money(adjusted-netReceived),
    allReturned,items:draft.items,effects
  };
}
