import type {FastifyInstance,FastifyRequest} from 'fastify';
import {createHash} from 'node:crypto';
import {ZodError} from 'zod';
import {actorFromRequest,shopActor} from '../auth.js';
import {scopedTx} from '../db.js';
import {HttpError} from '../http-error.js';
import {setProductStorefrontPublication} from '../storefront-publication.js';
import {retailId} from './catalog-schema.js';
import {catalogImportBatchSchema,type CatalogImportBatch} from './catalog-import-schema.js';

const fail=(status:number,code:string,message:string):never=>{throw new HttpError(status,code,message);};
const keyPattern=/^[A-Za-z0-9_-]{16,100}$/;
const formulaPrefix=/^[\t\r\n ]*[=+@-]/; // protect future CSV export from spreadsheet formula injection
const fold=(s:string)=>s.normalize('NFC').toLocaleLowerCase('en');
type ImportResult={importedCount:number;products:Array<{id:string;name:string;barcodeCode:string}>;replayed:boolean};

function verifyBatchUniqueness(items:CatalogImportBatch['items']){
  const names=new Set<string>(),skus=new Set<string>();
  for(let i=0;i<items.length;i++){
    const item=items[i],normalizedName=fold(item.name),normalizedSku=fold(item.sku.trim());
    if(formulaPrefix.test(item.name)||formulaPrefix.test(item.sku))
      fail(422,'UNSAFE_CSV_VALUE','সারি '+(i+2)+': পণ্য/SKU ফর্মুলা দিয়ে শুরু হতে পারবে না');
    if(names.has(normalizedName))fail(422,'CSV_DUPLICATE_NAME','সারি '+(i+2)+': একই নামের পণ্য একাধিকবার আছে');
    names.add(normalizedName);
    if(normalizedSku){
      if(skus.has(normalizedSku))fail(422,'CSV_DUPLICATE_SKU','সারি '+(i+2)+': একই SKU একাধিকবার আছে');
      skus.add(normalizedSku);
    }
  }
}

