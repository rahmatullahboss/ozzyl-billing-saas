import {commerceDeploymentEnabled} from '../../shared/commerce-capability-policy.js';
import {requireShopCommerceCapability} from '../commerce-shop-capability-authority.js';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {manufacturerBarcode,validatedManufacturerBarcodes} from '../../shared/barcode-standards.js';
import {replaceManufacturerBarcodes} from '../barcode-alias-repository.js';
import {actorFromRequest,shopActor,activeSubscription,cookieName,sessionTokenHash,type ShopActor} from '../auth.js';
import {resolveG16ReceivingTx,postG16CanonicalReceiptLineTx} from '../branch/g16-receiving.js';
import {resolveG16SupplierReturnTx,postG16CanonicalSupplierReturnTx} from '../branch/g16-supplier-return.js';
import {scopedTx} from '../db.js';
import {loadSupplierApAging} from './ap-aging-repository.js';
import {groupApAgingBySupplier} from './ap-aging-group.js';
import {loadSupplierLedger} from './supplier-ledger-repository.js';
import {loadSupplierStatement} from './supplier-statement-repository.js';
import {HttpError} from '../http-error.js';
import {
  purchaseShopId,supplierInput,supplierUpdate,supplierListQuery,purchaseDraftInput,
  purchaseListQuery,idempotencyKey,purchaseLineAmounts,purchaseReceiptInput,supplierPaymentInput,supplierReturnInput,
  supplierRefundReceiptInput,supplierCreditNoteInput
} from './purchase-schema.js';
import type {UnitCode} from '../../shared/quantity-units.js';
import {planPurchaseReceiptQuantity} from '../../shared/purchase-receiving-quantity.js';
import {captureSerialsInReceipt,SerialIntegrityError,verifySerialBatch,requireNoTrackedProductsWhenSerialOff} from '../electronics-serial-domain.js';
import {sealedPackSalesEnabled} from '../commerce/serial-pack-sales.js';
import {capturePhysicalSerialPackReceiptTx,serialPackPersistenceEnabled,serialPackWritersReadyTx} from '../commerce/serial-physical-pack-persistence.js';
import {g16RuntimeEnabled} from '../branch/g16-immediate-sale.js';
import {g16PrincipalTx,g16BranchTx} from '../branch/g16-common.js';
import {planSupplierReturnCredit} from '../../shared/supplier-return-credit.js';
import {remainingSupplierRefund,checkedSupplierMoney} from '../../shared/supplier-paid-return.js';
import {planSupplierPaidReturnAllocation} from '../../shared/supplier-paid-return-allocation.js';

const fail=(status:number,code:string,message:string):never=>{throw new HttpError(status,code,message);};
type ShopMember=ShopActor;
async function ownerRequest(request:FastifyRequest,shopId:string,mutation=false):Promise<ShopMember>{
  if(!await actorFromRequest(request))fail(401,'NOT_AUTHENTICATED','লগইন করুন');
  const actor=await shopActor(request,shopId);
  if(!actor)return fail(403,'FORBIDDEN','শুধু দোকানের মালিক Purchase তথ্য ব্যবহার করতে পারবেন');
  if(actor.role!=='OWNER')return fail(403,'FORBIDDEN','শুধু দোকানের মালিক Purchase তথ্য ব্যবহার করতে পারবেন');
  if(mutation&&!activeSubscription(actor))fail(403,'SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন শেষ');
  return actor;
}
async function lockOwner(tx:PoolClient,shopId:string,userId:string){
  const r=await tx.query(
    'SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,s.subscription_disabled_at FROM shops s JOIN memberships m ON m.shop_id=s.id AND m.user_id=$2 WHERE s.id=$1 FOR UPDATE OF s FOR SHARE OF m',
    [shopId,userId]);
  const member=r.rows[0];
  if(!member||!member.active||member.role!=='OWNER'||member.invite_revoked_at)
    fail(403,'FORBIDDEN','মালিকের অনুমতি আর সক্রিয় নেই');
  if(member.subscription_disabled_at||
    (member.subscription_mode!=='ONGOING'&&new Date(member.active_until).getTime()<=Date.now()))
    fail(403,'SUBSCRIPTION_EXPIRED','সাবস্ক্রিপশন শেষ');
}
async function audit(tx:PoolClient,shopId:string,actorId:string,action:string,id:string,detail:unknown){
  await tx.query(
    'INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
    [shopId,actorId,action,id,JSON.stringify(detail)]);
}
async function confirmSupplierCash(tx:PoolClient,request:FastifyRequest,actor:ShopActor,shiftId:string,source:{paymentId?:string;receiptId?:string},expectedMinor:string){
  if(!g16RuntimeEnabled())fail(409,'G16_SUPPLIER_CASH_UNAVAILABLE','Supplier cash settlement is not active');
  const token=request.cookies[cookieName];if(!token)fail(401,'NOT_AUTHENTICATED','লগইন করুন');
  const schema=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_confirm_original_supplier_cash(uuid,uuid,text,uuid,uuid,uuid)') IS NOT NULL AS ready");
  if(!schema.rows[0]?.ready)fail(409,'G16_SUPPLIER_CASH_UNAVAILABLE','Supplier cash settlement is not certified');
  try{
    const q=await tx.query(`SELECT event_id AS "eventId",branch_id AS "branchId",cashier_id AS "cashierUserId",amount_minor::text AS "amountMinor",settled_at AS "settledAt" FROM public.g16_confirm_original_supplier_cash($1,$2,$3,$4,$5,$6)`,
      [actor.shopId,actor.id,sessionTokenHash(token!),shiftId,source.paymentId??null,source.receiptId??null]);
    const r=q.rows[0];
    if(q.rowCount!==1||!r.eventId||!r.branchId||!r.cashierUserId||r.amountMinor!==expectedMinor)fail(409,'G16_SUPPLIER_CASH_RESULT_UNPROVEN','Cash settlement evidence mismatch');
    return {...r,shiftId,actorUserId:actor.id,bankSettlementVerified:false as const};
  }catch(error){const e=error as {code?:string;message?:string};
    if(e.code==='42501'||e.code==='23514'||e.code==='23505')fail(e.code==='42501'?403:409,e.message?.startsWith('G16_')?e.message:'G16_SUPPLIER_CASH_CONFLICT','Supplier cash source or shift verification failed');
    throw error;
  }
}
async function supplierNoncashBranchReady(tx:PoolClient,shopId:string){
  return g16RuntimeEnabled()&&(await tx.query<{ready:boolean}>(`
    SELECT to_regprocedure('public.g16_supplier_noncash_branch_guard()') IS NOT NULL
      AND EXISTS(SELECT 1 FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE') AS ready`,[shopId])).rows[0]?.ready===true;
}
async function authorizeSupplierNoncashBranch(tx:PoolClient,request:FastifyRequest,actor:ShopActor,branchId:string|undefined){
  if(!branchId)return null;
  if(!await supplierNoncashBranchReady(tx,actor.shopId))fail(409,'G16_SUPPLIER_NONCASH_BRANCH_UNAVAILABLE','Supplier settlement branch authority unavailable');
  const token=request.cookies[cookieName];if(!token)fail(401,'NOT_AUTHENTICATED','লগইন করুন');
  const principal={actor,sessionHash:sessionTokenHash(token!)};
  await g16PrincipalTx(tx,principal,true);await g16BranchTx(tx,principal,branchId,'VIEW');
  await tx.query("SELECT set_config('app.g16_supplier_session_hash',$1,true)",[principal.sessionHash]);
  return branchId;
}
const params=(raw:unknown)=>purchaseShopId.parse((raw as {shopId?:unknown}).shopId);
const resource=(raw:unknown,key:'supplierId'|'orderId'|'payableId'|'returnId'|'receivableId')=>purchaseShopId.parse((raw as Record<string,unknown>)[key]);
const methodKey=(request:FastifyRequest)=>{
  const key=request.headers['idempotency-key'];
  if(typeof key!=='string'||!idempotencyKey.test(key))
    fail(422,'IDEMPOTENCY_REQUIRED','এই কাজের জন্য Idempotency-Key দিন');
  return key;
};
function domainGuard<T>(action:()=>T):T{
  try{return action();}
  catch(error){
    if(error instanceof Error)fail(422,'INVALID_PURCHASE_UNIT',error.message);
    throw error;
  }
}
async function getOrder(tx:PoolClient,shopId:string,orderId:string){
  const result=await tx.query(`SELECT po.id,po.supplier_id AS "supplierId",s.name AS "supplierName",
    po.status,po.reference,po.note,po.total_minor::text AS "totalMinor",
    po.created_at AS "createdAt",po.confirmed_at AS "confirmedAt"
    FROM purchase_orders po JOIN retail_suppliers s ON s.shop_id=po.shop_id AND s.id=po.supplier_id
    WHERE po.shop_id=$1 AND po.id=$2`,[shopId,orderId]);
  if(!result.rowCount)fail(404,'PURCHASE_NOT_FOUND','এই দোকানে ক্রয় ড্রাফট পাওয়া যায়নি');
  const lines=await tx.query(`SELECT l.id AS "purchaseOrderLineId",l.product_id AS "productId",l.line_no AS "lineNo",
    l.product_name AS "productName",l.sale_unit_code AS "saleUnitCode",
    l.package_label AS "packageLabel",l.pack_quantity::text AS "packQuantity",
    l.base_units_per_pack::text AS "baseUnitsPerPack",
    l.ordered_base_units::text AS "orderedBaseUnits",l.unit_cost_minor::text AS "unitCostMinor",
    l.line_total_minor::text AS "lineTotalMinor",
    EXISTS(SELECT 1 FROM pharmacy_product_controls pc
       WHERE pc.shop_id=l.shop_id AND pc.product_id=l.product_id)
       AS "pharmacyBatchRequired",
     EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.pharmacy_batches'::regclass
       AND attname='manufacturer_snapshot' AND NOT attisdropped) AS "manufacturerRequired",
     COALESCE(received.base_units,0)::text AS "receivedBaseUnits"
    FROM purchase_order_lines l LEFT JOIN (
      SELECT purchase_order_line_id,SUM(received_base_units) AS base_units
      FROM purchase_receipt_lines WHERE shop_id=$1 AND order_id=$2 GROUP BY purchase_order_line_id
    ) received ON received.purchase_order_line_id=l.id
    WHERE l.shop_id=$1 AND l.purchase_order_id=$2 ORDER BY l.line_no`,[shopId,orderId]);
  return {...result.rows[0],lines:lines.rows};
}

