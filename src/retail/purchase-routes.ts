import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {actorFromRequest,shopActor,activeSubscription,type ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';
import {
  purchaseShopId,supplierInput,supplierUpdate,supplierListQuery,purchaseDraftInput,
  purchaseListQuery,idempotencyKey,purchaseLineAmounts
} from './purchase-schema.js';
import type {UnitCode} from '../../shared/quantity-units.js';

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
const params=(raw:unknown)=>purchaseShopId.parse((raw as {shopId?:unknown}).shopId);
const resource=(raw:unknown,key:'supplierId'|'orderId')=>purchaseShopId.parse((raw as Record<string,unknown>)[key]);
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
  const lines=await tx.query(`SELECT product_id AS "productId",line_no AS "lineNo",
    product_name AS "productName",sale_unit_code AS "saleUnitCode",
    package_label AS "packageLabel",pack_quantity::text AS "packQuantity",
    base_units_per_pack::text AS "baseUnitsPerPack",
    ordered_base_units::text AS "orderedBaseUnits",unit_cost_minor::text AS "unitCostMinor",
    line_total_minor::text AS "lineTotalMinor"
    FROM purchase_order_lines WHERE shop_id=$1 AND purchase_order_id=$2 ORDER BY line_no`,[shopId,orderId]);
  return {...result.rows[0],lines:lines.rows};
}

export function registerSupplierPurchaseRoutes(app:FastifyInstance):void{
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
    return scopedTx(shopId,async tx=>({order:await getOrder(tx,shopId,orderId)}),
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