export async function registerRetailCatalogImportRoutes(app:FastifyInstance):Promise<void>{
  app.post('/api/shops/:shopId/products/import',async(request:FastifyRequest,reply)=>{
    const parsed=retailId.safeParse((request.params as {shopId?:unknown}).shopId);
    if(!parsed.success)throw new HttpError(422,'INVALID_SHOP','অবৈধ দোকানের তথ্য');
    const shopId=parsed.data;
    const identity=await actorFromRequest(request);
    if(!identity)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
    const actor=await shopActor(request,shopId);
    if(!actor||actor.role!=='OWNER')fail(403,'FORBIDDEN','শুধু দোকানের মালিক পণ্য আমদানি করতে পারবেন');
    const header=request.headers['idempotency-key'];
    if(typeof header!=='string'||!keyPattern.test(header))
      throw new HttpError(422,'IDEMPOTENCY_REQUIRED','নিরাপদ অনুরোধের আইডি প্রয়োজন');
    let batch:CatalogImportBatch;
    try{batch=catalogImportBatchSchema.parse(request.body);}
    catch(e){if(e instanceof ZodError)fail(422,'INVALID_IMPORT','CSV-এর পণ্য, মূল্য বা স্টক তথ্য সঠিক নয়');throw e;}
    verifyBatchUniqueness(batch.items);
    const hash=createHash('sha256').update(JSON.stringify(batch.items)).digest('hex');

    try{
      const response=await scopedTx<ImportResult>(shopId,async tx=>{
        // Serialize competing bulk imports per shop and recheck privileges inside the write transaction.
        const current=await tx.query(
          'SELECT m.role,m.active,m.invite_revoked_at,s.active_until,s.subscription_mode,s.subscription_disabled_at FROM shops s JOIN memberships m ON m.shop_id=s.id AND m.user_id=$2 WHERE s.id=$1 FOR UPDATE OF s FOR SHARE OF m',
          [shopId,identity.id]
        );
        const member=current.rows[0];
        if(!member||!member.active||member.role!=='OWNER'||member.invite_revoked_at)
          fail(403,'FORBIDDEN','মালিকের অনুমতি আর সক্রিয় নেই');
        if(member.subscription_disabled_at||
          (member.subscription_mode!=='ONGOING'&&new Date(member.active_until).getTime()<=Date.now()))
          fail(403,'SUBSCRIPTION_EXPIRED','সাবস্ক্রিপশন শেষ, আমদানি করা যাবে না');

        const added=await tx.query(
          "INSERT INTO idempotency_keys(shop_id,action,idem_key,request_hash) VALUES($1,'CATALOG_IMPORT',$2,$3) ON CONFLICT DO NOTHING RETURNING idem_key",
          [shopId,header,hash]
        );
        if(!added.rowCount){
          const previous=await tx.query(
            "SELECT request_hash,response_json FROM idempotency_keys WHERE shop_id=$1 AND action='CATALOG_IMPORT' AND idem_key=$2 FOR UPDATE",
            [shopId,header]
          );
          if(!previous.rowCount||previous.rows[0].request_hash!==hash)
            fail(409,'IDEMPOTENCY_MISMATCH','একই অনুরোধের আইডিতে ভিন্ন পণ্য পাঠানো হয়েছে');
          if(!previous.rows[0].response_json)
            fail(409,'PENDING_IMPORT','আগের আমদানি এখনো সম্পন্ন হয়নি; একই অনুরোধ আবার চেষ্টা করুন');
          return {...(previous.rows[0].response_json as Omit<ImportResult,'replayed'>),replayed:true};
        }

        const normalizedNames=batch.items.map(x=>fold(x.name));
        const existingNames=await tx.query(
          'SELECT name FROM catalog_products WHERE shop_id=$1 AND lower(name)=ANY($2::text[]) LIMIT 1',
          [shopId,normalizedNames]
        );
        if(existingNames.rowCount)fail(409,'PRODUCT_EXISTS','পণ্য তালিকায় এই নামের পণ্য আগেই রয়েছে');
        const skus=batch.items.map(x=>fold(x.sku)).filter(Boolean);
        if(skus.length){
          const existingSkus=await tx.query(
            "SELECT sku FROM catalog_products WHERE shop_id=$1 AND lower(btrim(sku))=ANY($2::text[]) LIMIT 1",
            [shopId,skus]
          );
          if(existingSkus.rowCount)fail(409,'SKU_EXISTS','পণ্য তালিকায় এই SKU ইতিমধ্যে আছে');
        }
        const categories=[...new Set(batch.items.map(x=>x.categoryId).filter((id):id is string=>!!id))];
        if(categories.length){
          const allowed=await tx.query(
            'SELECT id FROM catalog_categories WHERE shop_id=$1 AND id=ANY($2::uuid[]) AND archived_at IS NULL FOR SHARE',
            [shopId,categories]
          );
          if(allowed.rowCount!==categories.length)
            fail(422,'CATEGORY_NOT_AVAILABLE','সব ক্যাটাগরি এই দোকানে সক্রিয় নয়');
        }

        const imported:Array<{id:string;name:string;barcodeCode:string}>=[];
        for(const item of batch.items){
          const r=await tx.query(
            'INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,cost_price_minor,category_id,unit_code) VALUES($1,$2,$3,$4,true,$5,$6,$7,$8,$9) RETURNING id,barcode_code',
            [shopId,item.name,item.sku||null,item.unitPriceMinor,item.trackStock,item.initialStockPieces,item.costPriceMinor,item.categoryId,item.unitCode??'PCS']
          );
          const id=r.rows[0].id as string;
          await setProductStorefrontPublication(tx,shopId,identity.id,id);
          imported.push({id,name:item.name,barcodeCode:String(r.rows[0].barcode_code)});
          await tx.query(
            "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'RETAIL_PRODUCT_CSV_IMPORTED',$3,$4::jsonb)",
            [shopId,identity.id,id,JSON.stringify({sku:item.sku,categoryId:item.categoryId,initialStockPieces:item.initialStockPieces,unitCode:item.unitCode??'PCS',trackStock:item.trackStock})]
          );
          if(item.costPriceMinor!==null)await tx.query(
            "INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,'RETAIL_PRODUCT_COST_CHANGED',$3,$4::jsonb)",
            [shopId,identity.id,id,JSON.stringify({from:null,to:item.costPriceMinor})]
          );
          if(item.initialStockPieces>0)await tx.query(
            "INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason) VALUES($1,$2,$3,'INITIAL',$4,0,$4,$5)",
            [shopId,id,identity.id,item.initialStockPieces,'CSV আমদানি: প্রাথমিক স্টক ('+(item.unitCode??'PCS')+')']
          );
        }
        const result={importedCount:imported.length,products:imported};
        await tx.query(
          "UPDATE idempotency_keys SET response_json=$4::jsonb WHERE shop_id=$1 AND action='CATALOG_IMPORT' AND idem_key=$2 AND request_hash=$3",
          [shopId,header,hash,JSON.stringify(result)]
        );
        return {...result,replayed:false as const};
      });
      return reply.code(response.replayed?200:201).send(response);
    }catch(e){
      if(e&&typeof e==='object'&&'code' in e&&(e as {code?:string}).code==='23505'){
        if((e as {constraint?:string}).constraint==='catalog_products_shop_sku_normalized_key')
          fail(409,'SKU_EXISTS','একই SKU এই দোকানে আগেই রয়েছে');
        fail(409,'PRODUCT_EXISTS','পণ্যের নাম বা বারকোড আগেই রয়েছে');
      }
      throw e;
    }
  });
}
