import type {PoolClient} from 'pg';
import {quoteSellingUnit,type NormalizedSellingUnit,type SellingPriceMode} from '../shared/selling-units.js';
import {UNIT_SCALE,type UnitCode} from '../shared/quantity-units.js';
import {HttpError} from './http-error.js';

/**
 * Canonical MUS-02A adapter. The outer billing/order scopedTx owns posting,
 * idempotency, money, stock and audit; this file NEVER opens a transaction.
 * SQL names follow the MUS-01 proposal and must be accepted by A00 before
 * activation. Legacy lines remain unchanged when sellingUnitId is omitted.
 */
export type SellingCheckoutLine={
  description:string;quantity:string;unitPriceMinor:number;
  productId?:string;sellingUnitId?:string;sellingPriceMode?:SellingPriceMode;
};
export type SellingUnitSnapshot={
  sellingUnitId:string;sellingUnitCode:string;sellingFactor:string;
  sellingQuantity:string;sellingUnitPriceMinor:string;sellingPriceTier:SellingPriceMode;
  sellingUnitVersion:number;baseStockUnits:string;
};
export type PricedCheckoutLine=SellingCheckoutLine & {sellingSnapshot: SellingUnitSnapshot|null};

type Tx=Pick<PoolClient,'query'>;
type ProfileRow={
  id:string;product_id:string;code:string;label:string;
  base_units_per_unit:string;retail_price_minor:string;wholesale_price_minor:string|null;
  wholesale_min_quantity:string|null;barcode_code:string|null;
  version:number|string;active:boolean;name:string;product_active:boolean;unit_code:UnitCode;
};

const fail=(code:string,msg:string,status=422):never=>{throw new HttpError(status,code,msg);};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function snapshotOf(row:ProfileRow,input:SellingCheckoutLine,authorized:boolean):SellingUnitSnapshot{
  const unit:NormalizedSellingUnit={
    code:row.code,label:row.label,baseUnitsPerUnit:String(row.base_units_per_unit),
    retailPriceMinor:String(row.retail_price_minor),
    wholesalePriceMinor:row.wholesale_price_minor==null?null:String(row.wholesale_price_minor),
    wholesaleMinQuantity:row.wholesale_min_quantity==null?null:String(row.wholesale_min_quantity),
    parentCode:null,barcode:row.barcode_code??null,active:row.active
  };
  const mode=input.sellingPriceMode??'RETAIL';
  let quote;
  try{quote=quoteSellingUnit({unit,quantity:input.quantity,mode,wholesaleAuthorized:authorized});}
  catch(e){
    const code=e instanceof RangeError?e.message:'SELLING_UNIT_INVALID';
    fail(code,'নির্বাচিত বিক্রয় ইউনিট, পরিমাণ বা পাইকারি অনুমতি সঠিক নয়',code==='WHOLESALE_UNAUTHORIZED'?403:422);
  }
  if(!quote)fail('SELLING_UNIT_QUOTE_INVALID','নির্বাচিত ইউনিটের মূল্য নির্ধারণ সম্ভব নয়');
  const resolvedQuote=quote!;
  if(!Number.isSafeInteger(input.unitPriceMinor)||
     BigInt(input.unitPriceMinor)!==BigInt(resolvedQuote.unitPriceMinor))
    fail('SELLING_UNIT_PRICE_STALE','ইউনিটের মূল্য পরিবর্তন হয়েছে; নতুন মূল্য নিয়ে বিল দিন',409);
  const version=Number(row.version);
  if(!Number.isSafeInteger(version)||version<1)fail('SELLING_UNIT_VERSION_INVALID','ইউনিটের সংস্করণ সঠিক নয়',409);
  // A non-default unit may not mutate the legacy measured-stock dimension.
  if(!Object.prototype.hasOwnProperty.call(UNIT_SCALE,row.unit_code))
    fail('PRODUCT_UNIT_INVALID','পণ্যের মূল ইউনিট সঠিক নয়',409);
  return Object.freeze({
    sellingUnitId:row.id,sellingUnitCode:row.code,sellingFactor:String(row.base_units_per_unit),
    sellingQuantity:resolvedQuote.quantity,sellingUnitPriceMinor:resolvedQuote.unitPriceMinor,
    sellingPriceTier:resolvedQuote.priceMode,sellingUnitVersion:version,baseStockUnits:resolvedQuote.baseStockUnits
  });
}

