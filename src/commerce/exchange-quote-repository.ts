/**
 * G10 authenticated, READ-ONLY quote. Reuses immutable original invoice
 * evidence, optional A00 MUS087/088 snapshots, tax/coupon/COGS sidecars.
 * The caller owns a shop-scoped REPEATABLE READ READ ONLY transaction.
 * No amount, stock availability, unit version, refund or role from HTTP
 * is authoritative. POST MUST recheck every claim under canonical locks.
 * Never mount G10 until A00 certifies the mutation/079 migration.
 */
import type {PoolClient} from 'pg';
import {z} from 'zod';
import type {ShopActor} from '../auth.js';
import {UNIT_SCALE,isUnitCode,type UnitCode} from '../../shared/quantity-units.js';
import {readTaxPolicy,readInvoiceTaxSnapshot} from '../retail/tax-service.js';
import {g10LocationAuthorityActive,readG10LocalQuoteStock} from './exchange-g16-authority.js';
import {g11CouponLedgerPresent} from '../g11-coupon-aware-financial-tx.js';
import {readExchangeSerialRequirements,previewExchangeSerials,ExchangeSerialError} from './exchange-serial-evidence.js';
import {exchangeIntent} from './exchange-preflight.js';
import {serialPostingEnabled} from '../electronics-serial-canonical.js';
import {readG10ExactPackQuoteTx,G10PackEvidenceError} from './exchange-pack-evidence.js';
import {readG10SchemaReadiness,requireG10AllocationSchema} from './exchange-schema-readiness.js';
import {
  quoteG10SnapshotExchange,G10SnapshotError
} from './exchange-sale-snapshot.js';

const uuid=z.string().uuid();
const positiveQty=z.string()
  .regex(/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/)
  .refine(v=>Number(v)>0);
export const g10QuoteInput=z.strictObject({
  originalInvoiceId:uuid,
  originalInvoiceLineId:uuid,
  returnedQuantity:positiveQty,
  replacementProductId:uuid,
  replacementSellingUnitId:uuid.optional(),
  originalSerialNumbers:exchangeIntent.shape.originalSerialNumbers,
  replacementSerialNumbers:exchangeIntent.shape.replacementSerialNumbers,
  warrantyReplacement:exchangeIntent.shape.warrantyReplacement,
  originalPhysicalPackIds:z.array(uuid).min(1).max(500).optional(),
  replacementPhysicalPackIds:z.array(uuid).min(1).max(500).optional(),
  originalPackAfterId:uuid.optional(),replacementPackAfterId:uuid.optional(),
  replacementQuantity:positiveQty,
  reason:z.string().trim().min(8).max(300),
  originalReturnInspected:z.literal(true),
  returnRestockable:z.boolean()
});
export type G10QuoteInput=z.infer<typeof g10QuoteInput>;
export class G10QuoteError extends Error{
  constructor(readonly code:string,readonly statusCode=409){
    super(code);this.name='G10QuoteError';
  }
}
type ShopRole={role:string;active:boolean;invite_revoked_at:string|null;
  subscription_mode:string;subscription_disabled_at:string|null;active_until:string};
type Original={id:string;status:string;tracked_order:boolean;
  total_minor:string;paid_minor:string;discount_minor:string;
  cashier_user_id:string;issued_today:boolean};
type Line={id:string;line_no:number;product_id:string|null;
  quantity:string;delivered_quantity:string;unit_code:string;
  unit_price_minor:string;total_minor:string;requires_delivery:boolean;
  selling_unit_id?:string|null;selling_unit_code?:string|null;
  selling_factor?:string|null;selling_unit_price_minor?:string|null;
  selling_quantity?:string|null;base_stock_units?:string|null};
type Product={id:string;name:string;active:boolean;track_stock:boolean;
  stock_on_hand:string;reserved_pieces:string;unit_code:string;
  unit_price_minor:string};
type Profile={id:string;code:string;base_units_per_unit:string;
  retail_price_minor:string;active:boolean;version:number;is_default:boolean};
