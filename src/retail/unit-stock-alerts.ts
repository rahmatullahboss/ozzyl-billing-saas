/**
 * MUS-04: unit-aware threshold arithmetic for the EXISTING alert service.
 * Call from a tenant-scoped read after loading current physical on-hand and
 * outstanding reservations, never from a browser-supplied available balance.
 * A selling unit is not another physical stock account.
 */
export type UnitStockThreshold=Readonly<{
  sellingUnitId:string;
  baseUnitsPerSellingUnit:string;
  minimumSellingQuantity:string;
  enabled:boolean;
}>;
export type UnitStockAlert=Readonly<{
  sellingUnitId:string;
  thresholdBaseUnits:string;
  onHandBaseUnits:string;
  reservedBaseUnits:string;
  availableBaseUnits:string;
  shortageBaseUnits:string;
  minimumReorderSellingUnits:string;
  lowStock:boolean;
}>;
export class UnitStockAlertError extends RangeError{
 readonly code:string;
 constructor(code:string){super(code);this.code=code;this.name='UnitStockAlertError';}
}
function fail(code:string):never{throw new UnitStockAlertError(code);}
const MAX=1_000_000_000n;
function bounded(raw:string,label:string,positive=false):bigint{
 if(typeof raw!=='string'||!/^(0|[1-9][0-9]*)$/.test(raw))
  fail(label+'_INVALID');
 const n=BigInt(raw);
 if(n>MAX||(positive&&n===0n))fail(label+'_LIMIT');
 return n;
}
function thresholdQuantity(raw:string):bigint{
 if(typeof raw!=='string'||!/^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,3})?$/.test(raw))
  fail('UNIT_ALERT_QUANTITY_INVALID');
 const [whole,frac='']=raw.split('.');
 return BigInt(whole)*1000n+BigInt(frac.padEnd(3,'0'));
}
export function evaluateUnitStockThreshold(input:Readonly<{
 threshold:UnitStockThreshold;
 onHandBaseUnits:string;reservedBaseUnits:string;
}>):UnitStockAlert{
 const {threshold}=input;
 if(!threshold||typeof threshold.sellingUnitId!=='string'||
   !threshold.sellingUnitId||typeof threshold.enabled!=='boolean')
  fail('UNIT_ALERT_THRESHOLD_INVALID');
 const onHand=bounded(input.onHandBaseUnits,'UNIT_ALERT_ON_HAND');
 const reserved=bounded(input.reservedBaseUnits,'UNIT_ALERT_RESERVED');
 if(reserved>onHand)fail('UNIT_ALERT_RESERVATIONS_EXCEED_STOCK');
 const factor=bounded(threshold.baseUnitsPerSellingUnit,'UNIT_ALERT_FACTOR',true);
 const milli=thresholdQuantity(threshold.minimumSellingQuantity);
 const raw=factor*milli;
 if(raw%1000n!==0n)fail('UNIT_ALERT_FRACTIONAL_BASE');
 const min=raw/1000n;
 if(min>MAX)fail('UNIT_ALERT_THRESHOLD_LIMIT');
 const available=onHand-reserved;
 const low=threshold.enabled&&available<=min;
 const shortage=low?min-available:0n;
 return Object.freeze({
   sellingUnitId:threshold.sellingUnitId,
   thresholdBaseUnits:min.toString(),
   onHandBaseUnits:onHand.toString(),
   reservedBaseUnits:reserved.toString(),
   availableBaseUnits:available.toString(),
   shortageBaseUnits:shortage.toString(),
   minimumReorderSellingUnits:shortage===0n?'0':((shortage+factor-1n)/factor).toString(),
   lowStock:low
 });
}
/** Multiple thresholds are informational views over ONE physical/reserved
 * stock balance, never added together.
 */
export function evaluateProductUnitStockAlerts(input:Readonly<{
 thresholds:ReadonlyArray<UnitStockThreshold>;
 onHandBaseUnits:string;reservedBaseUnits:string;
}>):ReadonlyArray<UnitStockAlert>{
 if(!Array.isArray(input.thresholds)||input.thresholds.length>24)
  fail('UNIT_ALERT_THRESHOLD_COUNT_INVALID');
 const seen=new Set<string>();
 return Object.freeze(input.thresholds.map(threshold=>{
   if(seen.has(threshold.sellingUnitId))fail('UNIT_ALERT_DUPLICATE_UNIT');
   seen.add(threshold.sellingUnitId);
   return evaluateUnitStockThreshold({...input,threshold});
 }));
}
