import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import {parseScaleBarcode,assertScaleProductBinding,
  ScaleBarcodeError,type ScaleBarcodeFormat} from '../../shared/scale-plu-barcode.js';
import {quantityToBaseUnits,type UnitCode} from '../../shared/quantity-units.js';
import {HttpError} from '../http-error.js';

type Tx=Pick<PoolClient,'query'>;
type FormatRow={
  prefix:string;plu_digits:number;value_digits:number;
  value_kind:'WEIGHT'|'PRICE';value_decimals:number;
  unit_code:UnitCode|null;max_base_units:string;active:boolean
};
type ProductRow={
  id:string;name:string;sku:string|null;unit_code:UnitCode;
  unit_price_minor:string;active:boolean;track_stock:boolean;
  stock_on_hand:string;reserved_pieces:string;
  plu:string;format_prefix:string
};
const fail=(status:number,code:string):never=>{throw new HttpError(status,code,code);};
export type VerifiedScaleSale=Readonly<{
  productId:string;description:string;quantity:string;unitPriceMinor:number;
  rawBarcode:string;barcodeHash:string;formatPrefix:string;plu:string;
  baseUnits:string;unitCode:UnitCode;product:Readonly<{
    id:string;name:string;sku:string;unitPriceMinor:number;active:boolean;
    trackStock:boolean;stockOnHand:number;reservedPieces:number;availablePieces:number;
    unitCode:UnitCode
  }>
}>;
/**
 * A scale label is a locator, never a price or a stock debit.
 * This function is called AGAIN, within the canonical invoice/stock tx,
 * independent of a browser's previous scan or display quote.
 */
export async function resolveScaleLabelTx(
  tx:Tx,shopId:string,barcode:string,forPosting=false
):Promise<VerifiedScaleSale|null>{
  if(!/^[0-9]{13}$/.test(barcode))return null;
  const result=await tx.query<FormatRow>(
    `SELECT prefix,plu_digits,value_digits,value_kind,value_decimals,unit_code,
      max_base_units::text,active FROM shop_scale_barcode_formats
      WHERE shop_id=$1 AND active ORDER BY prefix`,[shopId]);
  if(!result.rows.length)return null;
  const formats:ScaleBarcodeFormat[]=result.rows.map(f=>({
    prefix:f.prefix,pluDigits:f.plu_digits,valueDigits:f.value_digits,
    valueKind:f.value_kind,valueDecimals:f.value_decimals,
    ...(f.unit_code?{unitCode:f.unit_code as Exclude<UnitCode,'PCS'>}:{}),
    maxBaseUnits:f.max_base_units
  }));
  let parsed;
  try{parsed=parseScaleBarcode(barcode,formats);}
  catch(e){
    if(e instanceof ScaleBarcodeError){
      if(e.code==='SCALE_PREFIX_NOT_CONFIGURED')return null;
      fail(422,e.code);
    }
    throw e;
  }
  if(!parsed||parsed.valueKind!=='WEIGHT'||parsed.quantity===null||
     parsed.baseUnits===null||!parsed.unitCode)
    fail(422,'SCALE_PRICE_LABEL_NEEDS_INDEPENDENT_WEIGHT');
  const sql=`SELECT p.id,p.name,p.sku,p.unit_code,p.unit_price_minor::text,p.active,
     p.track_stock,p.stock_on_hand::text,p.reserved_pieces::text,
     b.plu,b.format_prefix
     FROM shop_scale_plu_bindings b JOIN catalog_products p
      ON p.shop_id=b.shop_id AND p.id=b.product_id
     WHERE b.shop_id=$1 AND b.format_prefix=$2 AND b.plu=$3
      ${forPosting?'FOR UPDATE OF p':''}`;
  const product=await tx.query<ProductRow>(sql,[shopId,parsed.formatPrefix,parsed.plu]);
  const p=product.rows[0];
  if(!p||!p.active||!p.track_stock)
    fail(404,'SCALE_PLU_PRODUCT_NOT_AVAILABLE');
  try{assertScaleProductBinding(parsed,p.plu,p.unit_code);}
  catch(e){fail(422,e instanceof ScaleBarcodeError?e.code:'SCALE_UNIT_MISMATCH');}
  if(BigInt(parsed.baseUnits!)>BigInt(p.stock_on_hand)-BigInt(p.reserved_pieces))
    fail(409,'SCALE_INSUFFICIENT_STOCK');
  if(BigInt(parsed.baseUnits!)!==BigInt(quantityToBaseUnits(parsed.quantity!,p.unit_code)))
    fail(409,'SCALE_UNIT_QUANTITY_DRIFT');
  const money=Number(p.unit_price_minor);
  if(!Number.isSafeInteger(money)||money<0||money>10_000_000_000)
    fail(409,'SCALE_SERVER_PRICE_INVALID');
  return Object.freeze({
    productId:p.id,description:p.name,quantity:parsed.quantity!,
    unitPriceMinor:money,rawBarcode:barcode,
    barcodeHash:createHash('sha256').update(barcode).digest('hex'),
    formatPrefix:parsed.formatPrefix,plu:parsed.plu,
    baseUnits:parsed.baseUnits!,unitCode:p.unit_code,
    product:Object.freeze({id:p.id,name:p.name,sku:p.sku??'',unitPriceMinor:money,
      active:true,trackStock:true,stockOnHand:Number(p.stock_on_hand),
      reservedPieces:Number(p.reserved_pieces),
      availablePieces:Number(BigInt(p.stock_on_hand)-BigInt(p.reserved_pieces)),
      unitCode:p.unit_code})
  });
}
export async function validateScaleInvoiceLineTx(
  tx:Tx,shopId:string,line:{
    scaleBarcode?:string;productId?:string;sellingUnitId?:string;
    description:string;quantity:string;unitPriceMinor:number;
    bundleRecipeId?:string
  }
):Promise<VerifiedScaleSale|null>{
  if(!line.scaleBarcode)return null;
  if(process.env.NODE_ENV==='production'&&process.env.ENABLE_MUS04_SCALE!=='true')
    fail(404,'SCALE_NOT_ACTIVATED');
  if(line.sellingUnitId||line.bundleRecipeId)
    fail(422,'SCALE_INCOMPATIBLE_SALE_MODE');
  const verified=await resolveScaleLabelTx(tx,shopId,line.scaleBarcode,true);
  if(!verified)fail(422,'SCALE_FORMAT_NOT_FOUND');
  if(verified!.productId!==line.productId||verified!.description!==line.description||
     verified!.unitPriceMinor!==line.unitPriceMinor)
    fail(409,'SCALE_PRODUCT_OR_PRICE_CHANGED');
  let actual=0;
  try{actual=quantityToBaseUnits(line.quantity,verified!.unitCode);}
  catch{fail(422,'SCALE_QUANTITY_INVALID');}
  if(actual!==Number(verified!.baseUnits))
    fail(409,'SCALE_QUANTITY_TAMPERED');
  return verified!;
}
