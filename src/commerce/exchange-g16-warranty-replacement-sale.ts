/**
 * ORIGINAL G16 replacement serial writer, inside the approved warranty
 * exchange's single open transaction. Reuses canonical createOrder,
 * reservation, handover, serial/GRN and warranty writers; no clone/ledger.
 *
 * NOT a route and NOT an independently committable exchange. This call must
 * follow the protected ORIGINAL physical return in the SAME shop-scoped tx;
 * the unadmitted deferred original return fence rejects incomplete commit.
 */
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import type {OrderPaymentMethod} from '../../shared/order-delivery-contract.js';
import {createOrder,collectOrder} from '../order-delivery-repository.js';
import {reserveTrackedOrderStock,handoverTrackedOrderStock,
  releaseUnpaidUndeliveredOrderStock} from '../order-stock-engine.js';
import type {lockG16WarrantyProtectedSourcesTx} from './exchange-g16-warranty-preflight.js';
import type {writeOriginalApprovedWarrantyNonstockTx}
  from './exchange-g16-warranty-original-return.js';

export class G16WarrantyReplacementSaleError extends Error{
  readonly statusCode=409;
  constructor(readonly code:string){super(code);}
}
const deny=(code:string):never=>{throw new G16WarrantyReplacementSaleError(code);};
type Sources=Awaited<ReturnType<typeof lockG16WarrantyProtectedSourcesTx>>;
type Return=Awaited<ReturnType<typeof writeOriginalApprovedWarrantyNonstockTx>>;

