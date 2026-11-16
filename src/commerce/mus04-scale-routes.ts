import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z} from 'zod';
import type {PoolClient} from 'pg';
import {actorFromRequest,shopActor,activeSubscription,type ShopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';
import {resolveScaleLabelTx} from './mus04-scale-scan.js';

const params=z.strictObject({shopId:z.string().uuid()});
const bindParams=params.extend({prefix:z.string().regex(/^[0-9]{2,4}$/)});
const scanParams=params.extend({barcode:z.string().regex(/^[0-9]{13}$/)});
const config=z.strictObject({
  prefix:z.string().regex(/^[0-9]{2,4}$/),
  pluDigits:z.number().int().min(3).max(7),
  valueDigits:z.number().int().min(3).max(7),
  valueKind:z.enum(['WEIGHT','PRICE']),
  valueDecimals:z.number().int().min(0).max(3),
  unitCode:z.enum(['KG','G','L','ML','M','CM']).nullable(),
  maxBaseUnits:z.string().regex(/^[1-9][0-9]{0,9}$/),
  reason:z.string().trim().min(8).max(240)
}).superRefine((v,ctx)=>{
  if(v.prefix.length+v.pluDigits+v.valueDigits!==12||
    (v.valueKind==='WEIGHT'&&!v.unitCode)||
    (v.valueKind==='PRICE'&&v.unitCode))
    ctx.addIssue({code:'custom',message:'Invalid EAN13 layout or unit'});
});
const binding=z.strictObject({
  plu:z.string().regex(/^[0-9]{3,7}$/),
  productId:z.string().uuid(),
  reason:z.string().trim().min(8).max(240)
});
const err=(status:number,code:string):never=>{throw new HttpError(status,code,code);};
async function member(request:FastifyRequest,shopId:string,owner=false):Promise<ShopActor>{
  if(process.env.NODE_ENV==='production'&&process.env.ENABLE_MUS04_SCALE!=='true')
    return err(404,'SCALE_NOT_ACTIVATED');
  if(!await actorFromRequest(request))return err(401,'NOT_AUTHENTICATED');
  const result=await shopActor(request,shopId);
  if(!result||owner&&result.role!=='OWNER')return err(403,'SCALE_FORBIDDEN');
  if(!activeSubscription(result))return err(403,'SUBSCRIPTION_EXPIRED');
  return result;
}
async function txMember(tx:PoolClient,actor:ShopActor,owner=false){
  const q=await tx.query<{active:boolean;role:string;subscription_mode:string;
    subscription_disabled_at:Date|null;active_until:Date;invite_revoked_at:Date|null}>(
    `SELECT m.active,m.role,m.invite_revoked_at,s.subscription_mode,
     s.subscription_disabled_at,s.active_until
     FROM memberships m JOIN shops s ON s.id=m.shop_id
     WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE OF m,s`,
    [actor.shopId,actor.id]);
  const m=q.rows[0];
  if(!m?.active||m.invite_revoked_at||owner&&m.role!=='OWNER')
    err(403,'SCALE_MEMBER_REVOKED');
  if(m.subscription_disabled_at||m.subscription_mode!=='ONGOING'&&
     new Date(m.active_until).getTime()<=Date.now())err(403,'SUBSCRIPTION_EXPIRED');
}
export async function registerScaleRoutes(app:FastifyInstance){
  app.get('/api/shops/:shopId/scale/formats',async request=>{
    const {shopId}=params.parse(request.params);
    const actor=await member(request,shopId,true);
    return scopedTx(shopId,async tx=>{
      await txMember(tx,actor,true);
      const formats=await tx.query(
        `SELECT prefix,plu_digits,value_digits,value_kind,value_decimals,
          unit_code,max_base_units::text,active,created_at
         FROM shop_scale_barcode_formats WHERE shop_id=$1 ORDER BY prefix`,[shopId]);
      const bindings=await tx.query(
        `SELECT b.format_prefix,b.plu,b.product_id,p.name AS product_name
         FROM shop_scale_plu_bindings b JOIN catalog_products p
          ON p.shop_id=b.shop_id AND p.id=b.product_id
         WHERE b.shop_id=$1 ORDER BY b.format_prefix,b.plu LIMIT 500`,[shopId]);
      return {formats:formats.rows,bindings:bindings.rows};
    });
  });
  app.post('/api/shops/:shopId/scale/formats',async(request,reply)=>{
    const {shopId}=params.parse(request.params),actor=await member(request,shopId,true);
    const body=config.parse(request.body);
    if(BigInt(body.maxBaseUnits)>1000000000n)
      err(422,'SCALE_BASE_LIMIT_INVALID');
    const saved=await scopedTx(shopId,async tx=>{
      await txMember(tx,actor,true);
      const locked=await tx.query('SELECT id FROM shops WHERE id=$1 FOR UPDATE',[shopId]);
      if(!locked.rowCount)err(404,'SHOP_NOT_FOUND');
      const q=await tx.query<{prefix:string;active:boolean}>(
        'SELECT prefix,active FROM shop_scale_barcode_formats WHERE shop_id=$1',
        [shopId]);
      if(q.rows.length>=32)err(409,'SCALE_FORMAT_LIMIT');
      // Even retired prefixes stay permanently reserved, preventing fallback
      // reinterpretation of old scale stickers as ordinary SKU barcodes.
      if(q.rows.some(x=>body.prefix.startsWith(x.prefix)||x.prefix.startsWith(body.prefix)))
        err(409,'SCALE_PREFIX_OVERLAP');
      const create=await tx.query(
        `INSERT INTO shop_scale_barcode_formats
         (shop_id,prefix,plu_digits,value_digits,value_kind,value_decimals,
          unit_code,max_base_units,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING prefix`,
        [shopId,body.prefix,body.pluDigits,body.valueDigits,body.valueKind,
         body.valueDecimals,body.unitCode,body.maxBaseUnits,actor.id]);
      await tx.query(
        `INSERT INTO audit_events(shop_id,user_id,action,detail)
         VALUES($1,$2,'MUS04_SCALE_FORMAT_CREATED',$3::jsonb)`,
        [shopId,actor.id,JSON.stringify({prefix:body.prefix,kind:body.valueKind,
          unitCode:body.unitCode,reason:body.reason})]);
      return create.rows[0];
    });
    reply.code(201);return {format:saved};
  });
  app.post('/api/shops/:shopId/scale/formats/:prefix/plu',async(request,reply)=>{
    const {shopId,prefix}=bindParams.parse(request.params),actor=await member(request,shopId,true);
    const body=binding.parse(request.body);
    const result=await scopedTx(shopId,async tx=>{
      await txMember(tx,actor,true);
      const f=await tx.query<{plu_digits:number;unit_code:string|null;
        value_kind:string;active:boolean}>(
        `SELECT plu_digits,unit_code,value_kind,active
         FROM shop_scale_barcode_formats WHERE shop_id=$1 AND prefix=$2 FOR SHARE`,
        [shopId,prefix]);
      const format=f.rows[0];
      if(!format?.active||body.plu.length!==format.plu_digits||
        format.value_kind!=='WEIGHT')err(422,'SCALE_FORMAT_OR_PLU_INVALID');
      const p=await tx.query<{unit_code:string;track_stock:boolean;active:boolean}>(
        `SELECT unit_code,track_stock,active FROM catalog_products
         WHERE shop_id=$1 AND id=$2 FOR SHARE`,[shopId,body.productId]);
      if(!p.rows[0]?.track_stock||!p.rows[0]?.active||
         p.rows[0].unit_code!==format.unit_code)
        err(422,'SCALE_PRODUCT_UNIT_NOT_COMPATIBLE');
      const created=await tx.query(
        `INSERT INTO shop_scale_plu_bindings
          (shop_id,format_prefix,plu,product_id,created_by)
         VALUES($1,$2,$3,$4,$5) RETURNING plu,product_id`,
        [shopId,prefix,body.plu,body.productId,actor.id]);
      await tx.query(
        `INSERT INTO audit_events(shop_id,user_id,action,target_id,detail)
         VALUES($1,$2,'MUS04_SCALE_PLU_LINKED',$3,$4::jsonb)`,
        [shopId,actor.id,body.productId,JSON.stringify({
          prefix,plu:body.plu,reason:body.reason})]);
      return created.rows[0];
    });
    reply.code(201);return {binding:result};
  });
  app.post('/api/shops/:shopId/scale/formats/:prefix/disable',async request=>{
    const {shopId,prefix}=bindParams.parse(request.params),actor=await member(request,shopId,true);
    const body=z.strictObject({reason:z.string().trim().min(8).max(240)}).parse(request.body);
    return scopedTx(shopId,async tx=>{
      await txMember(tx,actor,true);
      const r=await tx.query(
        `UPDATE shop_scale_barcode_formats SET active=false
         WHERE shop_id=$1 AND prefix=$2 AND active=true RETURNING prefix`,
        [shopId,prefix]);
      if(!r.rowCount)err(409,'SCALE_FORMAT_ALREADY_INACTIVE');
      await tx.query(
        `INSERT INTO audit_events(shop_id,user_id,action,detail)
         VALUES($1,$2,'MUS04_SCALE_FORMAT_DISABLED',$3::jsonb)`,
        [shopId,actor.id,JSON.stringify({prefix,reason:body.reason})]);
      return {disabled:true,prefix};
    });
  });
  app.get('/api/shops/:shopId/scale/scan/:barcode',async request=>{
    const {shopId,barcode}=scanParams.parse(request.params);
    const actor=await member(request,shopId);
    return scopedTx(shopId,async tx=>{
      await txMember(tx,actor);
      const found=await resolveScaleLabelTx(tx,shopId,barcode);
      if(!found)err(404,'SCALE_PREFIX_NOT_CONFIGURED');
      const {rawBarcode,barcodeHash,...rest}=found!;
      return {product:rest.product,scale:{
        quantity:rest.quantity,unitPriceMinor:rest.unitPriceMinor,
        barcode,baseUnits:rest.baseUnits,formatPrefix:rest.formatPrefix,
        plu:rest.plu,unitCode:rest.unitCode
      }};
    });
  });
}
