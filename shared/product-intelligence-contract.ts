import {UNIT_SCALE,type UnitCode} from './quantity-units.js';

export type VelocityWindow=30|60|90;
export type ProductMovement='FAST'|'SLOW'|'NORMAL'|'NEW'|'UNSOLD'|'DEAD_STOCK'|'ZERO_SALES'|'UNKNOWN';
export type MovementFilter='ALL'|ProductMovement;
export type ProductIntelligenceFilters={
  windowDays:VelocityWindow;page:number;pageSize:number;view:MovementFilter;search:string
};
export type ProductVelocityRow={
  productId:string;name:string;sku:string;unitCode:UnitCode;createdAt:string;
  ageDays:number;observedDays:number;onHandBase:string;reservedBase:string;availableBase:string;
  grossDemandQuantity:string|null;returnedQuantity:string|null;netSoldQuantity:string|null;
  netSoldBase:string|null;avgDailyDemand:string|null;daysOfCover:string|null;
  classification:ProductMovement;dataQuality:'VERIFIED'|'UNIT_OR_RETURN_MISMATCH';
  reorder:{targetBase:string;suggestedBase:string;targetQuantity:string;suggestedQuantity:string}|null;
};
export type ProductIntelligenceResponse={
  asOf:string;timezone:'Asia/Dhaka';from:string;to:string;windowDays:VelocityWindow;
  observedWindow:'CURRENT_DAY_INCLUSIVE';demandBasis:'PHYSICAL_STOCK_MOVEMENTS_NET_OF_RESTOCK';
  scope:'ACTIVE_TRACKED_ONLY';page:number;pageSize:number;total:number;pages:number;
  assumptions:{minimumHistoryDays:30;coverageDays:30;leadTimeDays:7;safetyDays:3;verifiedSupplierLeadTime:false};
  products:ProductVelocityRow[];
};

export const REORDER_ASSUMPTIONS={minimumHistoryDays:30,coverageDays:30,leadTimeDays:7,
  safetyDays:3,verifiedSupplierLeadTime:false} as const;
const BASE_MAX=1000000000n;

