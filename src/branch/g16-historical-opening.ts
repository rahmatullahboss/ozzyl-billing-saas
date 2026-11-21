import {createHash} from 'node:crypto';
import type {G16CutoverEvidence} from '../../shared/g16-branch-warehouse-contract.js';
import {g16Fail,type G16Tx} from './g16-common.js';
import {historicalTransferProofTx} from './g16-historical-transfer-proof.js';
import {historicalClosedReservationsTx} from './g16-historical-closed-reservation.js';
import {historicalProcurementProofTx} from './g16-historical-procurement.js';
import {historicalQuarantineProofTx} from './g16-historical-quarantine.js';
import {historicalCountProofTx} from './g16-historical-cycle-count.js';
import {historicalCustomerReturnProofTx} from './g16-historical-customer-return.js';

/**
 * Adopt an intact, previously witnessed PCS location ledger without posting
 * another opening or reserve. The caller holds the exclusive opening epoch
 * fence and has independently certified the current original invoice lines.
 * Accepts only exactly replayed completed original PCS transfers.
 * Unsupported historical writers and unknown legacy reservations remain held.
 */
export async function g16HistoricalOpeningProofTx(tx:G16Tx,shop:string,epoch:number,evidence:G16CutoverEvidence){
  const prior=await tx.query<{occupied:boolean;transfers:boolean}>(`SELECT
    EXISTS(SELECT 1 FROM location_stock WHERE shop_id=$1) AS occupied,
    EXISTS(SELECT 1 FROM branch_transfers WHERE shop_id=$1) AS transfers`,[shop]);
  const state=prior.rows[0];
  if(!state||state.transfers&&!state.occupied)g16Fail('G16_OPENING_HISTORICAL_TRANSFER_HOLD');
  if(!state.occupied){
    if(evidence.products.some(x=>x.openReservations.length||x.legacyReservedBase!==0))
      g16Fail('G16_OPENING_HISTORICAL_CUSTODY_HOLD');
    return null;
  }
  const wanted=new Map<string,{physical:string;reserved:bigint}>();
  const claims=new Map<string,{product:string;location:string;base:string}>();
  for(const p of evidence.products){
    for(const l of p.locationCounts)wanted.set(p.productId+':'+l.locationId,{physical:String(l.countedPhysicalBase),reserved:0n});
    for(const c of p.openReservations){
      if(claims.has(c.invoiceLineId))g16Fail('G16_OPENING_DUPLICATE_HISTORICAL_CLAIM');
      claims.set(c.invoiceLineId,{product:p.productId,location:c.locationId,base:String(c.reservedBase)});
      const w=wanted.get(p.productId+':'+c.locationId);
      if(!w) return g16Fail('G16_OPENING_HISTORICAL_LOCATION_MISMATCH');
      w.reserved+=BigInt(c.reservedBase);
    }
  }
  const rows=await tx.query<{product_id:string;location_id:string;physical_base:string;reserved_base:string;revision:string}>(`
    SELECT product_id,location_id,physical_base::text,reserved_base::text,revision::text
    FROM location_stock WHERE shop_id=$1 ORDER BY product_id,location_id`,[shop]);
  if(rows.rows.length!==wanted.size)g16Fail('G16_OPENING_HISTORICAL_LOCATION_MISMATCH');
  const saved=await tx.query<{invoice_line_id:string;invoice_id:string;product_id:string;source_location_id:string;reserved_base:string;provenance_digest:string}>(`
    SELECT invoice_line_id,invoice_id,product_id,source_location_id,reserved_base::text,provenance_digest
    FROM line_location_reservations WHERE shop_id=$1 ORDER BY invoice_line_id`,[shop]);
  if(saved.rows.length!==claims.size)g16Fail('G16_OPENING_HISTORICAL_CLAIM_MISMATCH');
  for(const c of saved.rows){
    const match=claims.get(c.invoice_line_id);
    if(!match||match.product!==c.product_id||match.location!==c.source_location_id||match.base!==c.reserved_base)
      g16Fail('G16_OPENING_HISTORICAL_CLAIM_MISMATCH');
  }
  const transfers=state.transfers?await historicalTransferProofTx(tx,shop,new Set(wanted.keys())):null;
  const events=await tx.query<{id:string;product_id:string;location_id:string;source_kind:string;source_id:string;
    before_physical_base:string;delta_physical_base:string;after_physical_base:string;
    before_reserved_base:string;delta_reserved_base:string;after_reserved_base:string;actor_user_id:string;recorded:string;valid:boolean}>(`
    SELECT e.id,e.product_id,e.location_id,e.source_kind,e.source_id,
      e.before_physical_base::text,e.delta_physical_base::text,e.after_physical_base::text,
      e.before_reserved_base::text,e.delta_reserved_base::text,e.after_reserved_base::text,e.actor_user_id,
      to_char(e.recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI:SS.US') AS recorded,
      CASE e.source_kind
        WHEN 'CUTOVER' THEN e.before_physical_base=0 AND e.before_reserved_base=0 AND e.delta_reserved_base=0 AND e.delta_physical_base>0
          AND EXISTS(SELECT 1 FROM g16_opening_counts c JOIN g16_opening_witnesses w ON w.shop_id=c.shop_id AND w.count_id=c.id
            WHERE c.shop_id=e.shop_id AND c.id=e.source_id AND c.product_id=e.product_id AND c.location_id=e.location_id
              AND c.authority_epoch<$2 AND c.counted_base=e.delta_physical_base AND w.counted_base=c.counted_base
              AND c.primary_actor_user_id<>w.witness_actor_user_id)
        WHEN 'RESERVE' THEN e.delta_physical_base=0 AND e.delta_reserved_base>0
          AND EXISTS(SELECT 1 FROM line_location_reservations r WHERE r.shop_id=e.shop_id AND r.invoice_line_id=e.source_id
            AND r.product_id=e.product_id AND r.source_location_id=e.location_id)
        WHEN 'HANDOVER' THEN e.delta_physical_base<0 AND e.delta_reserved_base=e.delta_physical_base
          AND EXISTS(SELECT 1 FROM stock_movements m JOIN line_location_reservations r
            ON r.shop_id=m.shop_id AND r.invoice_line_id=m.invoice_line_id AND r.product_id=m.product_id
            WHERE m.shop_id=e.shop_id AND m.product_id=e.product_id AND m.handover_line_id=e.source_id
              AND m.kind='SALE' AND m.location_id=e.location_id AND r.source_location_id=e.location_id
              AND m.delta_pieces=e.delta_physical_base AND m.actor_user_id=e.actor_user_id)
        ELSE false END AS valid
    FROM location_stock_events e WHERE e.shop_id=$1 ORDER BY e.id LIMIT 25001`,[shop,epoch]);
  if(events.rows.length>25000)g16Fail('G16_OPENING_HISTORICAL_LEDGER_REVIEW_REQUIRED');
  const returned=await historicalCustomerReturnProofTx(tx,shop,events.rows);
  const closed=await historicalClosedReservationsTx(tx,shop,events.rows,returned?.lineIds??[]);
  const procurement=await historicalProcurementProofTx(tx,shop,events.rows);
  const quarantine=await historicalQuarantineProofTx(tx,shop,events.rows,transfers?.quarantineOrigins??[]);
  const counts=await historicalCountProofTx(tx,shop,epoch,events.rows);
  const sums=new Map<string,{physical:bigint;reserved:bigint;openings:number}>();
  const chains=new Map<string,typeof events.rows>();
  for(const e of events.rows){
    const k=e.product_id+':'+e.location_id;
    if((!e.valid&&!transfers?.used.has(e.id)&&!closed?.used.has(e.id)&&!procurement?.used.has(e.id)&&!quarantine?.used.has(e.id)&&!counts?.used.has(e.id)&&!returned?.used.has(e.id))||!wanted.has(k))g16Fail('G16_OPENING_HISTORICAL_EVENT_UNPROVEN');
    const sum=sums.get(k)??{physical:0n,reserved:0n,openings:0};
    sum.physical+=BigInt(e.delta_physical_base);sum.reserved+=BigInt(e.delta_reserved_base);
    if(e.source_kind==='CUTOVER')sum.openings++;
    sums.set(k,sum);
    const chain=chains.get(k)??[];chain.push(e);chains.set(k,chain);
  }
  for(const row of rows.rows){
    const k=row.product_id+':'+row.location_id;
    const w=wanted.get(k),sum=sums.get(k)??{physical:0n,reserved:0n,openings:0};
    if(!w||row.physical_base!==w.physical||BigInt(row.reserved_base)!==w.reserved||
       sum.physical!==BigInt(row.physical_base)||sum.reserved!==BigInt(row.reserved_base)||
       sum.openings>1)
      g16Fail('G16_OPENING_HISTORICAL_BALANCE_MISMATCH');
    // A location created after cutover requires a proved zero-origin inbound
    // movement and an uninterrupted exact local event chain.
    if(sum.openings===0){
      const chain=(chains.get(k)??[]).sort((a,b)=>a.recorded.localeCompare(b.recorded)||a.id.localeCompare(b.id));
      let physical='0',reserved='0',time='';
      for(const [index,e] of chain.entries()){
        if(index===0&&(!['GRN','TRANSFER_ACCEPT','TRANSFER_QUARANTINE','TRANSFER_RETURN'].includes(e.source_kind)&&
          !(e.source_kind==='ADJUST'&&quarantine?.used.has(e.id))||BigInt(e.delta_physical_base)<=0n))
          g16Fail('G16_OPENING_HISTORICAL_DYNAMIC_ORIGIN_UNPROVEN');
        if(e.before_physical_base!==physical||e.before_reserved_base!==reserved||!e.recorded||e.recorded<=time)
          g16Fail('G16_OPENING_HISTORICAL_DYNAMIC_ORIGIN_UNPROVEN');
        physical=e.after_physical_base;reserved=e.after_reserved_base;time=e.recorded;
      }
      if(physical!==row.physical_base||reserved!==row.reserved_base)g16Fail('G16_OPENING_HISTORICAL_DYNAMIC_ORIGIN_UNPROVEN');
    }
  }
  return createHash('sha256').update(JSON.stringify({rows:rows.rows,claims:saved.rows,events:events.rows,...(transfers?{transfers:transfers.evidence}:{}),...(closed?{closed:closed.evidence}:{}),...(procurement?{procurement:procurement.evidence}:{}),...(quarantine?{quarantine:quarantine.evidence}:{}),...(counts?{counts:counts.evidence}:{}),...(returned?{returned:returned.evidence}:{})})).digest('hex');
}
