/**
 * G11: product/category/season targeting for the EXISTING coupon quote.
 * The caller MUST resolve category IDs from the shop's catalog in PostgreSQL,
 * never accept a client-supplied category or client-supplied eligible total.
 * All amounts are integer poisha. Half-open date windows match coupon 065.
 */
export type G11CouponScopeMode='ALL'|'PRODUCT'|'CATEGORY'|'PRODUCT_OR_CATEGORY';
export type G11CouponScope=Readonly<{
  mode:G11CouponScopeMode;
  productIds:readonly string[];
  categoryIds:readonly string[];
  seasonCode:string|null;
  seasonStartsAt:string|null;
  seasonEndsAt:string|null;
}>;
export type G11CouponEligibleLine=Readonly<{
  productId:string|null;categoryId:string|null;lineTotalMinor:string;
}>;
export const G11_ALL_ITEMS_SCOPE:G11CouponScope=Object.freeze({
  mode:'ALL',productIds:[],categoryIds:[],
  seasonCode:null,seasonStartsAt:null,seasonEndsAt:null
});
const MONEY_MAX=9007199254740991n;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
export class G11CouponScopeError extends Error{
  constructor(readonly code:string){super(code);this.name='G11CouponScopeError';}
}
function exactMinor(value:string){
  if(typeof value!=='string'||!/^(0|[1-9][0-9]*)$/.test(value))
    throw new G11CouponScopeError('G11_SCOPE_INVALID_MONEY');
  const parsed=BigInt(value);
  if(parsed>MONEY_MAX)throw new G11CouponScopeError('G11_SCOPE_INVALID_MONEY');
  return parsed;
}
function parseInstant(value:string){
  if(!TIME.test(value)||!Number.isFinite(Date.parse(value)))
    throw new G11CouponScopeError('G11_SCOPE_INVALID_SEASON');
  return Date.parse(value);
}
export function eligibleG11CouponMinor(
  scope:G11CouponScope,lines:readonly G11CouponEligibleLine[],asOf:string
):string{
  if(!scope||!['ALL','PRODUCT','CATEGORY','PRODUCT_OR_CATEGORY'].includes(scope.mode)||
     !Array.isArray(lines)||lines.length===0||lines.length>80||
     scope.productIds.some(x=>!UUID.test(x))||
     scope.categoryIds.some(x=>!UUID.test(x))||
     new Set(scope.productIds).size!==scope.productIds.length||
     new Set(scope.categoryIds).size!==scope.categoryIds.length)
    throw new G11CouponScopeError('G11_SCOPE_INVALID_RULE');
  if(scope.mode==='PRODUCT'&&scope.productIds.length===0||
     scope.mode==='CATEGORY'&&scope.categoryIds.length===0||
     scope.mode==='PRODUCT_OR_CATEGORY'&&
       scope.categoryIds.length===0&&scope.productIds.length===0)
    throw new G11CouponScopeError('G11_SCOPE_EMPTY');
  if(scope.mode==='ALL'&&(scope.productIds.length||scope.categoryIds.length)||
     scope.mode==='PRODUCT'&&scope.categoryIds.length>0||
     scope.mode==='CATEGORY'&&scope.productIds.length>0)
    throw new G11CouponScopeError('G11_SCOPE_INVALID_RULE');
  const seasonal=scope.seasonStartsAt!==null||scope.seasonEndsAt!==null||scope.seasonCode!==null;
  if(seasonal){
    if(!scope.seasonStartsAt||!scope.seasonEndsAt||!scope.seasonCode||
      !/^[A-Z0-9_-]{2,32}$/.test(scope.seasonCode))
      throw new G11CouponScopeError('G11_SCOPE_INVALID_SEASON');
    const start=parseInstant(scope.seasonStartsAt),end=parseInstant(scope.seasonEndsAt);
    if(start>=end)throw new G11CouponScopeError('G11_SCOPE_INVALID_SEASON');
    const now=parseInstant(asOf);
    if(now<start||now>=end)return '0';
  }
  const products=new Set(scope.productIds),categories=new Set(scope.categoryIds);
  let total=0n;
  for(const line of lines){
    if(line.productId!==null&&!UUID.test(line.productId)||
       line.categoryId!==null&&!UUID.test(line.categoryId))
      throw new G11CouponScopeError('G11_SCOPE_INVALID_LINE');
    const amount=exactMinor(line.lineTotalMinor);
    const product=line.productId!==null&&products.has(line.productId);
    const category=line.categoryId!==null&&categories.has(line.categoryId);
    if(scope.mode==='ALL'||scope.mode==='PRODUCT'&&product||
       scope.mode==='CATEGORY'&&category||
       scope.mode==='PRODUCT_OR_CATEGORY'&&(product||category)){
      total+=amount;
      if(total>MONEY_MAX)throw new G11CouponScopeError('G11_SCOPE_INVALID_MONEY');
    }
  }
  return total.toString();
}