/** Always resolve and lock against the authoritative tenant before posting. */
export async function resolveSellingUnitCheckoutLinesTx(
  tx:Tx,shopId:string,actorId:string,lines:readonly SellingCheckoutLine[]
):Promise<PricedCheckoutLine[]>{
  if(lines.length<1||lines.length>50)fail('INVALID_LINES','বিলের পণ্য সংখ্যা সঠিক নয়');
  const selected=lines.filter(l=>l.sellingUnitId!==undefined);
  if(!selected.length){
    if(lines.some(l=>l.sellingPriceMode!==undefined))
      fail('SELLING_UNIT_REQUIRED','পাইকারি মূল্য নির্বাচন করতে বিক্রয় ইউনিট প্রয়োজন');
    return lines.map(l=>({...l,sellingSnapshot:null}));
  }
  if(lines.some(l=>l.sellingPriceMode!==undefined&&!l.sellingUnitId))
    fail('SELLING_UNIT_REQUIRED','পাইকারি মূল্য নির্বাচন করতে বিক্রয় ইউনিট প্রয়োজন');
  if(selected.some(l=>!l.productId||!UUID.test(l.sellingUnitId!)))
    fail('SELLING_UNIT_PRODUCT_REQUIRED','পণ্য ও ইউনিট নির্বাচন প্রয়োজন');
  // The membership is checked inside the same transaction, not from a stale
  // authentication cache. Cashiers cannot self-authorize wholesale prices.
  const member=await tx.query<{role:string;active:boolean}>(
    'SELECT role,active FROM memberships WHERE shop_id=$1 AND user_id=$2 AND invite_revoked_at IS NULL FOR SHARE',
    [shopId,actorId]);
  if(!member.rows[0]?.active)fail('SELLING_UNIT_ACTOR_REVOKED','বিল করার অনুমতি বাতিল হয়েছে',403);
  const wholesaleAuthorized=member.rows[0].role==='OWNER';
  // Stable lock ordering by product ID then unit ID across multi-line bills.
  const unique=new Map<string,{productId:string;unitId:string}>();
  for(const l of selected)unique.set(l.productId!+'|'+l.sellingUnitId,{productId:l.productId!,unitId:l.sellingUnitId!});
  const profiles=new Map<string,ProfileRow>();
  for(const item of [...unique.values()].sort((a,b)=>
    a.productId.localeCompare(b.productId)||a.unitId.localeCompare(b.unitId))){
    let query;
    try{
      query=await tx.query<ProfileRow>(
        `SELECT u.id,u.product_id,u.code,u.label,u.base_units_per_unit::text,
          u.retail_price_minor::text,u.wholesale_price_minor::text,
          u.wholesale_min_quantity::text,u.barcode_code,u.version,u.active,
          p.name,p.active AS product_active,p.unit_code
         FROM product_selling_units u
         JOIN catalog_products p ON p.shop_id=u.shop_id AND p.id=u.product_id
         WHERE u.shop_id=$1 AND u.id=$2 AND u.product_id=$3
         FOR UPDATE OF p FOR SHARE OF u`,[shopId,item.unitId,item.productId]);
    }catch(e){
      if((e as {code?:string}).code==='42P01'||(e as {code?:string}).code==='42703')
        fail('SELLING_UNIT_SCHEMA_PENDING','বিক্রয় ইউনিটের ডাটাবেস মাইগ্রেশন এখনো প্রস্তুত নয়',409);
      throw e;
    }
    const profile=query.rows[0];
    if(!profile||!profile.active||!profile.product_active)
      fail('SELLING_UNIT_UNAVAILABLE','পণ্য বা বিক্রয় ইউনিট বন্ধ অথবা এই দোকানে নেই',404);
    profiles.set(item.productId+'|'+item.unitId,profile);
  }
  return lines.map(line=>{
    if(!line.sellingUnitId)return {...line,sellingSnapshot:null};
    const profile=profiles.get(line.productId!+'|'+line.sellingUnitId)!;
    if(line.description!==profile.name)
      fail('SELLING_UNIT_PRODUCT_CHANGED','পণ্যের নাম পরিবর্তন হয়েছে; আবার নির্বাচন করুন',409);
    const snapshot=snapshotOf(profile,line,wholesaleAuthorized);
    return {...line,unitPriceMinor:Number(snapshot.sellingUnitPriceMinor),sellingSnapshot:snapshot};
  });
}