export function registerSupplierPurchaseRoutes(app:FastifyInstance):void{
  // Explicit Owner-confirmed base-unit identity only. Never infer a box/strip identity
  // or write catalog prices, stock, purchase receipts or medicine reference data here.
  app.post('/api/shops/:shopId/purchases/barcode-link',async request=>{
    const shopId=params(request.params),actor=await ownerRequest(request,shopId,true);
    const body=z.object({productId:purchaseShopId,code:z.string().trim().min(8).max(17),confirmedBaseUnit:z.literal(true)}).strict().parse(request.body);
    const parsed=manufacturerBarcode(body.code);
    if(!parsed)return fail(422,'INVALID_MANUFACTURER_BARCODE','বারকোডের সংখ্যা বা চেক ডিজিট সঠিক নয়');
    try{
      return await scopedTx(shopId,async tx=>{
        await lockOwner(tx,shopId,actor.id);
        const p=await tx.query('SELECT id,name,sku,active,track_stock,unit_code FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shopId,body.productId]);
        const product=p.rows[0];
        if(!product||!product.active||!product.track_stock)return fail(404,'PURCHASE_PRODUCT_UNAVAILABLE','সক্রিয় স্টক পণ্য পাওয়া যায়নি');
        const existing=await tx.query('SELECT code,gtin14 FROM product_barcode_aliases WHERE shop_id=$1 AND product_id=$2 ORDER BY gtin14',[shopId,body.productId]);
        if(!existing.rows.some(x=>x.gtin14===parsed.gtin14)){
          if(existing.rows.length>=5)return fail(422,'MANUFACTURER_BARCODE_LIMIT','সর্বোচ্চ ৫টি প্রস্তুতকারকের বারকোড রাখা যাবে');
          // Do not claim a configured scale label even if its numeric checksum is valid.
          const tables=await tx.query<{ready:boolean}>("SELECT to_regclass('public.shop_scale_barcode_formats') IS NOT NULL AS ready");
          if(tables.rows[0]?.ready&&parsed.gtin14.startsWith('0')){
            const reserved=await tx.query("SELECT 1 FROM shop_scale_barcode_formats WHERE shop_id=$1 AND left($2,length(prefix))=prefix LIMIT 1",[shopId,parsed.gtin14.slice(1)]);
            if(reserved.rowCount)return fail(409,'BARCODE_RESERVED','এই বারকোড Scale-এর জন্য সংরক্ষিত');
          }
          const aliases=validatedManufacturerBarcodes([...existing.rows.map(x=>String(x.code)),parsed.code]);
          await replaceManufacturerBarcodes(tx,shopId,body.productId,aliases,actor.id);
        }
        return {product:{id:product.id,name:product.name,sku:product.sku??'',active:product.active,trackStock:product.track_stock,unitCode:product.unit_code}};
      });
    }catch(error){
      if((error as {code?:string}).code==='23505')return fail(409,'BARCODE_EXISTS','বারকোডটি অন্য পণ্য বা বিক্রয় ইউনিটে ব্যবহৃত হচ্ছে');
      throw error;
    }
  });
  app.get('/api/shops/:shopId/suppliers',async request=>{
    const shopId=params(request.params);
    await ownerRequest(request,shopId);
    const q=supplierListQuery.parse(request.query);
    return scopedTx(shopId,async tx=>{
      const r=await tx.query(`SELECT id,name,phone,contact,address,active,created_at AS "createdAt"
        FROM retail_suppliers WHERE shop_id=$1 AND ($2::boolean OR active=true)
        AND ($3='' OR name ILIKE '%'||$3||'%') ORDER BY name,id LIMIT 100`,
        [shopId,q.includeInactive==='true',q.search]);
      return {suppliers:r.rows};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.post('/api/shops/:shopId/suppliers',async(request,reply)=>{
    const shopId=params(request.params),actor=await ownerRequest(request,shopId,true),body=supplierInput.parse(request.body);
    try{
      const supplier=await scopedTx(shopId,async tx=>{
        await lockOwner(tx,shopId,actor.id);
        const r=await tx.query(`INSERT INTO retail_suppliers(shop_id,name,phone,contact,address,created_by)
          VALUES($1,$2,$3,$4,$5,$6) RETURNING id,name,phone,contact,address,active`,
          [shopId,body.name,body.phone,body.contact,body.address,actor.id]);
        await audit(tx,shopId,actor.id,'RETAIL_SUPPLIER_CREATED',r.rows[0].id,{name:body.name});
        return r.rows[0];
      });
      return reply.code(201).send({supplier});
    }catch(e){
      if((e as {code?:string}).code==='23505')fail(409,'SUPPLIER_EXISTS','এই নামের Supplier আগে থেকেই আছে');
      throw e;
    }
  });
  app.patch('/api/shops/:shopId/suppliers/:supplierId',async request=>{
    const shopId=params(request.params),supplierId=resource(request.params,'supplierId');
    const actor=await ownerRequest(request,shopId,true),body=supplierUpdate.parse(request.body);
    try{return scopedTx(shopId,async tx=>{
      await lockOwner(tx,shopId,actor.id);
      const old=await tx.query('SELECT id,name,phone,contact,address,active FROM retail_suppliers WHERE shop_id=$1 AND id=$2 FOR UPDATE',
        [shopId,supplierId]);
      if(!old.rowCount)fail(404,'SUPPLIER_NOT_FOUND','Supplier পাওয়া যায়নি');
      const {name,phone,contact,address,active}=old.rows[0];
      const prev={name,phone,contact,address,active},next={
        name:body.name??prev.name,
        phone:body.phone===undefined?prev.phone:body.phone,
        contact:body.contact===undefined?prev.contact:body.contact,
        address:body.address===undefined?prev.address:body.address,
        active:body.active??prev.active
      };
      const r=await tx.query(`UPDATE retail_suppliers SET name=$3,phone=$4,contact=$5,address=$6,active=$7,
        updated_at=now() WHERE shop_id=$1 AND id=$2 RETURNING id,name,phone,contact,address,active`,
        [shopId,supplierId,next.name,next.phone,next.contact,next.address,next.active]);
      if(JSON.stringify(prev)!==JSON.stringify(next))
        await audit(tx,shopId,actor.id,'RETAIL_SUPPLIER_UPDATED',supplierId,{before:prev,after:next});
      return {supplier:r.rows[0]};
    });}catch(e){
      if((e as {code?:string}).code==='23505')fail(409,'SUPPLIER_EXISTS','এই নামের Supplier আগে থেকেই আছে');
      throw e;
    }
  });
  app.get('/api/shops/:shopId/purchases',async request=>{
    const shopId=params(request.params);
    await ownerRequest(request,shopId);
    const q=purchaseListQuery.parse(request.query);
    return scopedTx(shopId,async tx=>{
      const r=await tx.query(`SELECT po.id,po.supplier_id AS "supplierId",s.name AS "supplierName",
        po.status,po.reference,po.total_minor::text AS "totalMinor",po.created_at AS "createdAt"
        FROM purchase_orders po JOIN retail_suppliers s ON s.shop_id=po.shop_id AND s.id=po.supplier_id
        WHERE po.shop_id=$1 AND ($2::text IS NULL OR po.status=$2)
        ORDER BY po.created_at DESC,po.id DESC LIMIT $3 OFFSET $4`,
        [shopId,q.status??null,q.limit,q.offset]);
      return {orders:r.rows};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.get('/api/shops/:shopId/purchases/:orderId',async request=>{
    const shopId=params(request.params),orderId=resource(request.params,'orderId');
    await ownerRequest(request,shopId);
    return scopedTx(shopId,async tx=>{
      const order=await getOrder(tx,shopId,orderId);
      if(!g16RuntimeEnabled())return {order};
      const authority=await tx.query<{mode:string}>('SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[shopId]);
      if(authority.rows[0]?.mode!=='ACTIVE')return {order};
      const locations=await tx.query<{id:string;name:string;code:string}>(`SELECT id,name,code FROM inventory_locations
        WHERE shop_id=$1 AND active AND kind IN ('SALEABLE','WAREHOUSE') ORDER BY code,id LIMIT 500`,[shopId]);
      const packRequired=serialPackPersistenceEnabled();
      const packReady=packRequired&&await serialPackWritersReadyTx(tx);
      const tracked=packRequired?await tx.query<{product_id:string}>(
        'SELECT product_id FROM electronics_product_profiles WHERE shop_id=$1 AND serial_tracking_enabled',[shopId]):null;
      const trackedIds=new Set(tracked?.rows.map(r=>r.product_id)??[]);
      return {order:{...order,receiving:{locations:locations.rows,packRequired,packReady},
        lines:order.lines.map((l:any)=>({...l,serialPackRequired:packRequired&&trackedIds.has(l.productId)}))}};
    },
      {isolation:'REPEATABLE READ',readOnly:true});
  });
  app.post('/api/shops/:shopId/purchases',async(request,reply)=>{
    const shopId=params(request.params),actor=await ownerRequest(request,shopId,true);
    const body=purchaseDraftInput.parse(request.body),key=methodKey(request);
    if(new Set(body.lines.map(x=>x.productId)).size!==body.lines.length)
      fail(422,'DUPLICATE_PRODUCT','একটি Purchase Draft-এ একই পণ্য দুবার দেওয়া যাবে না');
    const hash=createHash('sha256').update(JSON.stringify(body)).digest('hex');
    const response=await scopedTx(shopId,async tx=>{
      await lockOwner(tx,shopId,actor.id);
      const claimed=await tx.query(
        "INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,'PURCHASE_DRAFT',$2,$3) ON CONFLICT DO NOTHING RETURNING idem_key",
        [shopId,key,hash]);
      if(!claimed.rowCount){
        const prior=await tx.query(
          "SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action='PURCHASE_DRAFT' AND idem_key=$2 FOR UPDATE",
          [shopId,key]);
        if(!prior.rowCount||prior.rows[0].request_hash!==hash)fail(409,'IDEMPOTENCY_MISMATCH','একই অনুরোধ আইডিতে আলাদা ক্রয়ের তথ্য');
        if(!prior.rows[0].response_json)fail(409,'PENDING_PURCHASE','আগের ক্রয়ের ফল নিশ্চিত নয়');
        return {...prior.rows[0].response_json,replayed:true};
      }
      const supplier=await tx.query(
        'SELECT id FROM retail_suppliers WHERE shop_id=$1 AND id=$2 AND active=true FOR SHARE',
        [shopId,body.supplierId]);
      if(!supplier.rowCount)fail(422,'INVALID_SUPPLIER','সক্রিয় Supplier নির্বাচন করুন');
      const products=new Map<string,{id:string;name:string;unit_code:UnitCode;active:boolean;track_stock:boolean}>();
      for(const productId of [...body.lines.map(x=>x.productId)].sort()){
        const r=await tx.query(
          'SELECT id,name,unit_code,active,track_stock FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR SHARE',
          [shopId,productId]);
        if(!r.rowCount||!r.rows[0].active||!r.rows[0].track_stock)
          fail(422,'INVALID_PURCHASE_PRODUCT','শুধু সক্রিয়, স্টক-ট্র্যাক করা পণ্য Purchase Draft-এ দিন');
        products.set(productId,r.rows[0]);
      }
      const lines=body.lines.map((line,index)=>{
        const p=products.get(line.productId)!;
        const amount=domainGuard(()=>purchaseLineAmounts(line,p.unit_code));
        return {...line,lineNo:index+1,productName:p.name,saleUnitCode:p.unit_code,...amount};
      });
      const total=lines.reduce((acc,line)=>acc+BigInt(line.lineTotalMinor),0n);
      if(total>BigInt(Number.MAX_SAFE_INTEGER))fail(422,'PURCHASE_MONEY_OVERFLOW','ক্রয়ের মোট মূল্য সীমা ছাড়িয়েছে');
      const order=await tx.query(`INSERT INTO purchase_orders(shop_id,supplier_id,reference,note,total_minor,created_by)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
        [shopId,body.supplierId,body.reference,body.note,total.toString(),actor.id]);
      const orderId=order.rows[0].id as string;
      for(const line of lines){
        await tx.query(`INSERT INTO purchase_order_lines(shop_id,purchase_order_id,product_id,line_no,
          product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,
          ordered_base_units,unit_cost_minor,line_total_minor)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [shopId,orderId,line.productId,line.lineNo,line.productName,line.saleUnitCode,line.packageLabel,
            line.baseUnitsPerPack,line.packQuantity,line.receivedBaseUnits,line.unitCostMinor,line.lineTotalMinor]);
      }
      await audit(tx,shopId,actor.id,'RETAIL_PURCHASE_DRAFT_CREATED',orderId,
        {supplierId:body.supplierId,lineCount:lines.length,totalMinor:total.toString(),stockEffect:'NONE',paymentEffect:'NONE'});
      const result={orderId,totalMinor:total.toString(),lineCount:lines.length,status:'DRAFT'};
      await tx.query(`UPDATE idempotency_keys SET response_json=$4::jsonb
        WHERE shop_id=$1 AND action='PURCHASE_DRAFT' AND idem_key=$2 AND request_hash=$3`,
        [shopId,key,hash,JSON.stringify(result)]);
      return {...result,replayed:false};
    });
    return reply.code(response.replayed?200:201).send(response);
  });
  // Phase II: accepted physical goods only. No automatic supplier payable or payment posting.
  app.post('/api/shops/:shopId/purchases/:orderId/receipts',async(request,reply)=>{
    const shopId=params(request.params),orderId=resource(request.params,'orderId');
    const actor=await ownerRequest(request,shopId,true);
    const body=purchaseReceiptInput.parse(request.body),key=methodKey(request);
    const serialEnabled=commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env);
    if(!serialEnabled&&body.lines.some(line=>line.serialNumbers?.length||line.physicalPack))
      fail(409,'SERIAL_FEATURE_DISABLED','Serial intake is not active');
    if(new Set(body.lines.map(x=>x.purchaseOrderLineId)).size!==body.lines.length)
      fail(422,'DUPLICATE_RECEIPT_LINE','একই Purchase Line একবারের বেশি দেওয়া যাবে না');
    const hash=createHash('sha256').update(JSON.stringify({orderId,body})).digest('hex');
    const action='PURCHASE_RECEIPT_'+orderId;
    const response=await scopedTx(shopId,async tx=>{
      await lockOwner(tx,shopId,actor.id);
      await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [shopId,action,key,hash]);
      const idem=await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',
        [shopId,action,key]);
      if(!idem.rowCount||idem.rows[0].request_hash!==hash)
        fail(409,'IDEMPOTENCY_MISMATCH','একই receipt request ID-তে ভিন্ন তথ্য');
      if(idem.rows[0].response_json)return {...idem.rows[0].response_json,replayed:true};
      const g16=await resolveG16ReceivingTx(tx,shopId,body.destinationLocationId);
      // Physical serial pack location must be bound to the original G16 GRN
      // source, never inferred from user input or a default branch.
      if(body.lines.some(line=>line.physicalPack)&&
        (!g16||body.lines.some(line=>line.physicalPack&&
          line.physicalPack.locationId!==g16.locationId)))
        fail(409,'SERIAL_PACK_ORIGINAL_LOCATION_REQUIRED',
          'Exact original GRN location source required for physical packs');
      const g16SessionHash=request.cookies[cookieName]
        ?sessionTokenHash(request.cookies[cookieName]!):null;
      if(serialEnabled&&body.lines.some(line=>line.serialNumbers?.length||line.physicalPack))
         await requireShopCommerceCapability(tx,shopId,'SERIAL_TRACKING');
       const order=await tx.query('SELECT status,supplier_id FROM purchase_orders WHERE shop_id=$1 AND id=$2 FOR UPDATE',
        [shopId,orderId]);
      if(!order.rowCount)fail(404,'PURCHASE_NOT_FOUND','Purchase Order পাওয়া যায়নি');
      if(!['ORDERED','PART_RECEIVED'].includes(order.rows[0].status))
        fail(409,'PURCHASE_NOT_RECEIVABLE','শুধু নিশ্চিতকৃত বাকি Purchase Order গ্রহণ করা যাবে');
      const all=await tx.query<{
        id:string;product_id:string;pack_quantity:string;base_units_per_pack:string;
        ordered_base_units:string;unit_cost_minor:string;sale_unit_code:UnitCode;
      }>(`SELECT id,product_id,pack_quantity::text,base_units_per_pack::text,
        ordered_base_units::text,unit_cost_minor::text,sale_unit_code
        FROM purchase_order_lines WHERE shop_id=$1 AND purchase_order_id=$2 ORDER BY product_id,id`,
        [shopId,orderId]);
      const byLine=new Map(all.rows.map(line=>[line.id,line]));
      const prior=await tx.query<{purchase_order_line_id:string;received_base_units:string}>(`
        SELECT l.purchase_order_line_id,SUM(l.received_base_units)::text AS received_base_units
        FROM purchase_receipt_lines l
        WHERE l.shop_id=$1 AND l.order_id=$2 GROUP BY l.purchase_order_line_id`,
        [shopId,orderId]);
      const cumulative=new Map(prior.rows.map(line=>[line.purchase_order_line_id,line.received_base_units]));
      const products=new Map<string,{id:string;stock_on_hand:string;active:boolean;track_stock:boolean;unit_code:UnitCode}>();
      const chosen=body.lines.map(input=>{
        const line=byLine.get(input.purchaseOrderLineId);
        if(!line)fail(422,'PURCHASE_LINE_MISMATCH','এই ক্রয়ের পণ্য নয়');
        return {input,line:line!};
      });
      for(const productId of [...new Set(chosen.map(x=>x.line.product_id))].sort()){
        const r=await tx.query<{id:string;stock_on_hand:string;active:boolean;track_stock:boolean;unit_code:UnitCode}>(
          'SELECT id,stock_on_hand::text,active,track_stock,unit_code FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',
          [shopId,productId]);
        if(!r.rowCount||!r.rows[0].active||!r.rows[0].track_stock)
          fail(422,'PURCHASE_PRODUCT_INACTIVE','শুধু সক্রিয় স্টক ট্র্যাককৃত পণ্য গ্রহণ করা যাবে');
        products.set(productId,r.rows[0]);
      }
      if(!serialEnabled)await requireNoTrackedProductsWhenSerialOff(tx,shopId,[...products.keys()]);
      // A single supplier receipt may carry multiple separate original lots of
      // the same medicine. Cumulative stock is computed in receipt-line order,
      // not repeatedly from the original locked product row.
      const runningStock=new Map([...products].map(([id,p])=>[id,BigInt(p.stock_on_hand)]));
      const pharmacyRows=await tx.query<{
        product_id:string;enabled:boolean;legal_class:string;
        regulatory_verified_at:Date|null;approved_at:Date|null
      }>(
        `SELECT product_id,enabled,legal_class,regulatory_verified_at,approved_at
           FROM pharmacy_product_controls
           WHERE shop_id=$1 AND product_id=ANY($2::uuid[])`,
        [shopId,[...new Set(chosen.map(x=>x.line.product_id))]]);
      const pharmacyByProduct=new Map(pharmacyRows.rows.map(x=>[x.product_id,x]));
      const pharmacyNeeded=chosen.some(x=>pharmacyByProduct.has(x.line.product_id));
      if(pharmacyNeeded&&process.env.NODE_ENV==='production'&&
         process.env.ENABLE_MUS04_PHARMACY!=='true')
        fail(403,'PHARMACY_NOT_ACTIVATED','Pharmacy supplier receiving অনুমোদিত নয়');
      if(pharmacyNeeded){
        const global=await tx.query<{approved:boolean}>(
          'SELECT approved FROM pharmacy_global_authority WHERE singleton_id=1');
        if(global.rows[0]?.approved!==true)
          fail(403,'PHARMACY_INDEPENDENT_APPROVAL_REQUIRED','Pharmacy approval নেই');
      }
      const manufacturerReady=pharmacyNeeded&&(await tx.query<{ready:boolean}>(`SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.pharmacy_batches'::regclass AND attname='manufacturer_snapshot' AND NOT attisdropped) AS ready`)).rows[0]?.ready===true;
       const mrpReady=pharmacyNeeded&&(await tx.query<{ready:boolean}>(`SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.pharmacy_batches'::regclass AND attname='printed_mrp_minor' AND NOT attisdropped) AS ready`)).rows[0]?.ready===true;
      const today=(await tx.query<{today:string}>(
        "SELECT (transaction_timestamp() AT TIME ZONE 'Asia/Dhaka')::date::text AS today")).rows[0].today;
      for(const {input,line} of chosen){
        const ctrl=pharmacyByProduct.get(line.product_id);
        if(!ctrl){
          if(input.pharmacyBatch)fail(422,'PHARMACY_LOT_NON_MEDICINE',
            'সাধারণ পণ্যে medicine batch evidence যুক্ত করা যাবে না');
          continue;
        }
        if(!ctrl.enabled||ctrl.legal_class!=='OTC'||
           !ctrl.regulatory_verified_at||!ctrl.approved_at)
          fail(403,'PHARMACY_REGULATORY_APPROVAL_MISSING',
            'Medicine supplier receiving-এর অনুমোদন নেই');
        if(!input.pharmacyBatch)
          fail(422,'PHARMACY_GRN_ORIGINAL_BATCH_REQUIRED',
            'প্রতি ওষুধের Purchase Line-এ original lot, expiry এবং reference দিন');
        if(line.sale_unit_code!=='PCS')
          fail(422,'PHARMACY_GRN_ORIGINAL_BATCH_REQUIRED',
            'Medicine purchase must be measured in whole tablet/base pieces');
        const batchInput=input.pharmacyBatch!;
         if(batchInput.printedMrp&&!mrpReady)fail(409,'PHARMACY_BATCH_MRP_MIGRATION_REQUIRED','Batch MRP schema is not ready');
        if(manufacturerReady&&!batchInput.manufacturer)fail(422,'PHARMACY_GRN_MANUFACTURER_REQUIRED','মূল প্যাকেটের প্রস্তুতকারকের নাম দিন');
        if(!manufacturerReady&&batchInput.manufacturer)fail(409,'PHARMACY_MANUFACTURER_MIGRATION_REQUIRED','Manufacturer evidence schema is not ready');
        const d=new Date(batchInput.expiresOn+'T00:00:00Z');
        if(!Number.isFinite(d.getTime())||
           d.toISOString().slice(0,10)!==batchInput.expiresOn||
           batchInput.expiresOn<=today)
          fail(422,'PHARMACY_GRN_EXPIRED','মেয়াদোত্তীর্ণ ওষুধ গ্রহণ করা যাবে না');
      }
      const plans=chosen.map(({input,line})=>{
        const product=products.get(line.product_id)!;
        if(line.sale_unit_code!==product.unit_code)
          fail(409,'PURCHASE_UNIT_CHANGED','Purchase Order-এর পরে পণ্যের ইউনিট বদলেছে; যাচাই প্রয়োজন');
        const plan=domainGuard(()=>planPurchaseReceiptQuantity({
          orderedPacks:line.pack_quantity,baseUnitsPerPack:line.base_units_per_pack,
          receivedBeforeBaseUnits:cumulative.get(line.id)??'0',receivePacks:input.receivePacks,
          costPerPackMinor:line.unit_cost_minor
        }));
        const before=runningStock.get(line.product_id)!;
        const after=before+BigInt(plan.receivedBaseUnits);
        if(after>1_000_000_000n)
          fail(422,'PURCHASE_STOCK_LIMIT','পণ্য স্টকের অনুমোদিত সীমা অতিক্রম করছে');
        runningStock.set(line.product_id,after);
        return {line,input,plan,before:before.toString(),after:after.toString()};
      });
      const total=plans.reduce((sum,x)=>sum+BigInt(x.plan.receiptCostMinor),0n);
      if(total>BigInt(Number.MAX_SAFE_INTEGER))
        fail(422,'PURCHASE_MONEY_OVERFLOW','Receipt-এর মোট মূল্য সীমা অতিক্রম করেছে');
      const receipt=await tx.query('INSERT INTO purchase_receipts(shop_id,order_id,received_by,reference,total_minor) VALUES($1,$2,$3,$4,$5) RETURNING id,created_at',
        [shopId,orderId,actor.id,body.reference,total.toString()]);
      const receiptId=receipt.rows[0].id as string;
      // AP is created from ACCEPTED stock receipts, never PO drafts or promises.
      const payable=await tx.query(`INSERT INTO purchase_payables(
        shop_id,receipt_id,order_id,supplier_id,original_amount_minor)
        VALUES($1,$2,$3,$4,$5) RETURNING id`,
        [shopId,receiptId,orderId,order.rows[0].supplier_id,total.toString()]);
      const payableId=payable.rows[0].id as string;
      for(const {line,input,plan,before,after} of plans){
        const received=await tx.query(`INSERT INTO purchase_receipt_lines(
          shop_id,receipt_id,order_id,purchase_order_line_id,product_id,received_pack_quantity,
          received_base_units,received_cost_minor,stock_before,stock_after)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
          [shopId,receiptId,orderId,line.id,line.product_id,input.receivePacks,
            plan.receivedBaseUnits,plan.receiptCostMinor,before,after]);
        if(input.pharmacyBatch){
          const batch=await tx.query<{id:string}>(
            `INSERT INTO pharmacy_batches
              (shop_id,product_id,batch_number,expires_on,evidence_reference,
               created_by,purchase_receipt_line_id${manufacturerReady?',manufacturer_snapshot':''}${mrpReady?',printed_mrp_minor,printed_mrp_base_units':''})
             VALUES($1,$2,$3,$4,$5,$6,$7${manufacturerReady?',$8':''}${mrpReady?(manufacturerReady?',$9,$10':',$8,$9'):''}) RETURNING id`,
            [shopId,line.product_id,input.pharmacyBatch.batchNumber,
             input.pharmacyBatch.expiresOn,input.pharmacyBatch.sourceReference,
             actor.id,received.rows[0].id,...(manufacturerReady?[input.pharmacyBatch.manufacturer]:[]),...(mrpReady?[input.pharmacyBatch.printedMrp?.amountMinor??null,input.pharmacyBatch.printedMrp?.baseUnits??null]:[])]);
          if(batch.rowCount!==1)fail(409,'PHARMACY_GRN_LOT_INSERT_FAILED',
            'Supplier GRN থেকে medicine batch তৈরি হয়নি');
        }
        if(g16){
          // Original GRN + global PURCHASE + location event post together.
          await postG16CanonicalReceiptLineTx(tx,shopId,actor,g16SessionHash,
            g16,received.rows[0].id);
        }else{
          const updated=await tx.query(`UPDATE catalog_products SET stock_on_hand=$3,updated_at=now()
            WHERE shop_id=$1 AND id=$2 AND stock_on_hand=$4 RETURNING id`,
            [shopId,line.product_id,after,before]);
          if(updated.rowCount!==1)fail(409,'STOCK_CHANGED','পণ্যের স্টক পরিবর্তিত হয়েছে, আবার চেষ্টা করুন');
          await tx.query(`INSERT INTO stock_movements(
            shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,
            reason,purchase_receipt_line_id)
            VALUES($1,$2,$3,'PURCHASE',$4,$5,$6,$7,$8)`,
            [shopId,line.product_id,actor.id,plan.receivedBaseUnits,before,after,
              'সাপ্লায়ারের মাল গ্রহণ',received.rows[0].id]);
        }
        if(serialEnabled){
          try{
            await captureSerialsInReceipt(tx,shopId,line.product_id,received.rows[0].id,
              plan.receivedBaseUnits,input.serialNumbers??[],actor.id);
             if(g16&&serialPackPersistenceEnabled()&&input.serialNumbers?.length&&!input.physicalPack)
                fail(409,'SERIAL_PACK_EXPLICIT_MAPPING_REQUIRED','সিরিয়াল পণ্যের প্রকৃত প্যাক ও loose membership দিন');
              if(input.physicalPack){
               await capturePhysicalSerialPackReceiptTx(
                 tx,shopId,line.product_id,received.rows[0].id,
                 input.serialNumbers??[],input.physicalPack,actor.id,
                  g16&&g16SessionHash?{
                    sessionHash:g16SessionHash,authorityEpoch:g16.authorityEpoch
                  }:undefined);
             }
          }catch(e){
            if(e instanceof SerialIntegrityError)fail(409,e.code,e.message);
            throw e;
          }
        }
        cumulative.set(line.id,plan.cumulativeReceivedBaseUnits);
      }
      const complete=all.rows.every(line=>cumulative.get(line.id)===line.ordered_base_units);
      const status=complete?'RECEIVED':'PART_RECEIVED';
      await tx.query('UPDATE purchase_orders SET status=$3,updated_at=now() WHERE shop_id=$1 AND id=$2',
        [shopId,orderId,status]);
      await audit(tx,shopId,actor.id,'RETAIL_PURCHASE_GOODS_RECEIVED',receiptId,{
        orderId,lines:plans.map(x=>({purchaseOrderLineId:x.line.id,receivedBaseUnits:x.plan.receivedBaseUnits})),
        receivedCostMinor:total.toString(),status,payableState:'RECORDED',payableId
      });
      const result={receiptId,orderId,status,totalMinor:total.toString(),
        lines:plans.map(x=>({
          purchaseOrderLineId:x.line.id,receivedBaseUnits:x.plan.receivedBaseUnits,
          receivedCostMinor:x.plan.receiptCostMinor,remainingBaseUnits:x.plan.remainingBaseUnits
        })),payableRecorded:true,payableId,receivedAt:receipt.rows[0].created_at};
      await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',
        [shopId,action,key,JSON.stringify(result)]);
      return {...result,replayed:false};
    });
    return reply.code(response.replayed?200:201).send(response);
  });

  app.get('/api/shops/:shopId/ap-aging',async request=>{
    const shopId=params(request.params);
    await ownerRequest(request,shopId);
    const q=request.query as {asOfDate?:string};
    const asOfDate = typeof q?.asOfDate==='string' && /^\d{4}-\d{2}-\d{2}$/.test(q.asOfDate)
      ? q.asOfDate
      : new Date().toISOString().slice(0,10);
    const summary = await loadSupplierApAging(shopId, asOfDate);
    return {...summary, bySupplier: groupApAgingBySupplier(summary)};
  });

  app.get('/api/shops/:shopId/suppliers/:supplierId/ledger',async request=>{
    const shopId=params(request.params);
    const supplierId=(request.params as {supplierId:string}).supplierId;
    await ownerRequest(request,shopId);
    const q=request.query as {asOfDate?:string};
    const asOfDate = typeof q?.asOfDate==='string' && /^\d{4}-\d{2}-\d{2}$/.test(q.asOfDate)
      ? q.asOfDate
      : new Date().toISOString().slice(0,10);
    return loadSupplierLedger(shopId, supplierId, asOfDate);
  });

  app.get('/api/shops/:shopId/suppliers/:supplierId/statement',async request=>{
    const shopId=params(request.params);
    const supplierId=(request.params as {supplierId:string}).supplierId;
    await ownerRequest(request,shopId);
    const q=request.query as {asOfDate?:string};
    const asOfDate = typeof q?.asOfDate==='string' && /^\d{4}-\d{2}-\d{2}$/.test(q.asOfDate)
      ? q.asOfDate
      : new Date().toISOString().slice(0,10);
    return loadSupplierStatement(shopId, supplierId, asOfDate);
  });
  app.get('/api/shops/:shopId/purchases/:orderId/payables',async request=>{
    const shopId=params(request.params),orderId=resource(request.params,'orderId');
    await ownerRequest(request,shopId);
    return scopedTx(shopId,async tx=>{
      // Independent LATERAL aggregates prevent multiplying payments by returns.
      const r=await tx.query(`SELECT p.id AS "payableId",p.receipt_id AS "receiptId",
        p.supplier_id AS "supplierId",p.original_amount_minor::text AS "originalMinor",
        COALESCE(pay.paid,0)::text AS "paidMinor",
        COALESCE(ret.credited,0)::text AS "creditedMinor",
        COALESCE(ret.credited,0)::text AS "returnCreditMinor",
        COALESCE(alloc.offset,0)::text AS "apOffsetMinor",
        COALESCE(alloc.receivable,0)::text AS "refundReceivableMinor",
        COALESCE(refunds.received,0)::text AS "refundReceivedMinor",
        (COALESCE(alloc.receivable,0)-COALESCE(refunds.received,0))::text AS "refundDueMinor",
        (p.original_amount_minor-COALESCE(pay.paid,0)-COALESCE(alloc.offset,0))::text AS "dueMinor",
        p.created_at AS "createdAt"
        FROM purchase_payables p
        LEFT JOIN LATERAL (
          SELECT SUM(amount_minor) AS paid FROM purchase_supplier_payments
          WHERE shop_id=p.shop_id AND payable_id=p.id
        ) pay ON true
        LEFT JOIN LATERAL (
          SELECT SUM(credit_minor) AS credited FROM purchase_supplier_returns
          WHERE shop_id=p.shop_id AND payable_id=p.id
        ) ret ON true
        LEFT JOIN LATERAL (
          SELECT SUM(ap_offset_minor) AS offset,SUM(receivable_minor) AS receivable
          FROM purchase_supplier_return_allocations WHERE shop_id=p.shop_id AND payable_id=p.id
        ) alloc ON true
        LEFT JOIN LATERAL (
          SELECT SUM(rr.amount_minor) AS received FROM purchase_supplier_refund_receivables c
          JOIN purchase_supplier_refund_receipts rr ON rr.shop_id=c.shop_id AND rr.receivable_id=c.id
          WHERE c.shop_id=p.shop_id AND c.payable_id=p.id
        ) refunds ON true
        WHERE p.shop_id=$1 AND p.order_id=$2
        ORDER BY p.created_at,p.id`,[shopId,orderId]);
      const lines=await tx.query(`SELECT p.id AS "payableId",rl.id AS "receiptLineId",
        pl.product_name AS "productName",pl.sale_unit_code AS "saleUnitCode",
        rl.product_id AS "productId",
        EXISTS(SELECT 1 FROM electronics_product_profiles ep WHERE ep.shop_id=rl.shop_id AND ep.product_id=rl.product_id AND ep.serial_tracking_enabled) AS "serialTracked",
        rl.received_base_units::text AS "receivedBaseUnits",
        rl.received_cost_minor::text AS "receivedCostMinor",
        COALESCE(ret.returned,0)::text AS "returnedBaseUnits"
        FROM purchase_payables p
        JOIN purchase_receipt_lines rl ON rl.shop_id=p.shop_id AND rl.receipt_id=p.receipt_id
        JOIN purchase_order_lines pl ON pl.shop_id=rl.shop_id AND pl.id=rl.purchase_order_line_id
        LEFT JOIN LATERAL (
          SELECT SUM(returned_base_units) AS returned FROM purchase_supplier_returns
          WHERE shop_id=rl.shop_id AND purchase_receipt_line_id=rl.id
        ) ret ON true
        WHERE p.shop_id=$1 AND p.order_id=$2
        ORDER BY p.created_at,rl.id`,[shopId,orderId]);
      const events=await tx.query(`SELECT a.payable_id AS "payableId",a.id AS "allocationId",
        a.return_id AS "returnId",a.ap_offset_minor::text AS "apOffsetMinor",
        a.receivable_minor::text AS "refundReceivableMinor",
        r.credit_minor::text AS "creditMinor",r.recorded_at AS "returnedAt",
        c.id AS "receivableId",COALESCE(refs.received,0)::text AS "refundReceivedMinor",
        (COALESCE(c.amount_minor,0)-COALESCE(refs.received,0))::text AS "refundDueMinor",
        COALESCE(note.status,'AWAITING_NOTE') AS "creditNoteStatus",
        note.supplier_note_reference AS "creditNoteReference"
        FROM purchase_supplier_return_allocations a
        JOIN purchase_supplier_returns r ON r.shop_id=a.shop_id AND r.id=a.return_id
        LEFT JOIN purchase_supplier_refund_receivables c
          ON c.shop_id=a.shop_id AND c.return_allocation_id=a.id
        LEFT JOIN LATERAL (
          SELECT SUM(amount_minor) AS received FROM purchase_supplier_refund_receipts
          WHERE shop_id=c.shop_id AND receivable_id=c.id
        ) refs ON true
        LEFT JOIN LATERAL (
          SELECT status,supplier_note_reference FROM purchase_supplier_credit_note_events
          WHERE shop_id=a.shop_id AND return_allocation_id=a.id
          ORDER BY recorded_at DESC,id DESC LIMIT 1
        ) note ON true
        WHERE a.shop_id=$1 AND a.payable_id IN (
          SELECT id FROM purchase_payables WHERE shop_id=$1 AND order_id=$2
        ) ORDER BY r.recorded_at,r.id`,[shopId,orderId]);
      // No parallel money ledger. Original source rows are returned even when
      // physical confirmation is not admitted; a manual reference never proves bank settlement.
      const ready=g16RuntimeEnabled()&&(await tx.query<{ready:boolean}>(`
        SELECT to_regprocedure('public.g16_confirm_original_supplier_cash(uuid,uuid,text,uuid,uuid,uuid)') IS NOT NULL AS ready`)).rows[0]?.ready===true;
      const cashSettlementEnabled=ready&&(await tx.query<{mode:string}>('SELECT mode FROM g16_shop_authority WHERE shop_id=$1',[shopId])).rows[0]?.mode==='ACTIVE';
      const noncashBranchInstalled=(await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_supplier_noncash_branch_guard()') IS NOT NULL AS ready")).rows[0]?.ready===true;
      const noncashBranchEnabled=await supplierNoncashBranchReady(tx,shopId);
      const noncashBranches=noncashBranchEnabled?(await tx.query('SELECT id,name FROM branches WHERE shop_id=$1 AND active ORDER BY name,id',[shopId])).rows:[];
      const evidenceProjection=ready?`,d.id AS "drawerEventId",d.shift_id AS "shiftId",${noncashBranchInstalled?'COALESCE(d.branch_id,p.settlement_branch_id)':'d.branch_id'} AS "branchId",
        d.cashier_user_id AS "cashierUserId",d.actor_user_id AS "actorUserId",d.recorded_at AS "settledAt"`:
        `,NULL::uuid AS "drawerEventId",NULL::uuid AS "shiftId",${noncashBranchInstalled?'p.settlement_branch_id':'NULL::uuid'} AS "branchId",NULL::uuid AS "cashierUserId",NULL::uuid AS "actorUserId",NULL::timestamptz AS "settledAt"`;
      const paymentJoin=ready?'LEFT JOIN cash_drawer_events d ON d.shop_id=p.shop_id AND d.supplier_payment_id=p.id':'';
      const receiptJoin=ready?'LEFT JOIN cash_drawer_events d ON d.shop_id=p.shop_id AND d.supplier_refund_receipt_id=p.id':'';
      const history=await tx.query(`
        SELECT * FROM (
          SELECT p.id AS "sourceId",p.payable_id AS "payableId",'PAYMENT'::text AS kind,
            p.method,p.amount_minor::text AS "amountMinor",p.reference,p.recorded_by AS "recordedBy",
            p.recorded_at AS "recordedAt",p.recorded_at AS "eventAt" ${evidenceProjection}
          FROM purchase_supplier_payments p JOIN purchase_payables a ON a.shop_id=p.shop_id AND a.id=p.payable_id
          ${paymentJoin} WHERE p.shop_id=$1 AND a.order_id=$2
          UNION ALL
          SELECT p.id,c.payable_id,'REFUND_RECEIPT',p.method,p.amount_minor::text,p.reference,
            p.recorded_by,p.recorded_at,p.received_at ${evidenceProjection}
          FROM purchase_supplier_refund_receipts p JOIN purchase_supplier_refund_receivables c ON c.shop_id=p.shop_id AND c.id=p.receivable_id
          JOIN purchase_payables a ON a.shop_id=c.shop_id AND a.id=c.payable_id
          ${receiptJoin} WHERE p.shop_id=$1 AND a.order_id=$2
        ) h ORDER BY "recordedAt" DESC,"sourceId" LIMIT 2001`,[shopId,orderId]);
      const cashShifts=cashSettlementEnabled?(await tx.query(`
        SELECT s.id,s.branch_id AS "branchId",b.name AS "branchName",s.cashier_user_id AS "cashierUserId",
          u.display_name AS "cashierName"
        FROM cash_shifts s JOIN branches b ON b.shop_id=s.shop_id AND b.id=s.branch_id
        JOIN users u ON u.id=s.cashier_user_id JOIN memberships m ON m.shop_id=s.shop_id AND m.user_id=s.cashier_user_id
        WHERE s.shop_id=$1 AND s.status='OPEN' AND b.active AND m.active AND m.invite_revoked_at IS NULL
          AND (m.role='OWNER' OR (m.role='CASHIER' AND EXISTS(SELECT 1 FROM branch_memberships g
            WHERE g.shop_id=s.shop_id AND g.branch_id=s.branch_id AND g.user_id=s.cashier_user_id AND g.active AND g.revoked_at IS NULL)))
        ORDER BY b.name,u.display_name,s.id`,[shopId])).rows:[];
      const damageReady=commerceDeploymentEnabled('SERIAL_TRACKING','server',process.env)&&(await tx.query<{ready:boolean}>(`SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.purchase_supplier_returns'::regclass AND attname='damaged_quarantine_location_id' AND NOT attisdropped)
        AND EXISTS(SELECT 1 FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE') AS ready`,[shopId])).rows[0]?.ready===true;
      const pharmacyDamageReady=g16RuntimeEnabled()&&(await tx.query<{ready:boolean}>(`SELECT to_regprocedure('public.g16_pharmacy_damaged_supplier_return_ready()') IS NOT NULL
         AND EXISTS(SELECT 1 FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE') AS ready`,[shopId])).rows[0]?.ready===true;
       const pharmacyDamageLocations=pharmacyDamageReady?(await tx.query(`SELECT DISTINCT rl.id AS "receiptLineId",l.id,l.name
         FROM purchase_payables p JOIN purchase_receipt_lines rl ON rl.shop_id=p.shop_id AND rl.receipt_id=p.receipt_id
         JOIN pharmacy_batches b ON b.shop_id=rl.shop_id AND b.purchase_receipt_line_id=rl.id AND b.product_id=rl.product_id
         JOIN g16_pharmacy_lot_location v ON v.shop_id=b.shop_id AND v.batch_id=b.id AND v.product_id=b.product_id
         JOIN inventory_locations l ON l.shop_id=v.shop_id AND l.id=v.source_location_id AND l.active AND l.kind='QUARANTINE'
         WHERE p.shop_id=$1 AND p.order_id=$2 AND v.location_proven AND v.transit_line_id IS NULL
         AND b.saleable_pieces=0 AND b.quarantined_pieces>0
         AND EXISTS(SELECT 1 FROM g16_pharmacy_transfer_lot_receipts h WHERE h.shop_id=b.shop_id AND h.batch_id=b.id AND h.product_id=b.product_id AND h.lane='QUARANTINE' AND h.location_id=l.id)
         ORDER BY l.name,l.id`,[shopId,orderId])).rows:[];
       const pharmacySaleableLocations=pharmacyDamageReady?(await tx.query(`SELECT rl.id AS "receiptLineId",l.id,l.name,b.saleable_pieces::text AS "availableBaseUnits"
          FROM purchase_payables p JOIN purchase_receipt_lines rl ON rl.shop_id=p.shop_id AND rl.receipt_id=p.receipt_id
          JOIN pharmacy_batches b ON b.shop_id=rl.shop_id AND b.purchase_receipt_line_id=rl.id AND b.product_id=rl.product_id
          JOIN g16_pharmacy_lot_location v ON v.shop_id=b.shop_id AND v.batch_id=b.id AND v.product_id=b.product_id
          JOIN inventory_locations l ON l.shop_id=v.shop_id AND l.id=v.source_location_id AND l.active AND l.kind IN('SALEABLE','WAREHOUSE')
          WHERE p.shop_id=$1 AND p.order_id=$2 AND v.location_proven AND v.transit_line_id IS NULL AND b.quarantined_pieces=0 AND b.saleable_pieces>0`,[shopId,orderId])).rows:[];
       const damageLocations=damageReady?(await tx.query(`SELECT DISTINCT rl.id AS "receiptLineId",l.id,l.name
        FROM purchase_payables p JOIN purchase_receipt_lines rl ON rl.shop_id=p.shop_id AND rl.receipt_id=p.receipt_id
        JOIN electronics_serial_units u ON u.shop_id=rl.shop_id AND u.receipt_line_id=rl.id AND u.product_id=rl.product_id
        JOIN electronics_serial_pack_memberships m ON m.shop_id=u.shop_id AND m.unit_id=u.id
        JOIN inventory_locations l ON l.shop_id=u.shop_id AND l.id=u.custody_location_id AND l.id=m.location_id AND l.active AND l.kind='QUARANTINE'
        JOIN electronics_serial_events e ON e.shop_id=u.shop_id AND e.unit_id=u.id AND e.transfer_event_id=u.custody_event_id AND e.event_type='TRANSFER_QUARANTINED'
        WHERE p.shop_id=$1 AND p.order_id=$2 AND u.state='AVAILABLE' AND u.custody_phase='AT_LOCATION'
        ORDER BY l.name,l.id`,[shopId,orderId])).rows:[];
      return {cashSettlementEnabled,drawerEvidenceAvailable:ready,cashShifts,noncashBranchEnabled,noncashBranches,
        settlementHistoryTruncated:history.rows.length>2000,bankSettlementVerified:false,
        payables:r.rows.map(row=>({...row,
        lines:lines.rows.filter(line=>line.payableId===row.payableId).map(line=>({...line,pharmacyReturnLocation:pharmacySaleableLocations.find(d=>d.receiptLineId===line.receiptLineId)??null,damagedReturnLocations:[...damageLocations,...pharmacyDamageLocations].filter(d=>d.receiptLineId===line.receiptLineId).map(({receiptLineId:_,...loc})=>loc)})),
        returns:events.rows.filter(e=>e.payableId===row.payableId),
        settlementHistory:history.rows.slice(0,2000).filter(e=>e.payableId===row.payableId)}))};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.post('/api/shops/:shopId/purchase-payables/:payableId/payments',async(request,reply)=>{
    const shopId=params(request.params),payableId=resource(request.params,'payableId');
    const actor=await ownerRequest(request,shopId,true);
    const body=supplierPaymentInput.parse(request.body),key=methodKey(request);
    const action='PURCHASE_SUPPLIER_PAYMENT_'+payableId;
    const hash=createHash('sha256').update(JSON.stringify({payableId,body})).digest('hex');
    const response=await scopedTx(shopId,async tx=>{
      await lockOwner(tx,shopId,actor.id);
      await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [shopId,action,key,hash]);
      const idem=await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',
        [shopId,action,key]);
      if(!idem.rowCount||idem.rows[0].request_hash!==hash)
        fail(409,'IDEMPOTENCY_MISMATCH','একই পেমেন্ট request ID-তে ভিন্ন তথ্য');
      const settlementBranch=await authorizeSupplierNoncashBranch(tx,request,actor,body.settlementBranchId);
      if(idem.rows[0].response_json)return {...idem.rows[0].response_json,replayed:true};
      // Purchase payables are immutable (SELECT/INSERT only); never grant UPDATE
      // simply to acquire a row lock. The mutable parent PO is the serialization anchor.
      const payable=await tx.query('SELECT id,order_id,original_amount_minor::text FROM purchase_payables WHERE shop_id=$1 AND id=$2',
        [shopId,payableId]);
      if(!payable.rowCount)fail(404,'PAYABLE_NOT_FOUND','সাপ্লায়ারের পাওনা পাওয়া যায়নি');
      await tx.query('SELECT id FROM purchase_orders WHERE shop_id=$1 AND id=$2 FOR UPDATE',
        [shopId,payable.rows[0].order_id]);
      const paid=await tx.query('SELECT COALESCE(SUM(amount_minor),0)::text AS amount FROM purchase_supplier_payments WHERE shop_id=$1 AND payable_id=$2',
        [shopId,payableId]);
      const allocated=await tx.query('SELECT COALESCE(SUM(ap_offset_minor),0)::text AS amount FROM purchase_supplier_return_allocations WHERE shop_id=$1 AND payable_id=$2',
        [shopId,payableId]);
      const due=BigInt(payable.rows[0].original_amount_minor)-BigInt(paid.rows[0].amount)
        -BigInt(allocated.rows[0].amount);
      if(due<=0n||BigInt(body.amountMinor)>due)
        fail(422,'SUPPLIER_OVERPAYMENT','বাকি পাওনার বেশি বা শূন্য পাওনায় পেমেন্ট রেকর্ড করা যায় না');
      const saved=await tx.query(`INSERT INTO purchase_supplier_payments(
        shop_id,payable_id,recorded_by,amount_minor,method,reference${settlementBranch?',settlement_branch_id':''})
        VALUES($1,$2,$3,$4,$5,$6${settlementBranch?',$7':''}) RETURNING id,recorded_at`,
        [shopId,payableId,actor.id,body.amountMinor,body.method,body.reference,...(settlementBranch?[settlementBranch]:[])]);
      const cashSettlement=body.physicalCash?await confirmSupplierCash(tx,request,actor,body.physicalCash.shiftId,{paymentId:saved.rows[0].id},String(body.amountMinor)):null;
      await audit(tx,shopId,actor.id,'RETAIL_SUPPLIER_MANUAL_PAYMENT_RECORDED',saved.rows[0].id,{
        payableId,amountMinor:body.amountMinor,method:body.method,recordedOnly:true,
        ...(settlementBranch?{settlementBranchId:settlementBranch}:{}),
        ...(cashSettlement?{cashSettlement,drawerPosted:true,bankPosted:false}:{})
      });
      const result={paymentId:saved.rows[0].id,payableId,paidMinor:String(body.amountMinor),
        remainingDueMinor:(due-BigInt(body.amountMinor)).toString(),recordedOnly:true,
        recordedAt:saved.rows[0].recorded_at,...(settlementBranch?{settlementBranchId:settlementBranch,bankPosted:false,drawerPosted:false}:{}),...(cashSettlement?{cashSettlement,drawerPosted:true,bankPosted:false}:{})};
      await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',
        [shopId,action,key,JSON.stringify(result)]);
      return {...result,replayed:false};
    });
    return reply.code(response.replayed?200:201).send(response);
  });

  // Recorded supplier return: removes ONLY unreserved physical stock, creates an
  // immutable payable credit, and never claims a refund of an earlier payment.
  app.post('/api/shops/:shopId/purchase-payables/:payableId/returns',async(request,reply)=>{
    const shopId=params(request.params),payableId=resource(request.params,'payableId');
    const actor=await ownerRequest(request,shopId,true);
    const body=supplierReturnInput.parse(request.body),key=methodKey(request);
    const action='PURCHASE_SUPPLIER_RETURN_'+payableId;
    const hash=createHash('sha256').update(JSON.stringify({payableId,body})).digest('hex');
    const response=await scopedTx(shopId,async tx=>{
      await lockOwner(tx,shopId,actor.id);
      await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [shopId,action,key,hash]);
      const idem=await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',
        [shopId,action,key]);
      if(!idem.rowCount||idem.rows[0].request_hash!==hash)
        fail(409,'IDEMPOTENCY_MISMATCH','একই রিটার্ন request ID-তে ভিন্ন তথ্য');
      if(idem.rows[0].response_json)return {...idem.rows[0].response_json,replayed:true};
      const supplierReturnEpoch=await resolveG16SupplierReturnTx(tx,shopId);
      const payable=await tx.query('SELECT id,receipt_id,order_id,supplier_id,original_amount_minor::text FROM purchase_payables WHERE shop_id=$1 AND id=$2',
        [shopId,payableId]);
      if(!payable.rowCount)fail(404,'PAYABLE_NOT_FOUND','সাপ্লায়ারের পাওনা পাওয়া যায়নি');
      // Same mutable PO lock is the serialization anchor for payment, receipt and
      // supplier return. Immutable payable/receipt rows retain SELECT/INSERT only.
      await tx.query('SELECT id FROM purchase_orders WHERE shop_id=$1 AND id=$2 FOR UPDATE',
        [shopId,payable.rows[0].order_id]);
      const line=await tx.query<{
        id:string;product_id:string;sale_unit_code:UnitCode;
        received_base_units:string;received_cost_minor:string;
      }>(`SELECT rl.id,rl.product_id,pl.sale_unit_code,
        rl.received_base_units::text,rl.received_cost_minor::text
        FROM purchase_receipt_lines rl
        JOIN purchase_order_lines pl ON pl.shop_id=rl.shop_id AND pl.id=rl.purchase_order_line_id
        WHERE rl.shop_id=$1 AND rl.receipt_id=$2 AND rl.id=$3`,
        [shopId,payable.rows[0].receipt_id,body.purchaseReceiptLineId]);
      if(!line.rowCount)fail(422,'RETURN_RECEIPT_MISMATCH','এই পাওনার রিসিভিং লাইন নয়');
      const previous=await tx.query(`SELECT COALESCE(SUM(returned_base_units),0)::text AS quantity
        FROM purchase_supplier_returns WHERE shop_id=$1 AND payable_id=$2 AND purchase_receipt_line_id=$3`,
        [shopId,payableId,body.purchaseReceiptLineId]);
      const returnLine={
        receivedBaseUnits:line.rows[0].received_base_units,
        receivedCostMinor:line.rows[0].received_cost_minor,
        returnedBeforeBaseUnits:previous.rows[0].quantity,
        returnBaseUnits:body.returnBaseUnits
      };
      const plan=domainGuard(()=>planSupplierReturnCredit(returnLine));
      // Each independent aggregate is scoped to this payable. Do not join raw
      // payments/returns/receipts into a row-multiplying cartesian product.
      // The existing purchase_orders FOR UPDATE lock serializes all postings.
      const ledger=await tx.query<{
        paidMinor:string;apOffsetMinor:string;receivableMinor:string;
        receivedMinor:string;creditedMinor:string;
      }>(`SELECT
        (SELECT COALESCE(SUM(amount_minor),0)::text FROM purchase_supplier_payments
          WHERE shop_id=$1 AND payable_id=$2) AS "paidMinor",
        (SELECT COALESCE(SUM(ap_offset_minor),0)::text FROM purchase_supplier_return_allocations
          WHERE shop_id=$1 AND payable_id=$2) AS "apOffsetMinor",
        (SELECT COALESCE(SUM(receivable_minor),0)::text FROM purchase_supplier_return_allocations
          WHERE shop_id=$1 AND payable_id=$2) AS "receivableMinor",
        (SELECT COALESCE(SUM(f.amount_minor),0)::text FROM purchase_supplier_refund_receipts f
          JOIN purchase_supplier_refund_receivables c
            ON c.shop_id=f.shop_id AND c.id=f.receivable_id
          WHERE c.shop_id=$1 AND c.payable_id=$2) AS "receivedMinor",
        (SELECT COALESCE(SUM(credit_minor),0)::text FROM purchase_supplier_returns
          WHERE shop_id=$1 AND payable_id=$2) AS "creditedMinor"`,
        [shopId,payableId]);
      // The stronger pure planner rejects mismatched historic allocations,
      // excess refund receipts, invalid cumulative returns and unsafe money.
      // Failed checks roll back the same idempotency/stock/finance transaction.
      let split!:{
        dueBeforeMinor:string;apOffsetMinor:string;
        refundReceivableMinor:string;remainingDueMinor:string;
      };
      try{
        const history=ledger.rows[0];
        const proposal=planSupplierPaidReturnAllocation({
          originalMinor:payable.rows[0].original_amount_minor,
          paidMinor:history.paidMinor,
          apOffsetBeforeMinor:history.apOffsetMinor,
          refundReceivableBeforeMinor:history.receivableMinor,
          refundReceivedBeforeMinor:history.receivedMinor,
          creditedBeforeMinor:history.creditedMinor,
          returnLine
        });
        if(proposal.creditedMinor!==plan.creditMinor)
          throw new RangeError('physical return planner disagreement');
        split={
          dueBeforeMinor:proposal.dueBeforeMinor,
          apOffsetMinor:proposal.apOffsetMinor,
          refundReceivableMinor:proposal.refundReceivableMinor,
          remainingDueMinor:proposal.dueAfterMinor
        };
      }catch{fail(409,'SUPPLIER_AP_LEDGER_INCONSISTENT','Supplier payable ledger যাচাই প্রয়োজন');}
      const product=await tx.query<{
        stock_on_hand:string;reserved_pieces:string;track_stock:boolean;unit_code:UnitCode;
      }>(`SELECT stock_on_hand::text,reserved_pieces::text,track_stock,unit_code
        FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE`,
        [shopId,line.rows[0].product_id]);
      const stock=product.rows[0];
      if(!stock||!stock.track_stock||stock.unit_code!==line.rows[0].sale_unit_code)
        fail(409,'RETURN_STOCK_UNAVAILABLE','পণ্যের স্টক ট্র্যাকিং বা ইউনিট পরিবর্তিত হয়েছে');
      const quantity=BigInt(body.returnBaseUnits),before=BigInt(stock.stock_on_hand);
      if(before-BigInt(stock.reserved_pieces)<quantity)
        fail(422,'RETURN_RESERVED_STOCK','ফেরত দেওয়ার মতো রিজার্ভমুক্ত স্টক নেই');
      const after=(before-quantity).toString();
      const serialPolicy=await tx.query<{tracked:boolean;ready:boolean}>(`SELECT
        EXISTS(SELECT 1 FROM electronics_product_profiles WHERE shop_id=$1 AND product_id=$2 AND serial_tracking_enabled) AS tracked,
        to_regprocedure('public.g16_serial_supplier_return_history_guard()') IS NOT NULL AS ready`,[shopId,line.rows[0].product_id]);
      const tracked=serialPolicy.rows[0]?.tracked===true;
      if(tracked&&(!supplierReturnEpoch||!serialPolicy.rows[0]?.ready))fail(409,'G16_SERIAL_SUPPLIER_RETURN_NOT_CERTIFIED','Exact supplier return custody unavailable');
      if(!tracked&&body.serialNumbers?.length)fail(422,'SERIAL_TRACKING_DISABLED','Untracked product cannot accept serial numbers');
      const damagedLocation=body.damagedQuarantineLocationId;
       const pharmacySource=body.pharmacySourceLocationId;
       const pharmacyLocatedReady=!!supplierReturnEpoch&&!tracked&&(await tx.query<{ready:boolean}>(`SELECT to_regprocedure('public.g16_pharmacy_damaged_supplier_return_ready()') IS NOT NULL
         AND EXISTS(SELECT 1 FROM pharmacy_product_controls WHERE shop_id=$1 AND product_id=$2) AS ready`,[shopId,line.rows[0].product_id])).rows[0]?.ready===true;
       if(pharmacySource&&(!pharmacyLocatedReady||damagedLocation))fail(422,'PHARMACY_SUPPLIER_RETURN_SOURCE_INVALID','Exact medicine return source is unavailable');
       if(pharmacyLocatedReady&&!damagedLocation){
         // Exact original batch claims are additive to the existing stock writer.
          // Product FOR UPDATE above serializes competing reservations.
          const claimsReady=(await tx.query<{ready:boolean}>(
            "SELECT to_regclass('public.pharmacy_g16_batch_claims') IS NOT NULL AS ready")).rows[0]?.ready===true;
          const freeLotGuard=claimsReady
            ? `b.saleable_pieces-COALESCE((SELECT SUM(c.reserved_base)
               FROM pharmacy_g16_batch_claims c WHERE c.shop_id=b.shop_id
                 AND c.product_id=b.product_id AND c.batch_id=b.id),0)>=$4::bigint`
            : 'b.saleable_pieces>=$4::bigint';
          const current=(await tx.query(`SELECT v.source_location_id,v.original_grn_location_id FROM g16_pharmacy_lot_location v
            JOIN pharmacy_batches b ON b.shop_id=v.shop_id AND b.id=v.batch_id AND b.product_id=v.product_id
            WHERE b.shop_id=$1 AND b.product_id=$2 AND b.purchase_receipt_line_id=$3
            AND v.location_proven AND v.transit_line_id IS NULL AND b.quarantined_pieces=0 AND ${freeLotGuard}`,[shopId,line.rows[0].product_id,body.purchaseReceiptLineId,body.returnBaseUnits])).rows;
         if(current.length!==1||!current[0].source_location_id||
           (pharmacySource?pharmacySource!==current[0].source_location_id:current[0].source_location_id!==current[0].original_grn_location_id))
           fail(409,'PHARMACY_SUPPLIER_RETURN_SOURCE_CHANGED','Select the current verified medicine batch location');
       }
      if(!!damagedLocation!==!!body.damageInspectionEvidence)fail(422,'G16_SUPPLIER_RETURN_DAMAGE_EVIDENCE_REQUIRED','Location and inspection evidence required together');
      if(damagedLocation){
        if((!tracked&&!pharmacyLocatedReady)||!supplierReturnEpoch)fail(409,'G16_SUPPLIER_RETURN_QUARANTINE_SERIAL_REQUIRED','Exact quarantine return unavailable');
        const ready=await tx.query<{ready:boolean}>("SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.purchase_supplier_returns'::regclass AND attname='damaged_quarantine_location_id' AND NOT attisdropped) AS ready");
        if(!ready.rows[0]?.ready)fail(409,'G16_SUPPLIER_RETURN_DAMAGE_SCHEMA_PENDING','Damaged return writer unavailable');
      }
      const selectedPacks=body.physicalPackIds??[];
      let physicalKeys:string[]=[];
      if(selectedPacks.length){
        if(!tracked||!supplierReturnEpoch||!sealedPackSalesEnabled())fail(409,'G16_SUPPLIER_PACK_RETURN_DISABLED','Exact sealed supplier return unavailable');
        const ready=await tx.query<{ready:boolean}>("SELECT to_regprocedure('public.g16_supplier_pack_member(uuid,uuid,uuid)') IS NOT NULL AS ready");
        if(!ready.rows[0]?.ready)fail(409,'G16_SUPPLIER_PACK_RETURN_SCHEMA_PENDING','Exact pack writer unavailable');
        if(new Set(selectedPacks).size!==selectedPacks.length)fail(409,'G16_SUPPLIER_RETURN_DUPLICATE_PACK','Select distinct physical packs');
        const members=await tx.query<{serial_key:string}>(`SELECT u.serial_key FROM electronics_serial_pack_memberships m
          JOIN electronics_serial_pack_containers b ON b.shop_id=m.shop_id AND b.id=m.box_id AND b.kind='BOX' AND b.state='SEALED'
          JOIN electronics_serial_pack_containers c ON c.shop_id=b.shop_id AND c.id=COALESCE(b.parent_carton_id,b.id)
          JOIN electronics_serial_units u ON u.shop_id=m.shop_id AND u.id=m.unit_id AND u.product_id=m.product_id AND u.receipt_line_id=m.receipt_line_id
          WHERE m.shop_id=$1 AND m.product_id=$2 AND m.receipt_line_id=$3 AND c.id=ANY($4::uuid[]) AND c.state='SEALED' AND c.parent_carton_id IS NULL
          AND u.state='AVAILABLE' AND u.custody_phase IN ('ORIGIN','AT_LOCATION') AND coalesce(u.custody_location_id,m.location_id)=m.location_id
           AND (($5::uuid IS NOT NULL AND m.location_id=$5) OR ($5::uuid IS NULL AND EXISTS(SELECT 1 FROM stock_movements s WHERE s.shop_id=m.shop_id AND s.product_id=m.product_id AND s.purchase_receipt_line_id=m.receipt_line_id AND s.kind='PURCHASE' AND s.location_id=m.location_id)))
           ORDER BY u.serial_key`,[shopId,line.rows[0].product_id,body.purchaseReceiptLineId,selectedPacks,damagedLocation??null]);
        physicalKeys=members.rows.map(x=>x.serial_key);
        if(!physicalKeys.length)fail(409,'G16_SUPPLIER_RETURN_PACK_NOT_AVAILABLE','Original sealed pack unavailable');
      }
      const serialKeys=tracked?verifySerialBatch([...(body.serialNumbers??[]),...physicalKeys],body.returnBaseUnits):[];
      const saved=await tx.query(`INSERT INTO purchase_supplier_returns(
        shop_id,payable_id,receipt_id,purchase_receipt_line_id,product_id,
        returned_base_units,credit_minor,stock_before,stock_after,reason,reference,recorded_by${tracked?',serial_keys':''}${selectedPacks.length?',physical_pack_ids':''}${damagedLocation?',damaged_quarantine_location_id,damage_inspection_evidence':''})
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12${tracked?',$13::text[]':''}${selectedPacks.length?',$14::uuid[]':''}${damagedLocation?selectedPacks.length?',$15::uuid,$16':tracked?',$14::uuid,$15':',$13::uuid,$14':''}) RETURNING id,recorded_at`,
        [shopId,payableId,payable.rows[0].receipt_id,body.purchaseReceiptLineId,line.rows[0].product_id,
          body.returnBaseUnits,plan.creditMinor,before.toString(),after,body.reason,body.reference,actor.id,...(tracked?[serialKeys]:[]),...(selectedPacks.length?[selectedPacks]:[]),...(damagedLocation?[damagedLocation,body.damageInspectionEvidence]:[])]);
      const allocation=await tx.query(`INSERT INTO purchase_supplier_return_allocations
        (shop_id,return_id,payable_id,ap_offset_minor,receivable_minor,created_by)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
        [shopId,saved.rows[0].id,payableId,split.apOffsetMinor,split.refundReceivableMinor,actor.id]);
      let refundReceivableId:string|null=null;
      if(BigInt(split.refundReceivableMinor)>0n){
        const claim=await tx.query(`INSERT INTO purchase_supplier_refund_receivables
          (shop_id,return_allocation_id,payable_id,supplier_id,amount_minor,created_by)
          VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
          [shopId,allocation.rows[0].id,payableId,payable.rows[0].supplier_id,
            split.refundReceivableMinor,actor.id]);
        refundReceivableId=claim.rows[0].id;
      }
      let returnedLocationId:string|null=null;
      if(supplierReturnEpoch){
        const sessionHash=request.cookies[cookieName]?sessionTokenHash(request.cookies[cookieName]!):null;
        returnedLocationId=await postG16CanonicalSupplierReturnTx(tx,shopId,saved.rows[0].id,actor,sessionHash,supplierReturnEpoch);
         if(pharmacySource&&returnedLocationId!==pharmacySource)fail(409,'PHARMACY_SUPPLIER_RETURN_SOURCE_CHANGED','Medicine return location changed; retry with current source');
      }else{
      const updated=await tx.query(`UPDATE catalog_products SET stock_on_hand=$3,updated_at=now()
        WHERE shop_id=$1 AND id=$2 AND stock_on_hand=$4 AND stock_on_hand-reserved_pieces >= $5 RETURNING id`,
        [shopId,line.rows[0].product_id,after,before.toString(),body.returnBaseUnits]);
      if(updated.rowCount!==1)fail(409,'RETURN_STOCK_CHANGED','স্টক পরিবর্তিত হয়েছে; একই অনুরোধ পুনরায় চেষ্টা করুন');
      await tx.query(`INSERT INTO stock_movements(
        shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,
        reason,purchase_supplier_return_id)
        VALUES($1,$2,$3,'SUPPLIER_RETURN',$4,$5,$6,$7,$8)`,
        [shopId,line.rows[0].product_id,actor.id,'-'+body.returnBaseUnits,
          before.toString(),after,'সাপ্লায়ারকে পণ্য ফেরত',saved.rows[0].id]);
      }
      await audit(tx,shopId,actor.id,'RETAIL_SUPPLIER_PURCHASE_RETURN',saved.rows[0].id,{
        payableId,receiptLineId:body.purchaseReceiptLineId,returnedBaseUnits:body.returnBaseUnits,
        creditMinor:plan.creditMinor,priorDueMinor:split.dueBeforeMinor,reason:body.reason,
        apOffsetMinor:split.apOffsetMinor,refundReceivableMinor:split.refundReceivableMinor,
        refundReceivableId,bankRefundRecorded:false,receivedMoney:false,...(tracked?{serialNumbers:serialKeys}:{}),...(selectedPacks.length?{physicalPackIds:selectedPacks}:{}),...(returnedLocationId?{returnedLocationId}:{}),...(damagedLocation?{damagedQuarantineLocationId:damagedLocation,damageInspectionEvidence:body.damageInspectionEvidence}:{})
      });
      const result={returnId:saved.rows[0].id,payableId,receiptLineId:body.purchaseReceiptLineId,
        returnedBaseUnits:body.returnBaseUnits,creditMinor:plan.creditMinor,
        apOffsetMinor:split.apOffsetMinor,refundReceivableMinor:split.refundReceivableMinor,
        refundReceivableId,remainingDueMinor:split.remainingDueMinor,
        receivedMoney:false,bankRefundRecorded:false,returnedAt:saved.rows[0].recorded_at,...(tracked?{serialNumbers:serialKeys}:{}),...(selectedPacks.length?{physicalPackIds:selectedPacks}:{}),...(returnedLocationId?{returnedLocationId}:{}),...(damagedLocation?{damagedQuarantineLocationId:damagedLocation,damageInspectionEvidence:body.damageInspectionEvidence}:{})};
      await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',
        [shopId,action,key,JSON.stringify(result)]);
      return {...result,replayed:false};
    });
    return reply.code(response.replayed?200:201).send(response);
  });

  // Documentary note on a physical return, including AP-only credits. No cash effect.
  app.post('/api/shops/:shopId/purchase-supplier-returns/:returnId/credit-notes',async(request,reply)=>{
    const shopId=params(request.params),returnId=resource(request.params,'returnId');
    const actor=await ownerRequest(request,shopId,true),body=supplierCreditNoteInput.parse(request.body);
    const key=methodKey(request),action='PURCHASE_SUPPLIER_CREDIT_NOTE_'+returnId;
    const hash=createHash('sha256').update(JSON.stringify({returnId,body})).digest('hex');
    const result=await scopedTx(shopId,async tx=>{
      await lockOwner(tx,shopId,actor.id);
      await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [shopId,action,key,hash]);
      const idem=await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',
        [shopId,action,key]);
      if(!idem.rowCount||idem.rows[0].request_hash!==hash)
        fail(409,'IDEMPOTENCY_MISMATCH','একই Credit Note request-এ আলাদা তথ্য');
      if(idem.rows[0].response_json)return {...idem.rows[0].response_json,replayed:true};
      const source=await tx.query(`SELECT a.id AS allocation_id,a.payable_id,p.order_id
        FROM purchase_supplier_return_allocations a
        JOIN purchase_payables p ON p.shop_id=a.shop_id AND p.id=a.payable_id
        WHERE a.shop_id=$1 AND a.return_id=$2`,[shopId,returnId]);
      if(!source.rowCount)fail(404,'SUPPLIER_RETURN_NOT_FOUND','এই দোকানের রিটার্ন পাওয়া যায়নি');
      await tx.query('SELECT id FROM purchase_orders WHERE shop_id=$1 AND id=$2 FOR UPDATE',
        [shopId,source.rows[0].order_id]);
      if(body.issuedOn){
        const day=new Date(body.issuedOn+'T00:00:00Z');
        if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==body.issuedOn||
          day.getTime()>Date.now()+86400000)
          fail(422,'INVALID_CREDIT_NOTE_DATE','সঠিক Credit Note তারিখ দিন');
      }
      const duplicate=await tx.query(`SELECT id FROM purchase_supplier_credit_note_events
        WHERE shop_id=$1 AND return_allocation_id=$2 AND supplier_note_reference=$3 AND status=$4`,
        [shopId,source.rows[0].allocation_id,body.supplierNoteReference,body.status]);
      if(duplicate.rowCount)fail(409,'CREDIT_NOTE_DUPLICATE','একই নোটের এই অবস্থা আগে রেকর্ড হয়েছে');
      const claim=await tx.query('SELECT id FROM purchase_supplier_refund_receivables WHERE shop_id=$1 AND return_allocation_id=$2',
        [shopId,source.rows[0].allocation_id]);
      const saved=await tx.query(`INSERT INTO purchase_supplier_credit_note_events
        (shop_id,return_allocation_id,return_id,receivable_id,supplier_note_reference,status,issued_on,detail,recorded_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,recorded_at`,
        [shopId,source.rows[0].allocation_id,returnId,claim.rows[0]?.id??null,
          body.supplierNoteReference,body.status,body.issuedOn,body.detail,actor.id]);
      await audit(tx,shopId,actor.id,'RETAIL_SUPPLIER_CREDIT_NOTE_EVENT',saved.rows[0].id,
        {returnId,status:body.status,supplierNoteReference:body.supplierNoteReference,receivedMoney:false});
      const response={eventId:saved.rows[0].id,returnId,status:body.status,
        receivableId:claim.rows[0]?.id??null,receivedMoney:false,recordedAt:saved.rows[0].recorded_at};
      await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',
        [shopId,action,key,JSON.stringify(response)]);
      return {...response,replayed:false};
    });
    return reply.code(result.replayed?200:201).send(result);
  });

  // Original supplier refund receipt. Optional explicitly confirmed current cash is linked to its original drawer event in the same transaction.
  app.post('/api/shops/:shopId/supplier-refund-receivables/:receivableId/receipts',async(request,reply)=>{
    const shopId=params(request.params),receivableId=resource(request.params,'receivableId');
    const actor=await ownerRequest(request,shopId,true),body=supplierRefundReceiptInput.parse(request.body);
    const key=methodKey(request),action='SUPPLIER_REFUND_RECEIPT_'+receivableId;
    const hash=createHash('sha256').update(JSON.stringify({receivableId,body})).digest('hex');
    const result=await scopedTx(shopId,async tx=>{
      await lockOwner(tx,shopId,actor.id);
      await tx.query('INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [shopId,action,key,hash]);
      const idem=await tx.query('SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action=$2 AND idem_key=$3 FOR UPDATE',
        [shopId,action,key]);
      if(!idem.rowCount||idem.rows[0].request_hash!==hash)
        fail(409,'IDEMPOTENCY_MISMATCH','একই Supplier Refund request-এ আলাদা তথ্য');
      const settlementBranch=await authorizeSupplierNoncashBranch(tx,request,actor,body.settlementBranchId);
      if(idem.rows[0].response_json)return {...idem.rows[0].response_json,replayed:true};
      const claim=await tx.query(`SELECT c.id,c.amount_minor::text,c.created_at,p.order_id
        FROM purchase_supplier_refund_receivables c
        JOIN purchase_payables p ON p.shop_id=c.shop_id AND p.id=c.payable_id
        WHERE c.shop_id=$1 AND c.id=$2`,[shopId,receivableId]);
      if(!claim.rowCount)fail(404,'REFUND_CLAIM_NOT_FOUND','এই দোকানের সাপ্লায়ার রিফান্ড পাওনা নেই');
      await tx.query('SELECT id FROM purchase_orders WHERE shop_id=$1 AND id=$2 FOR UPDATE',
        [shopId,claim.rows[0].order_id]);
      const receivedAt=new Date(body.receivedAt).getTime();
      if(!Number.isFinite(receivedAt)||receivedAt<Date.parse(claim.rows[0].created_at)||
        receivedAt>Date.now()+300000)
        fail(422,'INVALID_REFUND_DATE','ফেরত টাকা প্রাপ্তির তারিখ রিটার্নের আগে বা ভবিষ্যতে হতে পারে না');
      const previous=await tx.query(`SELECT COALESCE(SUM(amount_minor),0)::text AS amount
        FROM purchase_supplier_refund_receipts WHERE shop_id=$1 AND receivable_id=$2`,
        [shopId,receivableId]);
      let remaining!:string;
      try{
        checkedSupplierMoney(body.amountMinor);
        remaining=remainingSupplierRefund({claimMinor:claim.rows[0].amount_minor,
          receivedMinor:previous.rows[0].amount,newReceiptMinor:body.amountMinor});
      }catch{fail(422,'SUPPLIER_REFUND_OVER_RECEIPT','ফেরত পাওনার বেশি টাকা রেকর্ড করা যাবে না');}
      const saved=await tx.query(`INSERT INTO purchase_supplier_refund_receipts
        (shop_id,receivable_id,amount_minor,method,reference,received_at,recorded_by,recorded_only${settlementBranch?',settlement_branch_id':''})
        VALUES($1,$2,$3,$4,$5,$6,$7,true${settlementBranch?',$8':''}) RETURNING id,recorded_at`,
        [shopId,receivableId,body.amountMinor,body.method,body.reference,body.receivedAt,actor.id,...(settlementBranch?[settlementBranch]:[])]);
      const cashSettlement=body.physicalCash?await confirmSupplierCash(tx,request,actor,body.physicalCash.shiftId,{receiptId:saved.rows[0].id},body.amountMinor):null;
      await audit(tx,shopId,actor.id,'RETAIL_SUPPLIER_REFUND_RECORDED_ONLY',saved.rows[0].id,
        {receivableId,amountMinor:body.amountMinor,method:body.method,recordedOnly:true,
          bankPosted:false,drawerPosted:!!cashSettlement,...(settlementBranch?{settlementBranchId:settlementBranch}:{}),...(cashSettlement?{cashSettlement}:{})});
      const response={refundReceiptId:saved.rows[0].id,receivableId,
        receivedMinor:body.amountMinor,remainingRefundDueMinor:remaining,recordedOnly:true,
        bankPosted:false,drawerPosted:!!cashSettlement,recordedAt:saved.rows[0].recorded_at,
        ...(settlementBranch?{settlementBranchId:settlementBranch}:{}),...(cashSettlement?{cashSettlement}:{})};
      await tx.query('UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action=$2 AND idem_key=$3',
        [shopId,action,key,JSON.stringify(response)]);
      return {...response,replayed:false};
    });
    return reply.code(result.replayed?200:201).send(result);
  });

  for(const action of ['confirm','cancel'] as const){
    app.post('/api/shops/:shopId/purchases/:orderId/'+action,async request=>{
      const shopId=params(request.params),orderId=resource(request.params,'orderId');
      const actor=await ownerRequest(request,shopId,true);
      return scopedTx(shopId,async tx=>{
        await lockOwner(tx,shopId,actor.id);
        const r=await tx.query('SELECT id,status,supplier_id FROM purchase_orders WHERE shop_id=$1 AND id=$2 FOR UPDATE',
          [shopId,orderId]);
        if(!r.rowCount)fail(404,'PURCHASE_NOT_FOUND','Purchase Order পাওয়া যায়নি');
        const status=r.rows[0].status as string,desired=action==='confirm'?'ORDERED':'CANCELLED';
        if(status===desired)return {orderId,status:desired,replayed:true};
        if(status!=='DRAFT')fail(409,'PURCHASE_LOCKED','এই Purchase Order-এর অবস্থা পরিবর্তন করা যাবে না');
        if(action==='confirm'){
          const supplier=await tx.query('SELECT active FROM retail_suppliers WHERE shop_id=$1 AND id=$2 FOR SHARE',
            [shopId,r.rows[0].supplier_id]);
          if(!supplier.rowCount||!supplier.rows[0].active)
            fail(409,'SUPPLIER_INACTIVE','নিষ্ক্রিয় Supplier-এর Purchase Order নিশ্চিত করা যাবে না');
        }
        await tx.query(`UPDATE purchase_orders
          SET status=$3,confirmed_by=CASE WHEN $3='ORDERED' THEN $4::uuid ELSE confirmed_by END,
          confirmed_at=CASE WHEN $3='ORDERED' THEN now() ELSE confirmed_at END,updated_at=now()
          WHERE shop_id=$1 AND id=$2`,[shopId,orderId,desired,actor.id]);
        await audit(tx,shopId,actor.id,action==='confirm'?'RETAIL_PURCHASE_ORDER_CONFIRMED':'RETAIL_PURCHASE_ORDER_CANCELLED',
          orderId,{priorStatus:status,status:desired,stockEffect:'NONE',paymentEffect:'NONE'});
        return {orderId,status:desired,replayed:false};
      });
    });
  }
}
