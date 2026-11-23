/** Client receipt validation only; the original pharmacy lot writer and transaction
 * remain the sole stock/custody authority. Uncertain responses must be retried
 * using the same idempotency key, never silently acknowledged. */
export type PharmacyBulkHoldBody={
 kind:'RECALL'|'QUARANTINE'|'EXPIRE_HOLD';reason:string;evidenceReference:string;
 lots:{batchId:string;locationId:string}[];
};
export type PharmacyBulkHoldReply={
 kind:PharmacyBulkHoldBody['kind'];
 held:{batchId:string;locationId:string;actionId:string}[];heldCount:number;
 physicalStockChanged:false;financialPosting:false;physicalRelocation:false;
 physicalSegregationStillRequired:true;replayed:boolean;
};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function verifyPharmacyBulkHoldReply(body:PharmacyBulkHoldBody,raw:unknown):PharmacyBulkHoldReply{
 const invalid=():never=>{throw Error('Pharmacy restriction receipt uncertain. Retry the exact same request and key.');};
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return invalid();
 const r=raw as Partial<PharmacyBulkHoldReply>;
 if(body.lots.length<1||body.lots.length>25||new Set(body.lots.map(x=>x.batchId)).size!==body.lots.length||
   !Array.isArray(r.held)||r.heldCount!==body.lots.length||r.held.length!==body.lots.length||
   r.kind!==body.kind||typeof r.replayed!=='boolean'||r.physicalStockChanged!==false||
   r.financialPosting!==false||r.physicalRelocation!==false||r.physicalSegregationStillRequired!==true)
   return invalid();
 const sources=new Map(body.lots.map(l=>[l.batchId,l.locationId]));
 const received=new Set<string>(),receipts=new Set<string>();
 for(const entry of r.held){
   if(!entry||!uuid(entry.batchId)||!uuid(entry.locationId)||!uuid(entry.actionId)||
     sources.get(entry.batchId)!==entry.locationId||received.has(entry.batchId)||receipts.has(entry.actionId))
     return invalid();
   received.add(entry.batchId);receipts.add(entry.actionId);
 }
 return r as PharmacyBulkHoldReply;
}