const MAX=BigInt(Number.MAX_SAFE_INTEGER);
function exact(value:unknown):bigint{
  const raw=String(value);
  if(!/^(?:0|[1-9][0-9]*)$/.test(raw)||BigInt(raw)>MAX)
    throw new G10QuoteError('G10_QUOTE_MONEY_UNSAFE');
  return BigInt(raw);
}
function mills(value:string):bigint{
  if(!/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/.test(value))
    throw new G10QuoteError('G10_QUOTE_QUANTITY_INVALID',422);
  const [w,f='']=value.split('.');
  return BigInt(w)*1000n+BigInt(f.padEnd(3,'0'));
}
function base(q:string,factor:string):string{
  const result=mills(q)*exact(factor);
  if(result%1000n!==0n||result>1000000000n)
    throw new G10QuoteError('G10_QUOTE_BASE_PRECISION');
  return String(result/1000n);
}
async function verifyActor(tx:PoolClient,actor:ShopActor):Promise<'OWNER'|'CASHIER'>{
  const r=await tx.query<ShopRole>(
    'SELECT m.role,m.active,m.invite_revoked_at,s.subscription_mode,s.subscription_disabled_at,s.active_until FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2',
    [actor.shopId,actor.id]);
  const m=r.rows[0];
  if(!m?.active||m.invite_revoked_at||!['OWNER','CASHIER'].includes(m.role))
    throw new G10QuoteError('G10_SHOP_PERMISSION_DENIED',403);
  if(m.subscription_disabled_at||
    (m.subscription_mode!=='ONGOING'&&new Date(m.active_until).getTime()<=Date.now()))
    throw new G10QuoteError('G10_SUBSCRIPTION_INACTIVE',403);
  return m.role as 'OWNER'|'CASHIER';
}
async function schemaSupport(tx:PoolClient){
  const r=await tx.query<{
    unit_table:boolean;line_factor:boolean;line_identity:boolean
  }>(`SELECT
    to_regclass('public.product_selling_units') IS NOT NULL AS unit_table,
    EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.invoice_lines'::regclass
      AND attname='selling_factor' AND NOT attisdropped) AS line_factor,
    EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.invoice_lines'::regclass
      AND attname='selling_unit_id' AND NOT attisdropped) AS line_identity`);
  return r.rows[0];
}
/** All COGS values come from actual immutable SALE stock events, never catalog. */
async function originalCOGS(tx:PoolClient,shopId:string,lineId:string):Promise<string|null>{
  const e=await tx.query<{physical:string;total:string;known:string;cost:string}>(`
    SELECT COALESCE(-SUM(m.delta_pieces),0)::text AS physical,
      COUNT(m.id)::text AS total,COUNT(c.id)::text AS known,
      COALESCE(SUM(c.cost_minor),0)::text AS cost
    FROM stock_movements m
    LEFT JOIN cogs_stock_events c ON c.shop_id=m.shop_id
      AND c.stock_movement_id=m.id AND c.kind='SALE'
      AND c.cost_minor IS NOT NULL
    WHERE m.shop_id=$1 AND m.invoice_line_id=$2 AND m.kind='SALE'`,
    [shopId,lineId]);
  const row=e.rows[0];
  return exact(row.physical)>0n&&exact(row.total)===exact(row.known)
    ?String(exact(row.cost)):null;
}
export async function readG10ExchangeQuoteTx(
  tx:PoolClient,actor:ShopActor,untrusted:unknown
){
  const input=g10QuoteInput.parse(untrusted);
  if(!actor.shopId||!actor.id)
    throw new G10QuoteError('G10_SHOP_PERMISSION_DENIED',403);
  const role=await verifyActor(tx,actor);
  if(role!=='OWNER'&&(input.originalPhysicalPackIds||input.replacementPhysicalPackIds||input.originalPackAfterId||input.replacementPackAfterId))throw new G10QuoteError('G10_PACK_SELECTION_OWNER_REQUIRED',403);
  const locationActive=await g10LocationAuthorityActive(tx,actor.shopId);
  const old=await tx.query<Original>(`
    SELECT i.id,i.status,i.tracked_order,i.total_minor::text,
      i.paid_minor::text,i.discount_minor::text,i.cashier_user_id,
      (i.created_at AT TIME ZONE 'Asia/Dhaka')::date =
      (now() AT TIME ZONE 'Asia/Dhaka')::date AS issued_today
    FROM invoices i WHERE i.shop_id=$1 AND i.id=$2`,
    [actor.shopId,input.originalInvoiceId]);
  const invoice=old.rows[0];
  if(!invoice||invoice.status!=='POSTED'||!invoice.tracked_order)
    throw new G10QuoteError('G10_ORIGINAL_NOT_ELIGIBLE',404);
  // Cashier has neither owner historical access nor owner financial posting.
  if(role==='CASHIER'&&
      (invoice.cashier_user_id!==actor.id||!invoice.issued_today))
    throw new G10QuoteError('G10_SHOP_PERMISSION_DENIED',403);
  if(exact(invoice.total_minor)<=0n||
      exact(invoice.paid_minor)!==exact(invoice.total_minor))
    throw new G10QuoteError('G10_ORIGINAL_NOT_SETTLED');
  const support=await schemaSupport(tx);
  if(support.line_identity!==support.line_factor)
    throw new G10QuoteError('G10_MUS_SCHEMA_INCOMPLETE',503);
  const cols=support.line_factor?
    ',selling_unit_id,selling_unit_code,selling_factor::text,selling_unit_price_minor::text,selling_quantity::text,base_stock_units::text':'';
  const records=await tx.query<Line>(
    'SELECT id,line_no,product_id,quantity::text,delivered_quantity::text,'+
    'unit_code,unit_price_minor::text,total_minor::text,requires_delivery'+cols+
    ' FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY line_no,id',
    [actor.shopId,invoice.id]);
  const lines=records.rows;
  const original=lines.find(l=>l.id===input.originalInvoiceLineId);
  if(!original?.product_id||!original.requires_delivery||
      !lines.length||lines.some(l=>!l.requires_delivery))
    throw new G10QuoteError('G10_ORIGINAL_PHYSICAL_LINE_REQUIRED');
  const gross=lines.reduce((n,l)=>n+exact(l.total_minor),0n);
  const total=exact(invoice.total_minor);
  if(gross<=0n||gross-exact(invoice.discount_minor)!==total)
    throw new G10QuoteError('G10_IMMUTABLE_DISCOUNT_MISMATCH');
  requireG10AllocationSchema(await readG10SchemaReadiness(tx));
  const past=await tx.query<{credit:string;refunded:string;returned:string;
    received:string;line_credit:string;collected:string;existing_exchange:boolean}>(`
    SELECT
      (SELECT COALESCE(SUM(credit_minor),0)::text FROM invoice_order_partial_returns
        WHERE shop_id=$1 AND invoice_id=$2) AS credit,
      (SELECT COALESCE(SUM(amount_minor),0)::text FROM refund_records
        WHERE shop_id=$1 AND invoice_id=$2) AS refunded,
      (SELECT COALESCE(SUM(quantity),0)::text FROM invoice_order_partial_return_lines
        WHERE shop_id=$1 AND invoice_id=$2 AND invoice_line_id=$3) AS returned,
      (SELECT COALESCE(SUM(received_quantity),0)::text FROM invoice_order_partial_return_lines
        WHERE shop_id=$1 AND invoice_id=$2 AND invoice_line_id=$3) AS received,
      (SELECT COALESCE(SUM(credit_minor),0)::text FROM invoice_order_partial_return_lines
        WHERE shop_id=$1 AND invoice_id=$2 AND invoice_line_id=$3) AS line_credit,
      (SELECT COALESCE(SUM(amount_minor),0)::text FROM invoice_payments
        WHERE shop_id=$1 AND invoice_id=$2) AS collected,
      EXISTS(SELECT 1 FROM g10_exchange_allocations
        WHERE shop_id=$1 AND original_invoice_id=$2) AS existing_exchange`,
    [actor.shopId,invoice.id,original.id]);
  const before=past.rows[0];
  if(before.existing_exchange||exact(before.credit)>total||
     exact(before.refunded)!==exact(before.credit)||
     exact(before.collected)!==exact(invoice.paid_minor)||
     mills(before.received)!==mills(before.returned))
    throw new G10QuoteError('G10_PREVIOUS_RETURN_EVIDENCE_UNSAFE');
  // Coupons and taxed invoices require a certified reversal. Never synthesize
  // discount, tax, original COGS or current catalog cost as the old price.
  const tax=await readTaxPolicy(tx,actor.shopId,false);
  if(tax.enabled||await readInvoiceTaxSnapshot(tx,actor.shopId,invoice.id))
    throw new G10QuoteError('G10_TAX_REVERSAL_NOT_CERTIFIED');
  if(g11CouponLedgerPresent()){
    const c=await tx.query(
      'SELECT 1 FROM g11_coupon_redemptions WHERE shop_id=$1 AND invoice_id=$2 LIMIT 1',
      [actor.shopId,invoice.id]);
    if(c.rowCount)throw new G10QuoteError('G10_COUPON_REVERSAL_NOT_CERTIFIED');
  }
  let net=0n,allocated=0n;
  for(const [i,l] of lines.entries()){
    const share=i===lines.length-1?total-allocated:
      exact(l.total_minor)*total/gross;
    if(l.id===original.id)net=share;
    allocated+=share;
  }
  if(allocated!==total||net<=0n)
    throw new G10QuoteError('G10_DISCOUNT_ALLOCATION_INVALID');
  const oldQty=mills(before.returned),soldQty=mills(original.quantity);
  if(soldQty===0n||oldQty>soldQty||
     exact(before.line_credit)!==net*oldQty/soldQty)
    throw new G10QuoteError('G10_PREVIOUS_LINE_CREDIT_MISMATCH');
  const newProduct=await tx.query<Product>(
    'SELECT id,name,active,track_stock,stock_on_hand::text,'+
    'reserved_pieces::text,unit_code,unit_price_minor::text FROM catalog_products '+
    'WHERE shop_id=$1 AND id=$2',
    [actor.shopId,input.replacementProductId]);
  const product=newProduct.rows[0];
  if(!product?.active||!product.track_stock)
    throw new G10QuoteError('G10_REPLACEMENT_UNAVAILABLE',404);
  const locationStock=locationActive?await readG10LocalQuoteStock(tx,{
    shopId:actor.shopId,invoiceId:invoice.id,lineId:original.id,replacementProductId:product.id,actorId:actor.id,role
  }):null;
  if(locationActive&&!locationStock)throw new G10QuoteError('G10_ACTIVE_LOCATION_EVIDENCE_REQUIRED',role==='CASHIER'?403:409);
  let available=locationStock?exact(locationStock.availableBase):exact(product.stock_on_hand)-exact(product.reserved_pieces);
  if(available<0n)throw new G10QuoteError('G10_STOCK_INTEGRITY');
  let unitCode=product.unit_code,unitFactor:string,unitPrice=product.unit_price_minor;
  let selectedUnitId:string|null=null,unitVersion:number|null=null;
  if(!isUnitCode(product.unit_code))
    throw new G10QuoteError('G10_LEGACY_UNIT_UNSUPPORTED');
  unitFactor=String(UNIT_SCALE[product.unit_code]);
  if(input.replacementSellingUnitId){
    if(!support.unit_table||!support.line_factor)
      throw new G10QuoteError('G10_MUS_SCHEMA_NOT_INTEGRATED',503);
    const profiles=await tx.query<Profile>(`
      SELECT id,code,base_units_per_unit::text,retail_price_minor::text,
        active,version,is_default FROM product_selling_units
      WHERE shop_id=$1 AND product_id=$2 AND id=$3`,
      [actor.shopId,product.id,input.replacementSellingUnitId]);
    const profile=profiles.rows[0];
    if(!profile?.active)throw new G10QuoteError('G10_SELECTED_UNIT_UNAVAILABLE');
    unitCode=profile.code;unitFactor=profile.base_units_per_unit;
    unitPrice=profile.retail_price_minor;selectedUnitId=profile.id;
    unitVersion=profile.version;
  }
  if(!isUnitCode(original.unit_code))
    throw new G10QuoteError('G10_ORIGINAL_LEGACY_UNIT_UNSUPPORTED');
  const hasSnapshot=Boolean(original.selling_unit_id);
  if(hasSnapshot&&(!original.selling_factor||!original.selling_unit_code||
      !original.selling_unit_price_minor||!original.selling_quantity||
      !original.base_stock_units||
      original.selling_quantity!==original.quantity||
      original.selling_unit_price_minor!==original.unit_price_minor))
    throw new G10QuoteError('G10_ORIGINAL_MUS_SNAPSHOT_INCOMPLETE');
  const soldFactor=hasSnapshot?original.selling_factor!:
    String(UNIT_SCALE[original.unit_code as UnitCode]);
  const postedCode=hasSnapshot?original.selling_unit_code!:original.unit_code;
  const serial=await readExchangeSerialRequirements(tx,actor.shopId,original.product_id,product.id,original.id);
  let packQuote:Awaited<ReturnType<typeof readG10ExactPackQuoteTx>>=null;
  if(locationStock){
    try{
      packQuote=await readG10ExactPackQuoteTx(tx,{shopId:actor.shopId,lineId:original.id,originalProductId:original.product_id,replacementProductId:product.id,
        sourceLocationId:locationStock.locationId,originalFactor:soldFactor,replacementFactor:unitFactor,originalCode:postedCode,replacementCode:unitCode,
        originalQuantity:input.returnedQuantity,replacementQuantity:input.replacementQuantity,originalSerialTracked:serial.old_tracked,replacementSerialTracked:serial.new_tracked,
        replacementSellingUnitId:selectedUnitId,originalIds:input.originalPhysicalPackIds,replacementIds:input.replacementPhysicalPackIds,originalAfterId:input.originalPackAfterId,replacementAfterId:input.replacementPackAfterId,includePage:role==='OWNER'});
    }catch(e){if(e instanceof G10PackEvidenceError)throw new G10QuoteError(e.code,e.statusCode);throw e;}
    if(packQuote?.replacement.required){
      const sealed=BigInt(packQuote.replacement.eligibleCount)*exact(unitFactor);
      if(sealed<available)available=sealed;
    }
  }else if(input.originalPhysicalPackIds||input.replacementPhysicalPackIds||input.originalPackAfterId||input.replacementPackAfterId)throw new G10QuoteError('G10_PACK_ACTIVE_LOCATION_REQUIRED');
  let result;
  try{
    result=quoteG10SnapshotExchange({
      original:{
        soldQuantity:original.quantity,sellingUnitCode:postedCode,
        baseUnitsPerSellingUnit:soldFactor,
        discountedLineTotalMinor:String(net),
        soldUnitPriceMinor:original.unit_price_minor,
        originalTaxMinor:'0',
        originalCOGSMinor:role==='OWNER'?
          await originalCOGS(tx,actor.shopId,original.id):null,
        deliveredBaseUnits:base(original.delivered_quantity,soldFactor),
        previouslyReturnedBaseUnits:oldQty===0n?'0':base(before.returned,soldFactor)
      },
      replacement:{
        sellingUnitCode:unitCode,baseUnitsPerSellingUnit:unitFactor,
        unitPriceMinor:unitPrice,availableBaseUnits:String(available),
        active:product.active,stockTracked:true
      },
      returnedQuantity:input.returnedQuantity,
      replacementQuantity:input.replacementQuantity
    });
  }catch(e){
    if(e instanceof G10SnapshotError)
      throw new G10QuoteError(e.code);
    throw e;
  }
  // Only the legacy fully-paid same/upgrade safe subset can be posted by
  // the current canonical writer; true MUS and downgrade await A00's writer.
  const isLegacyPosting=!hasSnapshot&&!selectedUnitId&&
    result.difference.manualRefundDueMinor==='0'&&
    unitPrice===product.unit_price_minor&&unitFactor===String(UNIT_SCALE[product.unit_code as UnitCode]);
  const serialRequired=serial.old_tracked||serial.new_tracked;
  const hasSerialSelection=!!(input.originalSerialNumbers?.length||input.replacementSerialNumbers?.length||input.warrantyReplacement);
  if(hasSerialSelection&&role!=='OWNER')throw new G10QuoteError('G10_SERIAL_SELECTION_OWNER_REQUIRED',403);
  let serialSelectionVerified=false;
  if(hasSerialSelection&&!locationActive&&!hasSnapshot&&!selectedUnitId&&!packQuote){
    try{await previewExchangeSerials(tx,actor.shopId,original.product_id,original.unit_code as UnitCode,product.unit_code as UnitCode,input);serialSelectionVerified=true;}
    catch(e){if(e instanceof ExchangeSerialError)throw new G10QuoteError(e.code,e.statusCode);throw e;}
  }
  const serialReady=!serialRequired||(serialPostingEnabled()&&(!serial.old_tracked||original.unit_code==='PCS')&&(!serial.new_tracked||product.unit_code==='PCS'));
  const warrantyCarryoverReady=role==='OWNER'&&!locationActive&&serialReady&&serial.old_tracked&&serial.new_tracked&&original.product_id===product.id&&isLegacyPosting&&result.returnedCreditMinor===result.replacementTotalMinor&&(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.serial_warranty_carryover_commit_guard()') IS NOT NULL AS ready")).rows[0]?.ready===true;
  return {
    verified:true as const,
    originalInvoiceId:input.originalInvoiceId,
    originalInvoiceLineId:input.originalInvoiceLineId,
    replacementProductId:input.replacementProductId,
    replacementSellingUnitId:selectedUnitId,
    replacementUnitVersion:unitVersion,
    replacementSellingUnitCode:unitCode,
    replacementBaseUnits:result.replacementBaseUnits,
    returnedBaseUnits:result.returnedBaseUnits,
    originalCOGSMinor:result.originalCOGSMinor,
    returnedQuantity:input.returnedQuantity,
    replacementQuantity:input.replacementQuantity,
    expectedReturnCreditBeforeMinor:before.credit,
    expectedReplacementUnitPriceMinor:Number(exact(unitPrice)),
    returnedCreditMinor:result.returnedCreditMinor,
    replacementTotalMinor:result.replacementTotalMinor,
    additionalCollectionMinor:result.difference.additionalCollectionMinor,
    manualRefundDueMinor:result.difference.manualRefundDueMinor,
    ...(packQuote?{packQuote:role==='OWNER'?packQuote:{...packQuote,original:{...packQuote.original,selected:[]},replacement:{...packQuote.replacement,selected:[]},selectionVerified:false}}:{}),
    ...(serialRequired?{serialRequirements:{original:serial.old_tracked,replacement:serial.new_tracked},warrantyCarryoverReady,serialSelectionVerified}:{}),
    postingAllowed:role==='OWNER'&&!locationActive&&!packQuote&&isLegacyPosting&&serialReady&&
      process.env.OZZYL_G10_EXCHANGE_ENABLED==='true',
    downgradeRefundWriterCertified:false,
    reason:role==='CASHIER'?'G10_OWNER_APPROVAL_REQUIRED':
      locationActive?'G10_ACTIVE_LOCATION_WRITER_PENDING':!serialReady?'G10_SERIAL_WRITER_PENDING':isLegacyPosting?'LEGACY_SAFE_SUBSET':'G10_MUS_OR_SPLIT_WRITER_A00_PENDING',
    ...(locationStock?{stockScope:'ORIGINAL_SALEABLE_LOCATION',locationStock}:{}),
    advisoryOnly:true as const
  };
}
