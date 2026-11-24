/**
 * G10 canonical writer adapter — provisional 079 only, NEVER auto-mounted.
 * No second invoice/refund/stock writer: use returnPartialTrackedOrder,
 * createOrder and the existing tracked stock engine in the SAME PoolClient.
 *
 * The internal "EXCHANGE_CREDIT" payment/refund method is NONCASH. It is
 * permitted only with A00-approved 079, a dedicated restricted exchange
 * executor login, all reporting classified correctly, and the feature OFF
 * until independent real-PG financial certification.
 *
 * V1 safe subset: original fully paid tracked order with one never-returned
 * physical line, full or partial quantity, replacement TOTAL >= credit.
 * Smaller replacements need a split cash refund + internal transfer that the
 * canonical return writer cannot yet express; fail closed instead of lying.
 */
import type {PoolClient} from 'pg';
import type {ShopActor} from '../auth.js';
import type {UnitCode} from '../../shared/quantity-units.js';
import {quantityToBaseUnits} from '../../shared/quantity-units.js';
import {readTaxPolicy,readInvoiceTaxSnapshot} from '../retail/tax-service.js';
import {g11CouponLedgerPresent} from '../g11-coupon-aware-financial-tx.js';
import {g10LocationAuthorityActive} from './exchange-g16-authority.js';
import {readG10SchemaReadiness,requireG10AllocationSchema,requireG10CashSplitSchema} from './exchange-schema-readiness.js';
import {returnPartialTrackedOrder} from '../order-partial-return-repository.js';
import {createOrder,recheckOrderActor,type OrderStockPort} from '../order-delivery-repository.js';
import {reserveTrackedOrderStock,handoverTrackedOrderStock,
  releaseUnpaidUndeliveredOrderStock} from '../order-stock-engine.js';
import {calculateLines} from '../money.js';
import {lockExchangeSerials,proveExchangeSerials,verifyHistoricalExchangeSerials,type LockedExchangeSerials} from './exchange-serial-evidence.js';
import type {OrderPaymentMethod} from '../../shared/order-delivery-contract.js';
import {verifyExchangeEmiReceiptTx} from './exchange-emi-receipt-proof.js';
import type {ExistingExchangeWriterPorts,AtomicExchangeRequest,
  LockedExchangeEvidence,ExchangeSettlement} from './exchange-atomic-workflow.js';

const MAX=BigInt(Number.MAX_SAFE_INTEGER);
const CREDIT='EXCHANGE_CREDIT' as OrderPaymentMethod; // provisional 079 DB-only method
const price=(raw:unknown):bigint=>{
  const value=String(raw);
  if(!/^(0|[1-9][0-9]*)$/.test(value)||BigInt(value)>MAX)
    throw new G10PortError('G10_MONETARY_EVIDENCE_INVALID');
  return BigInt(value);
};
const n=(v:bigint)=>{
  if(v<0n||v>MAX)throw new G10PortError('G10_AMOUNT_OUT_OF_RANGE');
  return Number(v);
};
const mills=(raw:string)=>{
  if(!/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/.test(raw))
    throw new G10PortError('G10_QUANTITY_INVALID');
  const [w,f='']=raw.split('.');
  return BigInt(w)*1000n+BigInt(f.padEnd(3,'0'));
};
const today=()=>new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
const decimalMills=(m:bigint)=>String(m/1000n)+(m%1000n===0n?'':'.'+String(m%1000n).padStart(3,'0').replace(/0+$/,''));
export class G10PortError extends Error{
  constructor(readonly code:string,readonly statusCode=409){super(code);}
}
type Original={
  id:string;status:string;tracked_order:boolean;total_minor:string;
  paid_minor:string;discount_minor:string;customer_name:string;
  customer_phone:string;customer_address:string|null;
};
type Line={
  id:string;product_id:string|null;quantity:string;
  delivered_quantity:string;unit_code:UnitCode;total_minor:string;
  requires_delivery:boolean;
};
type Product={
  id:string;name:string;active:boolean;track_stock:boolean;
  stock_on_hand:string;reserved_pieces:string;unit_code:UnitCode;
  unit_price_minor:string;
};
type Context={original:Original;line:Line;replacement:Product;credit:bigint;
  applied:bigint;physicalCashDue:bigint;previousCredit:bigint;expectedNet:bigint;
  shopId:string;collected:bigint;collectionMethod:OrderPaymentMethod|null;
  refundId?:string;physicalCashRefundId?:string;physicalCashPayoutId?:string;
  returnId?:string;replacementId?:string;creditPaymentId?:string;
  collectionPaymentIds?:string[];serials:LockedExchangeSerials};