function nonNegativeInteger(raw:string):bigint{
  if(!/^(0|[1-9]\d*)$/.test(raw))throw Error('INVALID_BASE_QUANTITY');
  return BigInt(raw);
}
function fixedQuantity(raw:string):bigint{
  if(!/^(0|[1-9]\d*)(?:\.\d{1,3})?$/.test(raw))throw Error('INVALID_SALE_QUANTITY');
  const [whole,fraction='']=raw.split('.');
  return BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
}
export function saleQuantityToBase(raw:string,unit:UnitCode):bigint{
  const numerator=fixedQuantity(raw)*BigInt(UNIT_SCALE[unit]);
  if(numerator%1000n!==0n)throw Error('UNSUPPORTED_UNIT_PRECISION');
  return numerator/1000n;
}
export function baseToSaleQuantity(base:bigint,unit:UnitCode):string{
  if(base<0n)throw Error('INVALID_BASE_QUANTITY');
  const scale=BigInt(UNIT_SCALE[unit]);
  const whole=base/scale,remainder=base%scale;
  return whole.toString()+(remainder===0n?'':'.'+(remainder*1000n/scale).toString()
    .padStart(3,'0').replace(/0+$/,''));
}
function ratioDecimal(numerator:bigint,denominator:bigint,places:number):string{
  if(denominator<=0n)throw Error('INVALID_DEMAND_DENOMINATOR');
  const factor=10n**BigInt(places);
  const rounded=(numerator*factor*2n+denominator)/(denominator*2n);
  return (rounded/factor).toString()+'.'+(rounded%factor).toString().padStart(places,'0');
}
/** Advisory demand scenario. No supplier lead time, future sales or PO is asserted verified. */
export type ReorderScenario={coverageDays:number;leadTimeDays:number;safetyDays:number};
export function reorderForScenario(
  row:Pick<ProductVelocityRow,'unitCode'|'ageDays'|'observedDays'|
    'netSoldBase'|'availableBase'|'dataQuality'>,
  scenario:ReorderScenario
):ProductVelocityRow['reorder']{
  // Fail closed on invalid operator inputs rather than giving an invented PO.
  if(!Number.isSafeInteger(scenario.coverageDays)||scenario.coverageDays<1||
     scenario.coverageDays>90||
     !Number.isSafeInteger(scenario.leadTimeDays)||scenario.leadTimeDays<0||
     scenario.leadTimeDays>90||
     !Number.isSafeInteger(scenario.safetyDays)||scenario.safetyDays<0||
     scenario.safetyDays>30||
     !Number.isSafeInteger(row.ageDays)||row.ageDays<30||
     !Number.isSafeInteger(row.observedDays)||row.observedDays<30||
     row.dataQuality!=='VERIFIED'||row.netSoldBase===null)return null;
  try{
    const netBase=nonNegativeInteger(row.netSoldBase);
    const available=nonNegativeInteger(row.availableBase);
    if(netBase===0n||netBase>BASE_MAX*BigInt(row.observedDays))return null;
    const days=scenario.coverageDays+scenario.leadTimeDays+scenario.safetyDays;
    const target=(netBase*BigInt(days)+BigInt(row.observedDays)-1n)/
      BigInt(row.observedDays);
    if(target>BASE_MAX)return null;
    const suggested=target>available?target-available:0n;
    return {
      targetBase:target.toString(),suggestedBase:suggested.toString(),
      targetQuantity:baseToSaleQuantity(target,row.unitCode),
      suggestedQuantity:baseToSaleQuantity(suggested,row.unitCode)
    };
  }catch{return null;}
}
export function dhakaWindow(asOf:Date,windowDays:VelocityWindow){
  if(!Number.isFinite(asOf.getTime()))throw Error('INVALID_AS_OF');
  const localDay=new Date(asOf.getTime()+6*3600_000).toISOString().slice(0,10);
  const startUtc=Date.parse(localDay+'T00:00:00Z')-(windowDays-1)*86400_000;
  const startDay=new Date(startUtc).toISOString().slice(0,10);
  return {from:startDay,to:localDay,begin:new Date(startDay+'T00:00:00+06:00')};
}
export type RawProductVelocity={
  id:string;name:string;sku:string|null;unit_code:UnitCode;created_at:string|Date;
  age_days:number;on_hand_base:string;reserved_base:string;available_base:string;
  gross_quantity:string;returned_quantity:string;unit_mismatch_count:string;
};
export function classifyProduct(raw:RawProductVelocity,windowDays:VelocityWindow):ProductVelocityRow{
  const ageDays=Number(raw.age_days);
  const observedDays=Math.min(windowDays,ageDays);
  const onHand=nonNegativeInteger(raw.on_hand_base);
  const reserved=nonNegativeInteger(raw.reserved_base);
  // Corrupt over-reservation can produce negative available stock. Report UNKNOWN
  // rather than throwing and hiding every other product in the Owner report.
  const available=/^-?(0|[1-9]\d*)$/.test(raw.available_base)?BigInt(raw.available_base):0n;
  const gross=fixedQuantity(raw.gross_quantity);
  const returned=fixedQuantity(raw.returned_quantity);
  let valid=reserved<=onHand && available===onHand-reserved &&
    BigInt(raw.unit_mismatch_count)===0n && returned<=gross &&
    ageDays>=1 && Number.isSafeInteger(ageDays);
  let grossBase=0n,returnedBase=0n,netBase=0n;
  try{
    grossBase=saleQuantityToBase(raw.gross_quantity,raw.unit_code);
    returnedBase=saleQuantityToBase(raw.returned_quantity,raw.unit_code);
    netBase=grossBase-returnedBase;
    if(netBase<0n)valid=false;
  }catch{valid=false;}
  const newItem=ageDays<REORDER_ASSUMPTIONS.minimumHistoryDays;
  const quantity=fixedQuantity(raw.gross_quantity)-fixedQuantity(raw.returned_quantity);
  // These cutoffs are per-product selling unit (not a rank across KG vs PCS):
  // FAST >= 1 unit / observed day; SLOW > 0 and <=2 units per 30 observed days.
  const classification:ProductMovement=!valid?'UNKNOWN':newItem?'NEW':
    quantity===0n?(available>0n?(ageDays>=90&&windowDays===90?'DEAD_STOCK':'UNSOLD'):'ZERO_SALES'):
    quantity>=BigInt(observedDays)*1000n?'FAST':
    quantity*30n<=BigInt(observedDays)*2000n?'SLOW':'NORMAL';
  const cover=valid&&netBase>0n?
    ratioDecimal(available*BigInt(observedDays),netBase,2):null;
  // Reuse this exact base-unit formula for server defaults and Owner's
  // adjustable read-only scenario; never introduce a second financial writer.
  const reorder=reorderForScenario({
    unitCode:raw.unit_code,ageDays,observedDays,
    netSoldBase:valid?netBase.toString():null,availableBase:available.toString(),
    dataQuality:valid?'VERIFIED':'UNIT_OR_RETURN_MISMATCH'
  },REORDER_ASSUMPTIONS);
  return {
    productId:raw.id,name:raw.name,sku:raw.sku??'',unitCode:raw.unit_code,
    createdAt:new Date(raw.created_at).toISOString(),ageDays,observedDays,
    onHandBase:onHand.toString(),reservedBase:reserved.toString(),availableBase:available.toString(),
    grossDemandQuantity:valid?raw.gross_quantity:null,
    returnedQuantity:valid?raw.returned_quantity:null,
    netSoldQuantity:valid?baseToSaleQuantity(netBase,raw.unit_code):null,
    netSoldBase:valid?netBase.toString():null,
    avgDailyDemand:valid?ratioDecimal(netBase,BigInt(observedDays)*BigInt(UNIT_SCALE[raw.unit_code]),4):null,
    daysOfCover:cover,
    classification,dataQuality:valid?'VERIFIED':'UNIT_OR_RETURN_MISMATCH',reorder
  };
}