export async function writeG16WarrantyReplacementDeliveredTx(
 tx:PoolClient,actor:ShopActor,sessionHash:string|null,
 sources:Sources,physicalReturn:Return
){
 if(actor.role!=='OWNER'||!sessionHash||sessionHash.length<16||
    sources.originalProtectedLocationRowsLocked!==true||
    sources.postingAllowed!==false||
    physicalReturn.physicalStepExecutedInOpenTransaction!==true||
    physicalReturn.postingAllowed!==false||
    physicalReturn.commitCertified!==false||
    physicalReturn.returnId.length===0||
    physicalReturn.claimId!==sources.claimId||
    physicalReturn.originalInvoiceId!==sources.originalInvoiceId||
    physicalReturn.originalUnitId!==sources.originalSerialUnitId||
    sources.coveragePolicy!=='NEW_SALE_TERMS')
    deny('G16_WARRANTY_REPLACEMENT_ORIGINAL_EVIDENCE_REQUIRED');
 const matched=await tx.query<{ready:boolean}>(`
   SELECT EXISTS(SELECT 1 FROM invoice_order_partial_returns r
     JOIN electronics_serial_partial_return_units x
       ON x.shop_id=r.shop_id AND x.partial_return_id=r.id
     JOIN electronics_serial_units u ON u.shop_id=x.shop_id AND u.id=x.unit_id
     WHERE r.shop_id=$1 AND r.id=$2 AND r.invoice_id=$3
       AND r.warranty_exchange_claim_id=$4 AND r.actor_user_id=$5
       AND r.refund_minor=$7::bigint AND x.unit_id=$6 AND x.action='RECEIVED'
       AND (r.refund_minor=0 OR EXISTS(SELECT 1 FROM refund_records f
         WHERE f.shop_id=r.shop_id AND f.invoice_id=r.invoice_id
           AND f.partial_return_id=r.id AND f.method='EXCHANGE_CREDIT'
           AND f.amount_minor BETWEEN 1 AND r.refund_minor
            AND (f.amount_minor=r.refund_minor OR EXISTS(
              SELECT 1 FROM refund_records cash WHERE cash.shop_id=r.shop_id
                AND cash.invoice_id=r.invoice_id AND cash.partial_return_id=r.id
                AND cash.method='CASH' AND cash.amount_minor=r.refund_minor-f.amount_minor
                AND cash.actor_user_id=r.actor_user_id
                AND cash.xmin::text=pg_current_xact_id()::text))
           AND f.xmin::text=pg_current_xact_id()::text))
       AND u.state='RETURN_NONSTOCK'
       AND r.xmin::text=pg_current_xact_id()::text
       AND x.xmin::text=pg_current_xact_id()::text) AS ready`,[
    actor.shopId,physicalReturn.returnId,sources.originalInvoiceId,
    sources.claimId,actor.id,sources.originalSerialUnitId,
    sources.financialPosition.refundablePaidBackingMinor
 ]);
 if(matched.rows[0]?.ready!==true)
   deny('G16_WARRANTY_REPLACEMENT_FRESH_RETURN_MISSING');
 const money=sources.financialPosition.replacementTotalMinor;
 if(!/^[1-9][0-9]*$/.test(money)||BigInt(money)>1000000000000n)
   deny('G16_WARRANTY_REPLACEMENT_PRICE_UNSAFE');
 const original=await tx.query<{customer_name:string;customer_phone:string;
   customer_address:string|null}>(`
   SELECT customer_name,customer_phone,customer_address FROM invoices
   WHERE shop_id=$1 AND id=$2 AND status='POSTED' AND tracked_order`,
   [actor.shopId,sources.originalInvoiceId]);
 if(original.rowCount!==1||!original.rows[0].customer_name||
   !original.rows[0].customer_phone)
   deny('G16_WARRANTY_REPLACEMENT_ORIGINAL_CUSTOMER_MISSING');
 const prod=await tx.query<{name:string;unit_price_minor:string}>(`
   SELECT name,unit_price_minor::text FROM catalog_products
   WHERE shop_id=$1 AND id=$2 AND active AND track_stock AND unit_code='PCS'`,
   [actor.shopId,sources.replacementProductId]);
 if(prod.rowCount!==1||prod.rows[0].unit_price_minor!==money)
   deny('G16_WARRANTY_REPLACEMENT_PRICE_CHANGED');
 const made=await createOrder(tx,actor.shopId,actor.id,{
   sourceLocationId:sources.replacementSaleableLocationId,
   customer:{name:original.rows[0].customer_name,
     phone:original.rows[0].customer_phone,
     ...(original.rows[0].customer_address?{address:original.rows[0].customer_address}:{})},
   lines:[{description:prod.rows[0].name,quantity:'1',
     unitPriceMinor:Number(money),productId:sources.replacementProductId,
     requiresDelivery:true,serialNumbers:[sources.replacementSerialNumber]}],
   handoverMethod:'TAKE_NOW',initialPayments:[]
 },{reserveTrackedOrderStock,handoverTrackedOrderStock,
   releaseUnpaidUndeliveredOrderStock},actor,{actor,sessionHash:sessionHash!});
 const id=made.order.invoiceId;
 if(!id||id===sources.originalInvoiceId||
    made.order.totalMinor!==Number(money)||
    made.order.receivedMinor!==0)
   deny('G16_WARRANTY_REPLACEMENT_INVOICE_MISMATCH');
 const read=await tx.query<{id:string;invoice_line_id:string;
   delivered:boolean;new_warranty:boolean;new_event:boolean;source_location_id:string}>(`
   SELECT u.id,u.invoice_line_id,
      u.state='DELIVERED' AS delivered,
      EXISTS(SELECT 1 FROM electronics_serial_warranties w
        WHERE w.shop_id=u.shop_id AND w.unit_id=u.id AND
          w.invoice_line_id=u.invoice_line_id AND w.started_at IS NOT NULL
          AND w.xmin::text=pg_current_xact_id()::text) AS new_warranty,
      EXISTS(SELECT 1 FROM electronics_serial_events e
        WHERE e.shop_id=u.shop_id AND e.unit_id=u.id
          AND e.invoice_line_id=u.invoice_line_id AND e.event_type='DELIVERED'
          AND e.xmin::text=pg_current_xact_id()::text) AS new_event,
      l.source_location_id
    FROM electronics_serial_units u JOIN invoice_lines l
      ON l.shop_id=u.shop_id AND l.id=u.invoice_line_id
    WHERE u.shop_id=$1 AND u.id=$2 AND l.invoice_id=$3 AND
      u.product_id=$4`,[actor.shopId,sources.replacementSerialUnitId,id,
      sources.replacementProductId]);
 const r=read.rows[0];
 if(read.rowCount!==1||!r.delivered||!r.new_warranty||!r.new_event||
    r.source_location_id!==sources.replacementSaleableLocationId)
   deny('G16_WARRANTY_REPLACEMENT_ORIGINAL_DELIVERY_NOT_PROVEN');
 return Object.freeze({replacementInvoiceId:id,
   sourceLocationId:sources.replacementSaleableLocationId,
   replacementInvoiceLineId:r.invoice_line_id,
   replacementSerialUnitId:r.id,replacementTotalMinor:money,
   replacementDeliveredInOpenTransaction:true as const,
   newWarrantyIssuedInOpenTransaction:true as const,
   postingAllowed:false as const,commitCertified:false as const});
}

