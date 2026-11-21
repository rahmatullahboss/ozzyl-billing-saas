import type {PoolClient} from 'pg';
import {loadHistoricalProductValuation} from './cogs-historical-valuation.js';

/** Location custody is not a branch cost ledger. The only cost pool is the
 * original shop-wide WAC. Report an exact allocation solely when all physical
 * units reconcile and the branch owns the entire pool (or none of it).
 * Split pools expose a rational indicative share, not posted branch cost. */
export function reconcileLocationValue(input:{
 globalPhysical:string|null;globalAssetMinor:string|null;
 locations:readonly {branchId:string|null;historicalPhysical:string;historicalReserved:string;currentPhysical:string;currentReserved:string;allDeltaPhysical:string;allDeltaReserved:string;invalid:boolean}[];
 branchId:string;
}){
 const unknown=(reason:string)=>({status:'UNKNOWN' as const,reason,branchPhysicalBase:null,branchReservedBase:null,
  otherPhysicalBase:null,sharedPhysicalBase:null,unlocatedPhysicalBase:null,exactAssetMinor:null,indicativeShare:null});
 const natural=(s:string)=>/^(0|[1-9]\d*)$/.test(s);
 if(input.globalPhysical===null||!natural(input.globalPhysical))return unknown('GLOBAL_PHYSICAL_EVIDENCE_UNKNOWN');
 let local=0n,branch=0n,reserved=0n,shared=0n;
 for(const r of input.locations){
  if(r.invalid||[r.historicalPhysical,r.historicalReserved,r.currentPhysical,r.currentReserved,r.allDeltaPhysical,r.allDeltaReserved].some(x=>!natural(x))||
     r.currentPhysical!==r.allDeltaPhysical||r.currentReserved!==r.allDeltaReserved||
     BigInt(r.historicalReserved)>BigInt(r.historicalPhysical))return unknown('LOCATION_LEDGER_NOT_RECONCILED');
  const n=BigInt(r.historicalPhysical);local+=n;
  if(r.branchId===input.branchId){branch+=n;reserved+=BigInt(r.historicalReserved);}
  else if(r.branchId===null)shared+=n;
 }
 const global=BigInt(input.globalPhysical);
 if(local>global)return unknown('LOCATION_EXCEEDS_GLOBAL_PHYSICAL');
 const base={branchPhysicalBase:String(branch),branchReservedBase:String(reserved),
  otherPhysicalBase:String(local-branch-shared),sharedPhysicalBase:String(shared),
  unlocatedPhysicalBase:String(global-local)};
 if(local!==global)return {...base,status:'UNKNOWN' as const,reason:'GLOBAL_LOCATION_GAP',exactAssetMinor:null,indicativeShare:null};
 if(input.globalAssetMinor===null||!natural(input.globalAssetMinor))return {...base,status:'UNKNOWN' as const,reason:'GLOBAL_COST_UNKNOWN',exactAssetMinor:null,indicativeShare:null};
 const asset=BigInt(input.globalAssetMinor);
 if(global===0n&&asset!==0n)return unknown('ZERO_PHYSICAL_NONZERO_ASSET');
 if(branch===0n||branch===global)return {...base,status:'WHOLE_POOL' as const,reason:null,
  exactAssetMinor:branch===0n?'0':String(asset),indicativeShare:null};
 return {...base,status:'SPLIT_POOL' as const,reason:'BRANCH_COST_POOL_NOT_INDEPENDENT',
  exactAssetMinor:null,indicativeShare:{numeratorMinor:String(asset*branch),denominator:String(global)}};
}
type LocationValueInput=Parameters<typeof reconcileLocationValue>[0]['locations'][number];
export async function loadHistoricalBranchProductValuation(tx:PoolClient,shopId:string,branchId:string,productId:string,through:string){
 const branch=(await tx.query<{id:string}>(`SELECT id FROM branches WHERE shop_id=$1 AND id=$2`,[shopId,branchId])).rows[0];
 if(!branch)return null;
 const global=await loadHistoricalProductValuation(tx,shopId,productId,through);
 if(!global)return null;
 const basis={shopId,branchId,productId,through,cutoff:global.cutoff,completeDay:global.completeDay,productName:global.productName,
  unitCode:global.unitCode,scope:'RECORDED_LOCATION_CURRENT_BRANCH_MAPPING' as const,branchHistoryVerified:false as const,
  actualBranchCostLedger:false as const,globalPhysicalBase:global.physicalBase,globalAssetMinor:global.exactAssetMinor};
 const unknown=(reason:string)=>({...basis,status:'UNKNOWN' as const,reason,branchPhysicalBase:null,branchReservedBase:null,
  otherPhysicalBase:null,sharedPhysicalBase:null,unlocatedPhysicalBase:null,exactAssetMinor:null,indicativeShare:null});
 // Do not infer a historical location from a legacy invoice. A witnessed ACTIVE
 // authority must have existed by the requested cutoff.
 const authority=(await tx.query<{ready:boolean}>(`SELECT mode='ACTIVE' AND approved_by IS NOT NULL AND approved_at IS NOT NULL
  AND approved_at<$2::timestamptz AS ready FROM g16_shop_authority WHERE shop_id=$1`,[shopId,global.cutoff])).rows[0];
 if(authority?.ready!==true)return unknown('LOCATION_AUTHORITY_NOT_CERTIFIED_AT_CUTOFF');
 const events=(await tx.query<{n:string}>(`SELECT count(*)::text n FROM location_stock_events WHERE shop_id=$1 AND product_id=$2`,[shopId,productId])).rows[0];
 if(BigInt(events.n)>10000n)return unknown('LOCATION_EVENT_SCAN_LIMIT');
 const rows=await tx.query<LocationValueInput>(`
 SELECT l.branch_id AS "branchId",s.physical_base::text AS "currentPhysical",s.reserved_base::text AS "currentReserved",
   COALESCE(sum(e.delta_physical_base) FILTER(WHERE e.recorded_at<$3::timestamptz),0)::text AS "historicalPhysical",
   COALESCE(sum(e.delta_reserved_base) FILTER(WHERE e.recorded_at<$3::timestamptz),0)::text AS "historicalReserved",
   COALESCE(sum(e.delta_physical_base),0)::text AS "allDeltaPhysical",
   COALESCE(sum(e.delta_reserved_base),0)::text AS "allDeltaReserved",
   COALESCE(bool_or(e.recorded_at<l.created_at OR e.recorded_at>transaction_timestamp()
     OR e.before_physical_base+e.delta_physical_base<>e.after_physical_base
     OR e.before_reserved_base+e.delta_reserved_base<>e.after_reserved_base),false) AS invalid
 FROM location_stock s JOIN inventory_locations l ON l.shop_id=s.shop_id AND l.id=s.location_id
 LEFT JOIN location_stock_events e ON e.shop_id=s.shop_id AND e.product_id=s.product_id AND e.location_id=s.location_id
 WHERE s.shop_id=$1 AND s.product_id=$2
 GROUP BY l.id,l.branch_id,s.physical_base,s.reserved_base
 ORDER BY l.id LIMIT 501`,[shopId,productId,global.cutoff]);
 if(rows.rows.length>500)return unknown('LOCATION_SCAN_LIMIT');
 return {...basis,...reconcileLocationValue({globalPhysical:global.physicalBase,globalAssetMinor:global.exactAssetMinor,
  branchId,locations:rows.rows})};
}