/** Only trust the exact restricted LOGIN—not an HTTP body or app-role GUC. */
export async function assertG10ExecutorTx(tx:PoolClient){
  requireG10AllocationSchema(await readG10SchemaReadiness(tx));
  const identity=await tx.query<{allowed:boolean}>(`
    SELECT session_user<>'ozzyl_app' AND current_user=session_user
      AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreaterole
      AND pg_has_role(session_user,'ozzyl_exchange_writer','USAGE') AS allowed
    FROM pg_roles r WHERE r.rolname=session_user`);
  if(identity.rows[0]?.allowed!==true)
    throw new G10PortError('G10_DEDICATED_EXECUTOR_REQUIRED',503);
}
const stock:OrderStockPort={reserveTrackedOrderStock,handoverTrackedOrderStock,
  releaseUnpaidUndeliveredOrderStock};

export function createCanonicalExchangeWriterPorts():ExistingExchangeWriterPorts{
  const byTx=new WeakMap<PoolClient,Context>();
  const context=(tx:PoolClient,actor:ShopActor,body:AtomicExchangeRequest)=>{
    const v=byTx.get(tx);
    if(!v||v.shopId!==actor.shopId||v.original.id!==body.intent.originalInvoiceId)
      throw new G10PortError('G10_LOCKED_CONTEXT_MISSING');
    return v;
  };
  return {
    async readLockedEvidence(tx,actor,body):Promise<LockedExchangeEvidence>{
      await assertG10ExecutorTx(tx);
      if(actor.role!=='OWNER')throw new G10PortError('G10_OWNER_ONLY',403);
      if(await g10LocationAuthorityActive(tx,actor.shopId))throw new G10PortError('G10_ACTIVE_LOCATION_WRITER_PENDING');
      // The full physical CASH split is checked below against server-priced
      // discounted return credit and actual canonical drawer evidence.
      // One original invoice lock is the serialization anchor for all
      // concurrent requests with distinct idempotency keys.
      const r=await tx.query<Original>(`SELECT id,status,tracked_order,
        total_minor::text,paid_minor::text,discount_minor::text,
        customer_name,customer_phone,customer_address
        FROM invoices WHERE shop_id=$1 AND id=$2 FOR UPDATE`,
        [actor.shopId,body.intent.originalInvoiceId]);
      if(!r.rowCount)throw new G10PortError('G10_ORIGINAL_NOT_FOUND',404);
      const original=r.rows[0];
      if(original.status!=='POSTED'||!original.tracked_order)
        throw new G10PortError('G10_TRACKED_ORIGINAL_REQUIRED');
      const lines=await tx.query<Line>(`SELECT id,product_id,quantity::text,
        delivered_quantity::text,unit_code,total_minor::text,requires_delivery
        FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2
        ORDER BY line_no,id`,[actor.shopId,original.id]);
      const line=lines.rows.find(x=>x.id===body.intent.originalInvoiceLineId);
      if(!line||!line.product_id||!line.requires_delivery||
          !lines.rows.length||lines.rows.some(x=>!x.requires_delivery))
        throw new G10PortError('G10_PHYSICAL_LINE_REQUIRED');
      const gross=lines.rows.reduce((a,b)=>a+price(b.total_minor),0n);
      const total=price(original.total_minor),paid=price(original.paid_minor);
      if(gross<=0n||gross-price(original.discount_minor)!==total||
        total===0n||paid!==total)throw new G10PortError('G10_ORIGINAL_FINANCIAL_UNSAFE');
      let allocated=0n,net=0n;
      for(let i=0;i<lines.rows.length;i++){
        const l=lines.rows[i];
        const share=i===lines.rows.length-1?total-allocated:
          price(l.total_minor)*total/gross;
        if(share<0n)throw new G10PortError('G10_DISCOUNT_INTEGRITY');
        if(l.id===line.id)net=share;
        allocated+=share;
      }
      const qty=mills(line.quantity),returned=mills(body.intent.returnedQuantity);
      if(qty<=0n||returned<=0n||returned>qty)
        throw new G10PortError('G10_RETURN_QUANTITY');
      // Aggregate only this sold line: prior return batches across OTHER lines
      // must not steal its remaining physical quantity or discounted credit.
      const past=await tx.query<{qty:string;credit:string;received:string}>(`
        SELECT COALESCE(SUM(l.quantity),0)::text AS qty,
          COALESCE(SUM(l.credit_minor),0)::text AS credit,
          COALESCE(SUM(l.received_quantity),0)::text AS received
        FROM invoice_order_partial_return_lines l
        WHERE l.shop_id=$1 AND l.invoice_id=$2 AND l.invoice_line_id=$3`,
        [actor.shopId,original.id,line.id]);
      const previous=await tx.query<{amount:string;refund:string}>(`
        SELECT (SELECT COALESCE(SUM(credit_minor),0)::text
          FROM invoice_order_partial_returns WHERE shop_id=$1
          AND invoice_id=$2) AS amount,
          (SELECT COALESCE(SUM(amount_minor),0)::text
          FROM refund_records WHERE shop_id=$1
          AND invoice_id=$2) AS refund`,[actor.shopId,original.id]);
      const p=previous.rows[0];
      // Already committed G10 exchange takes precedence over stale preview;
      // one exchange per original is an immutable 079 allocation constraint.
      const priorExchange=await tx.query(`
        SELECT 1 FROM g10_exchange_allocations
        WHERE shop_id=$1 AND original_invoice_id=$2 LIMIT 1`,
        [actor.shopId,original.id]);
      if(priorExchange.rowCount)throw new G10PortError('G10_ALREADY_EXCHANGED');
      const previousCredit=price(p.amount),previousRefund=price(p.refund);
      const previousQty=mills(past.rows[0].qty);
      const previousLineCredit=price(past.rows[0].credit);
      // Past partial batches are allowed only when their exact cumulative
      // discounted shares and previously recorded physical refunds reconcile.
      // Unknown previous undelivered cancellations need a separate proof path.
      if(previousQty>qty||previousLineCredit!==net*previousQty/qty||
         mills(past.rows[0].received)!==previousQty||
         previousCredit>total||previousRefund!==previousCredit)
        throw new G10PortError('G10_PREVIOUS_RETURN_EVIDENCE_UNSAFE');
      if(previousCredit!==price(body.intent.expectedReturnCreditBeforeMinor))
        throw new G10PortError('G10_STALE_RETURN_VERSION');
      if(previousQty+returned>qty)
        throw new G10PortError('G10_OVER_RETURN');
      const credit=net*(previousQty+returned)/qty-previousLineCredit;
      if(credit<=0n)throw new G10PortError('G10_ZERO_CREDIT_UNSUPPORTED');
      if((await readInvoiceTaxSnapshot(tx,actor.shopId,original.id))!==null)
        throw new G10PortError('G10_ORIGINAL_TAX_NOT_SUPPORTED');
      const tax=await readTaxPolicy(tx,actor.shopId,true);
      if(tax.enabled)throw new G10PortError('G10_TAX_POLICY_NOT_SUPPORTED');
      let hasCoupon=false;
      if(g11CouponLedgerPresent()){
        const coupons=await tx.query(`
          SELECT 1 FROM g11_coupon_redemptions
          WHERE shop_id=$1 AND invoice_id=$2 LIMIT 1`,[actor.shopId,original.id]);
        hasCoupon=Boolean(coupons.rowCount);
      }
      if(hasCoupon)throw new G10PortError('G10_COUPON_REVERSAL_NOT_CERTIFIED');
      // Stable lexicographic catalog row locking before either canonical writer.
      const ids=[...new Set([line.product_id,body.intent.replacementProductId])].sort();
      const products=new Map<string,Product>();
      for(const id of ids){
        const q=await tx.query<Product>(`SELECT id,name,active,track_stock,
          stock_on_hand::text,reserved_pieces::text,unit_code,
          unit_price_minor::text FROM catalog_products
          WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[actor.shopId,id]);
        if(!q.rows[0])throw new G10PortError('G10_CATALOG_PRODUCT_NOT_FOUND');
        products.set(id,q.rows[0]);
      }
      const product=products.get(body.intent.replacementProductId)!;
      if(!product.active||!product.track_stock)
        throw new G10PortError('G10_REPLACEMENT_NOT_TRACKED_ACTIVE');
      const serials=await lockExchangeSerials(tx,actor.shopId,line.product_id,line.unit_code,product.unit_code,body.intent);
      const available=price(product.stock_on_hand)-price(product.reserved_pieces);
      if(available<0n||available>MAX)
        throw new G10PortError('G10_STOCK_INTEGRITY');
      const replacementTotal=BigInt(calculateLines([{
        description:product.name,quantity:body.intent.replacementQuantity,
        unitPriceMinor:n(price(product.unit_price_minor))
      }]).totalMinor);
      if(body.intent.warrantyReplacement){
        const agreed=body.intent.warrantyReplacement.customerAgreedSubstituteOrUpgrade===true;
        if(body.returnRestockable)throw new G10PortError('G10_WARRANTY_EQUAL_VALUE_NO_CASH_NONSTOCK_REQUIRED');
        if(!agreed&&(replacementTotal!==credit||price(body.collectedNowMinor)!==0n||body.collectionMethod||price(body.recordedManualRefundNowMinor)!==0n||body.physicalCashShiftId||body.ownerConfirmedPhysicalCashHandover||body.physicalCashRefundReference))throw new G10PortError('G10_WARRANTY_EQUAL_VALUE_NO_CASH_NONSTOCK_REQUIRED');
        if(agreed&&replacementTotal>=credit&&price(body.collectedNowMinor)!==replacementTotal-credit)throw new G10PortError('G10_WARRANTY_SUBSTITUTION_FULL_DIFFERENCE_REQUIRED');
        if(agreed&&replacementTotal<credit&&(price(body.collectedNowMinor)!==0n||body.collectionMethod||price(body.recordedManualRefundNowMinor)!==credit-replacementTotal))throw new G10PortError('G10_WARRANTY_SUBSTITUTION_FULL_DIFFERENCE_REQUIRED');
        // The common exact credit split, owner physical payout and restricted executor checks below still apply.
      }
      const applied=replacementTotal<credit?replacementTotal:credit;
      const physicalCashDue=credit-applied;
      const proposedCash=price(body.recordedManualRefundNowMinor);
      if(proposedCash!==physicalCashDue)
        throw new G10PortError('G10_CASH_REFUND_AMOUNT_MISMATCH');
      if(physicalCashDue>0n){
        requireG10CashSplitSchema(await readG10SchemaReadiness(tx));
        if(!body.physicalCashShiftId||
           body.ownerConfirmedPhysicalCashHandover!==true||
           !body.physicalCashRefundReference||
           replacementTotal===0n)
          throw new G10PortError('G10_OWNER_CASH_HANDOVER_REQUIRED',422);
      }else if(body.physicalCashShiftId||
          body.ownerConfirmedPhysicalCashHandover||
          body.physicalCashRefundReference)
        throw new G10PortError('G10_NO_CASH_REFUND_EXPECTED',422);
      const received=price(body.collectedNowMinor);
      const method=body.collectionMethod??null;
      if((received>0n&&!method)||(received===0n&&method))
        throw new G10PortError('G10_PAYMENT_METHOD_REQUIRED',422);
      if(method&& !['CASH','MANUAL_MOBILE','MANUAL_BANK'].includes(method))
        throw new G10PortError('G10_PAYMENT_METHOD_INVALID',422);
      if(received>replacementTotal-applied)
        throw new G10PortError('G10_OVER_COLLECTION');
      if(physicalCashDue>0n&&(received!==0n||method))
        throw new G10PortError('G10_DOWNGRADE_CANNOT_COLLECT',422);
      const originalDelivered=quantityToBaseUnits(line.delivered_quantity,line.unit_code);
      const previouslyReturnedBase=quantityToBaseUnits(decimalMills(previousQty),line.unit_code);
      const evidence:LockedExchangeEvidence={
        requestShopId:actor.shopId,originalShopId:actor.shopId,
        originalInvoiceId:original.id,originalInvoiceLineId:line.id,
        originalStatus:original.status as 'POSTED',
        originalPaidMinor:original.paid_minor,originalTotalMinor:original.total_minor,
        originalCreditBeforeMinor:p.amount,originalRefundBeforeMinor:p.refund,
        originalUnitCode:line.unit_code,originalDeliveredBaseUnits:originalDelivered,
        originalPreviouslyReturnedBaseUnits:previouslyReturnedBase,originalReturnable:true,
        verifiedReturnedCreditMinor:credit.toString(),
        replacementShopId:actor.shopId,replacementProductId:product.id,
        replacementActive:product.active,replacementUnitCode:product.unit_code,
        replacementUnitPriceMinor:n(price(product.unit_price_minor)),
        replacementStockTracked:product.track_stock,
        replacementAvailableBaseUnits:n(available),
        originalInvoiceLocked:true,replacementStockLocked:true,
        taxEnabled:false,replacementCouponUnsupported:true,actualOriginalCoupon:false
      };
      byTx.set(tx,{original,line,replacement:product,credit,applied,
        physicalCashDue,previousCredit,expectedNet:replacementTotal,
        shopId:actor.shopId,collected:received,collectionMethod:method,serials});
      return evidence;
    },
    async postOriginalReturn(tx,actor,body,creditMinor){
      const ctx=context(tx,actor,body);
      if(price(creditMinor)!==ctx.credit)
        throw new G10PortError('G10_STALE_RETURN_QUOTE');
      const raw={
        scope:'PARTIAL_ITEMS',confirmed:true,reason:body.intent.reason,
        expectedCreditBeforeMinor:n(ctx.previousCredit),
        expectedCreditMinor:n(ctx.credit),refundAmountMinor:n(ctx.credit),
        method:CREDIT,
        items:[{invoiceLineId:ctx.line.id,quantity:body.intent.returnedQuantity,
          receivedQuantity:body.intent.returnedQuantity,
          inspected:body.originalReturnInspected,
          restockable:body.returnRestockable,
          serialNumbers:body.intent.originalSerialNumbers}]
      };
      const split=ctx.physicalCashDue>0n?{
        internalCreditMinor:n(ctx.applied),
        physicallyDisbursedCashMinor:n(ctx.physicalCashDue),
        cashShiftId:body.physicalCashShiftId!,
        ownerConfirmedPhysicalHandover:true as const,
        cashReference:body.physicalCashRefundReference!
      }:undefined;
      const result=await returnPartialTrackedOrder(tx,actor,ctx.original.id,
        raw as unknown as Parameters<typeof returnPartialTrackedOrder>[3],split,undefined,
         ctx.serials.warrantyClaim?{claimId:ctx.serials.warrantyClaim.id,unitId:ctx.serials.old[0].id,invoiceLineId:ctx.line.id}:undefined);
      if(!result.refundId||result.creditMinor!==n(ctx.credit)||
         result.refundAmountMinor!==n(ctx.credit))
        throw new G10PortError('G10_RETURN_WRITER_RECEIPT_MISMATCH');
      ctx.returnId=result.returnId;ctx.refundId=result.refundId;
      if(split){
        if(!result.physicalCashRefundId||!result.physicalCashPayoutId||
           result.physicallyDisbursedCashMinor!==n(ctx.physicalCashDue))
          throw new G10PortError('G10_PHYSICAL_CASH_EVIDENCE_MISSING');
        ctx.physicalCashRefundId=result.physicalCashRefundId;
        ctx.physicalCashPayoutId=result.physicalCashPayoutId;
      }
      return {returnEventId:result.returnId,creditMinor:String(result.creditMinor),
        originalInvoiceId:ctx.original.id};
    },
    async createReplacement(tx,actor,body,expectedTotal){
      const ctx=context(tx,actor,body);
      if(!ctx.returnId||!ctx.refundId||
        price(expectedTotal)!==ctx.expectedNet)
        throw new G10PortError('G10_RETURN_MUST_PRECEDE_CHECKOUT');
      const paid=[{
        amountMinor:n(ctx.applied),method:CREDIT,receivedOn:today(),
        reference:'G10_NONCASH_INTERNAL_CREDIT'
      }];
      if(ctx.collected>0n&&ctx.collectionMethod)
        paid.push({amountMinor:n(ctx.collected),method:ctx.collectionMethod,
          receivedOn:today(),reference:'G10_ADDITIONAL_COLLECTION'});
      const order=await createOrder(tx,actor.shopId,actor.id,{
        customer:{name:ctx.original.customer_name,phone:ctx.original.customer_phone,
          address:ctx.original.customer_address},
        lines:[{description:ctx.replacement.name,
          quantity:body.intent.replacementQuantity,
          unitPriceMinor:n(price(ctx.replacement.unit_price_minor)),
          productId:ctx.replacement.id,requiresDelivery:true,
          serialNumbers:body.intent.replacementSerialNumbers}],
        handoverMethod:'TAKE_NOW',initialPayments:paid,
        deliveryNote:'Recorded exchange replacement'
      },stock,undefined,undefined,ctx.serials.warrantyClaim?.coveragePolicy==='REMAINING_ORIGINAL_TERMS'?{originalWarrantyId:ctx.serials.warrantyClaim.originalWarrantyId,claimId:ctx.serials.warrantyClaim.id,replacementSerial:body.intent.replacementSerialNumbers![0]}:undefined);
      if(order.order.totalMinor!==n(ctx.expectedNet))
        throw new G10PortError('G10_REPLACEMENT_PRICE_CHANGED');
      const creditPay=order.payments.filter(p=>String(p.method)==='EXCHANGE_CREDIT');
      if(creditPay.length!==1||creditPay[0].amountMinor!==n(ctx.applied))
        throw new G10PortError('G10_PAYMENT_WRITER_RECEIPT_MISMATCH');
      // The replacement invoice's canonical payment rows, not the request or
      // internal credit allocation, prove the actual additional collection.
      const physical=order.payments.filter(p=>String(p.method)!=='EXCHANGE_CREDIT');
      if(physical.length!==(ctx.collected>0n?1:0)||
        physical.some(p=>p.method!==ctx.collectionMethod||
          price(p.amountMinor)!==ctx.collected||p.id===creditPay[0].id))
        throw new G10PortError('G10_COLLECTION_WRITER_RECEIPT_MISMATCH');
      ctx.replacementId=order.order.invoiceId;
      ctx.creditPaymentId=creditPay[0].id;
      ctx.collectionPaymentIds=physical.map(p=>p.id);
      return {replacementInvoiceId:order.order.invoiceId,
        replacementTotalMinor:String(order.order.totalMinor)};
    },
    async settleThroughExistingWriters(tx,actor,params):Promise<ExchangeSettlement>{
      const ctx=context(tx,actor,params.request);
      if(!ctx.returnId||!ctx.refundId||!ctx.replacementId||!ctx.creditPaymentId||
        ctx.returnId!==params.postedReturn.returnEventId||
        ctx.replacementId!==params.replacement.replacementInvoiceId||
        price(params.internalCreditMinor)!==ctx.applied||
        price(params.manualRefundDueMinor)!==ctx.physicalCashDue||
        price(params.additionalCollectionMinor)!==ctx.expectedNet-ctx.applied)
        throw new G10PortError('G10_SETTLEMENT_EVIDENCE_INVALID');
      if(ctx.physicalCashDue>0n){
        if(!ctx.physicalCashRefundId||!ctx.physicalCashPayoutId)
          throw new G10PortError('G10_PHYSICAL_CASH_EVIDENCE_MISSING');
        const proof=await tx.query<{refund_minor:string;payout_minor:string;drawer_minor:string}>(`
          SELECT r.amount_minor::text AS refund_minor,
            p.amount_minor::text AS payout_minor,
            d.amount_minor::text AS drawer_minor
          FROM refund_records r
          JOIN cash_refund_payouts p ON p.shop_id=r.shop_id
            AND p.refund_record_id=r.id
          JOIN cash_drawer_events d ON d.shop_id=p.shop_id AND d.id=p.id
            AND d.event_kind='CASH_REFUND'
          WHERE r.shop_id=$1 AND r.id=$2 AND r.invoice_id=$3
            AND r.partial_return_id=$4 AND r.method='CASH'
            AND p.id=$5`,
          [actor.shopId,ctx.physicalCashRefundId,ctx.original.id,
            ctx.returnId,ctx.physicalCashPayoutId]);
        if(proof.rowCount!==1||
           price(proof.rows[0].refund_minor)!==ctx.physicalCashDue||
           price(proof.rows[0].payout_minor)!==ctx.physicalCashDue||
           price(proof.rows[0].drawer_minor)!==ctx.physicalCashDue)
          throw new G10PortError('G10_CASH_DRAWER_EVIDENCE_MISMATCH');
      }
      const serialEvidence=await proveExchangeSerials(tx,actor.shopId,actor.id,ctx.serials,ctx.replacementId,params.request.returnRestockable);
      const receipt=await tx.query<{id:string}>(`
        INSERT INTO g10_exchange_allocations
          (shop_id,original_invoice_id,original_return_id,original_refund_id,
           replacement_invoice_id,replacement_payment_id,actor_user_id,allocated_minor)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [actor.shopId,ctx.original.id,ctx.returnId,ctx.refundId,
          ctx.replacementId,ctx.creditPaymentId,actor.id,ctx.applied.toString()]);
      if(receipt.rowCount!==1)
        throw new G10PortError('G10_ALLOCATION_NOT_PERSISTED');
      if(ctx.physicalCashDue>0n){
        const linked=await tx.query(`INSERT INTO g10_exchange_cash_refund_links
          (shop_id,allocation_id,original_return_id,cash_refund_id,
           physical_payout_id,physically_disbursed_minor)
          VALUES($1,$2,$3,$4,$5,$6)`,
          [actor.shopId,receipt.rows[0].id,ctx.returnId,
            ctx.physicalCashRefundId,ctx.physicalCashPayoutId,
            ctx.physicalCashDue.toString()]);
        if(linked.rowCount!==1)
          throw new G10PortError('G10_PHYSICAL_REFUND_LINK_MISSING');
      }
      if(ctx.serials.warrantyClaim){
        if(!serialEvidence||serialEvidence.returned.length!==1||serialEvidence.replacement.length!==1)throw new G10PortError('G10_WARRANTY_SERIAL_PROOF_REQUIRED');
        const claim=ctx.serials.warrantyClaim;
        const updated=await tx.query("UPDATE warranty_claims SET status='RESOLVED',updated_at=clock_timestamp() WHERE shop_id=$1 AND id=$2 AND status='REPLACEMENT_APPROVED' RETURNING id",[actor.shopId,claim.id]);
        if(updated.rowCount!==1)throw new G10PortError('G10_WARRANTY_CLAIM_RACE');
        const event=await tx.query<{id:string}>("INSERT INTO warranty_claim_events(shop_id,claim_id,status,note,actor_user_id) VALUES($1,$2,'RESOLVED',$3,$4) RETURNING id",[actor.shopId,claim.id,(claim.customerAgreedSubstituteOrUpgrade?'Customer-agreed substitute/upgrade; price difference fully settled; ':'Exact equal-value replacement delivered; ')+claim.coveragePolicy+' explicitly selected; original unit '+serialEvidence.returned[0].unitId+'; new unit '+serialEvidence.replacement[0].unitId+'; invoice '+ctx.replacementId,actor.id]);
        if(event.rowCount!==1)throw new G10PortError('G10_WARRANTY_RESOLUTION_EVENT_REQUIRED');
        serialEvidence.warrantyReplacement={claimId:claim.id,resolutionEventId:event.rows[0].id,originalWarrantyId:claim.originalWarrantyId,replacementWarrantyId:serialEvidence.replacement[0].warrantyId,coveragePolicy:claim.coveragePolicy,...(claim.customerAgreedSubstituteOrUpgrade?{customerAgreedSubstituteOrUpgrade:true as const}:{})};
      }
      return {...(serialEvidence?{serialEvidence}:{}),internalCreditAppliedMinor:ctx.applied.toString(),
        collectedNowMinor:ctx.collected.toString(),
        recordedManualRefundNowMinor:ctx.physicalCashDue.toString(),
        collectionEventIds:ctx.collectionPaymentIds??[],
        refundEventIds:ctx.physicalCashRefundId?[ctx.physicalCashRefundId]:[],
        physicalCashPayoutId:ctx.physicalCashPayoutId,
        physicallyDisbursedCashMinor:ctx.physicalCashDue.toString()};
    }
  };
}

/** Read-only, committed-only receipt. Never replay when COMMIT outcome unknown. */
export async function readCommittedG10ReceiptTx(
  tx:PoolClient,actor:ShopActor,originalInvoiceId:string,idempotencyKey:string
){
  if(actor.role!=='OWNER')throw new G10PortError('G10_OWNER_ONLY',403);
  await recheckOrderActor(tx,actor,false,true);
  if(!/^[A-Za-z0-9_-]{16,100}$/.test(idempotencyKey))
    throw new G10PortError('G10_INVALID_RECEIPT_KEY',422);
  requireG10AllocationSchema(await readG10SchemaReadiness(tx));
  const idempotency=await tx.query<{response_json:unknown}>(`
    SELECT response_json FROM idempotency_keys
    WHERE shop_id=$1 AND action='order_delivery_v1' AND idem_key=$2`,
    [actor.shopId,idempotencyKey]);
  if(!idempotency.rows[0]?.response_json)return {committed:false as const};
  const response=idempotency.rows[0].response_json as {
    originalInvoiceId?:string;originalReturnEventId?:string;
    replacementInvoiceId?:string;internalCreditAppliedMinor?:string;serialEvidence?:unknown;emi?:unknown
  };
  if(response.originalInvoiceId!==originalInvoiceId||
    !response.originalReturnEventId||!response.replacementInvoiceId)
    throw new G10PortError('G10_RECEIPT_IDENTITY_MISMATCH');
  const saved=await tx.query(`
    SELECT id,allocated_minor::text,actor_user_id FROM g10_exchange_allocations
    WHERE shop_id=$1 AND original_invoice_id=$2 AND original_return_id=$3
      AND replacement_invoice_id=$4`,
    [actor.shopId,response.originalInvoiceId,
      response.originalReturnEventId,response.replacementInvoiceId]);
  if(saved.rowCount!==1||
    saved.rows[0].allocated_minor!==response.internalCreditAppliedMinor)
    throw new G10PortError('G10_RECEIPT_LEDGER_MISMATCH');
  // New serial attribution must also match the original, transaction-written
  // audit event. Legacy nonspecific receipts remain readable without invented IDs.
  const serialAudit=await tx.query<{matches:boolean}>(`SELECT detail->'serialEvidence'=$6::jsonb AS matches
    FROM audit_events WHERE shop_id=$1 AND action='EXCHANGE_ATOMIC_POSTED' AND target_id=$2
      AND detail->>'returnEventId'=$3 AND detail->>'replacementInvoiceId'=$4
      AND user_id=$5 AND detail ? 'serialEvidence'`,
    [actor.shopId,originalInvoiceId,response.originalReturnEventId,response.replacementInvoiceId,
      saved.rows[0].actor_user_id,JSON.stringify(response.serialEvidence??null)]);
  if((response.serialEvidence!==undefined||serialAudit.rowCount)&&
    (serialAudit.rowCount!==1||serialAudit.rows[0].matches!==true))
    throw new G10PortError('G10_SERIAL_RECEIPT_AUDIT_MISMATCH');
  if(response.serialEvidence!==undefined)await verifyHistoricalExchangeSerials(tx,actor.shopId,saved.rows[0].actor_user_id,originalInvoiceId,response.originalReturnEventId,response.replacementInvoiceId,response.serialEvidence);
  // An idempotency cache is not proof that original and replacement signed
  // EMI agreements were atomically committed. Verify the original two audits.
  await verifyExchangeEmiReceiptTx(tx,actor.shopId,{
    originalInvoiceId,originalReturnEventId:response.originalReturnEventId,
    replacementInvoiceId:response.replacementInvoiceId,
    internalCreditAppliedMinor:response.internalCreditAppliedMinor??'',
    emi:response.emi
  },saved.rows[0]);
  return {committed:true as const,receipt:response,allocationId:saved.rows[0].id};
}