/** Read-only unit barcode discovery. Does not rewrite the stock or price ledger. */
export async function resolveSellingUnitBarcodeTx(tx:Tx,shopId:string,code:string){
  if(code.length<1||code.length>128||/[\x00-\x1f\x7f]/.test(code))
    fail('INVALID_BARCODE','বিক্রয় ইউনিটের বারকোড অবৈধ');
  const existence=await tx.query<{ready:boolean}>(
    "SELECT to_regclass('public.product_selling_units') IS NOT NULL AS ready");
  if(!existence.rows[0]?.ready)return null; // No feature table yet; legacy scan unchanged.
  const found=await tx.query<ProfileRow&{
    sku:string|null;track_stock:boolean;stock_on_hand:string;reserved_pieces:string;
    product_barcode:string|null
  }>(
    `SELECT u.id,u.product_id,u.code,u.label,u.base_units_per_unit::text,
      u.retail_price_minor::text,u.wholesale_price_minor::text,u.wholesale_min_quantity::text,
      u.barcode_code,u.version,u.active,p.name,p.active AS product_active,p.unit_code,
      p.sku,p.track_stock,p.stock_on_hand::text,p.reserved_pieces::text,p.barcode_code AS product_barcode
     FROM product_selling_units u JOIN catalog_products p ON p.shop_id=u.shop_id AND p.id=u.product_id
     WHERE u.shop_id=$1 AND u.barcode_code=$2 LIMIT 2`,[shopId,code]);
  if(!found.rowCount)return null;
  if(found.rows.length!==1||!found.rows[0].active||!found.rows[0].product_active)
    fail('SELLING_UNIT_BARCODE_UNAVAILABLE','বারকোডটি দ্ব্যর্থক বা ইউনিটটি বন্ধ',409);
  const row=found.rows[0];
  const conflict=await tx.query(
    `SELECT p.id FROM catalog_products p
       LEFT JOIN product_barcode_aliases b ON b.shop_id=p.shop_id AND b.product_id=p.id AND b.gtin14=$2
       WHERE p.shop_id=$1 AND (p.barcode_code=$2 OR b.gtin14=$2) LIMIT 1`,[shopId,code]);
  if(conflict.rowCount)fail('SELLING_UNIT_BARCODE_COLLISION','বারকোড অন্য পণ্য কোড হিসেবেও ব্যবহৃত',409);
  const quoted=snapshotOf(row,{
    description:row.name,quantity:'1',unitPriceMinor:Number(row.retail_price_minor),
    productId:row.product_id,sellingUnitId:row.id
  },false);
  return {matchedCode:code,product:{id:row.product_id,name:row.name,sku:row.sku??'',
    unitPriceMinor:Number(quoted.sellingUnitPriceMinor),active:true,trackStock:row.track_stock,
    stockOnHand:Number(row.stock_on_hand),reservedPieces:Number(row.reserved_pieces),
    availablePieces:Number(row.stock_on_hand)-Number(row.reserved_pieces),barcodeCode:row.product_barcode,
    unitCode:row.unit_code},sellingUnit:quoted};
}