/**
 * Record a genuinely received external amount with the EXISTING original
 * retail `collectOrder` money writer; this never mints internal credit.
 * Manual bank/mobile means operator-recorded collection, not verified provider
 * settlement or bank transfer. CASH requires the original active drawer.
 */
export async function recordG16WarrantyReplacementCollectionTx(
 tx:PoolClient,actor:ShopActor,sessionHash:string|null,
 sources:Sources,replacement:Awaited<ReturnType<typeof writeG16WarrantyReplacementDeliveredTx>>,
 payment:Readonly<{
   amountMinor:string;
   method:OrderPaymentMethod;
   receivedOn:string;
   reference:string;
   branchId:string;
   cashShiftId?:string;
   ownerConfirmedActuallyReceived:true
 }>
){
 const amount=payment?.amountMinor;
 if(actor.role!=='OWNER'||!sessionHash||sessionHash.length<16||
   sources.originalProtectedLocationRowsLocked!==true||
   replacement.replacementDeliveredInOpenTransaction!==true||
   replacement.commitCertified!==false||
   replacement.postingAllowed!==false||sources.postingAllowed!==false||
   sources.replacementSaleableLocationId!==replacement.sourceLocationId||
   !payment||payment.ownerConfirmedActuallyReceived!==true||
   !/^[1-9][0-9]*$/.test(amount)||
   BigInt(amount)>1000000000000n||
   !['CASH','MANUAL_MOBILE','MANUAL_BANK'].includes(payment.method)||
   payment.branchId!==sources.issueBranchId||
   !/^\d{4}-\d\d-\d\d$/.test(payment.receivedOn)||
   payment.reference?.trim().length<8||payment.reference.length>160||
   (payment.method==='CASH'&&!payment.cashShiftId)||
   (payment.method!=='CASH'&&payment.cashShiftId))
   deny('G16_WARRANTY_REPLACEMENT_ORIGINAL_COLLECTION_REQUIRED');
 const id=replacement.replacementInvoiceId;
 const booked=await collectOrder(tx,actor.shopId,actor.id,id,{
    amountMinor:Number(amount),method:payment.method,
    receivedOn:payment.receivedOn,reference:payment.reference.trim(),
    branchId:payment.branchId,
    ...(payment.cashShiftId?{cashShiftId:payment.cashShiftId}:{})
 },{actor,sessionHash:sessionHash!});
 const saved=await tx.query<{id:string;amount_minor:string;
   collected_branch_id:string;method:string;received_by:string;reference:string}>(`
   SELECT id,amount_minor::text,collected_branch_id,method,received_by,reference
     FROM invoice_payments
     WHERE shop_id=$1 AND invoice_id=$2 AND id=$3
       AND xmin::text=pg_current_xact_id()::text`,
   [actor.shopId,id,booked.newPaymentId]);
 const receipt=saved.rows[0];
 if(saved.rowCount!==1||receipt.amount_minor!==amount||
   receipt.method!==payment.method||
   receipt.collected_branch_id!==payment.branchId||
   receipt.received_by!==actor.id||
   receipt.reference!==payment.reference.trim())
   deny('G16_WARRANTY_REPLACEMENT_COLLECTION_RECEIPT_MISMATCH');
 return Object.freeze({paymentId:receipt.id,replacementInvoiceId:id,
   amountMinor:amount,method:payment.method,
   originalCollectionRecordedInOpenTransaction:true as const,
   manualBankMobileProviderSettlementProven:false as const,
   postingAllowed:false as const,commitCertified:false as const});
}
