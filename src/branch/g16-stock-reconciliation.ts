import {g16Fail,g16PrincipalTx,type G16Principal,type G16Tx} from './g16-common.js';

/**
 * Owner-only diagnostic over the existing canonical stock authorities.
 * No correction, reconstructed location, or inferred opening is posted.
 * Called within a REPEATABLE READ tenant transaction.
 */
export async function g16StockReconciliationTx(tx:G16Tx,p:G16Principal,productId:string){
  await g16PrincipalTx(tx,p,true);
  const shop=p.actor.shopId;
  const result=await tx.query<{
    authorityMode:string;epoch:string;productId:string;productName:string;unitCode:string;
    tracked:boolean;globalPhysicalBase:string;globalReservedBase:string;locationPhysicalBase:string;
    locationReservedBase:string;inTransitBase:string;claimedBase:string;originalReservedBase:string;
    originalMovementBase:string;originalMovementMismatchCount:string;
    reservationMismatchCount:string;transferMismatchCount:string;orphanTransferEventCount:string;
    locations:{locationId:string;locationName:string;kind:string;physicalBase:string;reservedBase:string;
      eventPhysicalBase:string;eventReservedBase:string;claimedBase:string;hasBalance:boolean;balanced:boolean}[];
  }>(`
    WITH product AS (
      SELECT id,name,unit_code,track_stock,stock_on_hand,reserved_pieces
      FROM catalog_products WHERE shop_id=$1 AND id=$2
    ), global_movements AS (
      SELECT coalesce(sum(delta_pieces),0) AS physical,
        count(*) FILTER(WHERE before_pieces+delta_pieces<>after_pieces) AS invalid
      FROM stock_movements WHERE shop_id=$1 AND product_id=$2
    ), claims AS (
      SELECT * FROM line_location_reservations WHERE shop_id=$1 AND product_id=$2
    ), original AS (
      SELECT l.id,l.invoice_id,l.product_id,l.source_location_id,l.reserved_pieces,i.status
      FROM invoice_lines l JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
      WHERE l.shop_id=$1 AND l.product_id=$2
        AND (l.reserved_pieces>0 OR EXISTS(SELECT 1 FROM claims c WHERE c.invoice_line_id=l.id))
    ), reservation_mismatch AS (
      SELECT count(*) AS n FROM original o FULL JOIN claims c ON c.invoice_line_id=o.id
      WHERE o.id IS NULL OR c.invoice_line_id IS NULL OR o.status<>'POSTED'
        OR o.invoice_id IS DISTINCT FROM c.invoice_id OR o.product_id IS DISTINCT FROM c.product_id
        OR o.source_location_id IS DISTINCT FROM c.source_location_id
        OR o.reserved_pieces IS DISTINCT FROM c.reserved_base
    ), movements AS (
      SELECT location_id,sum(delta_physical_base) AS physical,sum(delta_reserved_base) AS reserved
      FROM location_stock_events WHERE shop_id=$1 AND product_id=$2 GROUP BY location_id
    ), location_claims AS (
      SELECT source_location_id,sum(reserved_base) AS reserved FROM claims GROUP BY source_location_id
    ), location_keys AS (
      SELECT location_id FROM location_stock WHERE shop_id=$1 AND product_id=$2
      UNION SELECT location_id FROM movements
      UNION SELECT source_location_id FROM location_claims
    ), local AS (
      SELECT k.location_id,l.name,l.kind,coalesce(s.physical_base,0) AS physical_base,
        coalesce(s.reserved_base,0) AS reserved_base,
        (s.location_id IS NOT NULL) AS has_balance,
        coalesce(m.physical,0) AS event_physical,coalesce(m.reserved,0) AS event_reserved,
        coalesce(c.reserved,0) AS claimed
      FROM location_keys k JOIN inventory_locations l ON l.shop_id=$1 AND l.id=k.location_id
      LEFT JOIN location_stock s ON s.shop_id=$1 AND s.product_id=$2 AND s.location_id=k.location_id
      LEFT JOIN movements m ON m.location_id=k.location_id
      LEFT JOIN location_claims c ON c.source_location_id=k.location_id
    ), transfer_events AS (
      SELECT t.transfer_id,
        coalesce(sum(-e.delta_physical_base) FILTER(WHERE e.source_kind='TRANSFER_DISPATCH'),0) AS dispatched,
        coalesce(sum(e.delta_physical_base) FILTER(WHERE e.source_kind='TRANSFER_ACCEPT'),0) AS accepted,
        coalesce(sum(e.delta_physical_base) FILTER(WHERE e.source_kind='TRANSFER_QUARANTINE'),0) AS quarantined,
        coalesce(sum(e.delta_physical_base) FILTER(WHERE e.source_kind='TRANSFER_RETURN'),0) AS returned,
        bool_and(coalesce(e.delta_reserved_base=0 AND e.actor_user_id=t.actor_user_id AND
          CASE e.source_kind WHEN 'TRANSFER_DISPATCH' THEN t.action='DISPATCH' AND e.location_id=h.source_location_id AND e.delta_physical_base<0
          WHEN 'TRANSFER_ACCEPT' THEN t.action='RECEIVE' AND e.location_id=h.destination_location_id AND e.delta_physical_base>0
          WHEN 'TRANSFER_QUARANTINE' THEN t.action='RECEIVE' AND e.location_id::text=t.event_detail->>'quarantineLocationId' AND e.delta_physical_base>0
          WHEN 'TRANSFER_RETURN' THEN t.action='RETURN_RECEIVE' AND e.location_id=h.source_location_id AND e.delta_physical_base>0
          ELSE false END,false)) AS valid
      FROM location_stock_events e JOIN branch_transfer_events t ON t.shop_id=e.shop_id AND t.id=e.source_id
      JOIN branch_transfers h ON h.shop_id=t.shop_id AND h.id=t.transfer_id
      WHERE e.shop_id=$1 AND e.product_id=$2 AND e.source_kind IN ('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_QUARANTINE','TRANSFER_RETURN')
      GROUP BY t.transfer_id
    ), transfer_lines AS (
      SELECT * FROM branch_transfer_lines WHERE shop_id=$1 AND product_id=$2
    ), transfer_mismatch AS (
      SELECT count(*) AS n FROM transfer_lines l FULL JOIN transfer_events e ON e.transfer_id=l.transfer_id
      WHERE l.id IS NULL OR e.valid=false
        OR l.dispatched_base<>coalesce(e.dispatched,0) OR l.accepted_base<>coalesce(e.accepted,0)
        OR l.quarantined_base<>coalesce(e.quarantined,0) OR l.return_received_base<>coalesce(e.returned,0)
    ), orphan_events AS (
      SELECT count(*) AS n FROM location_stock_events e
      LEFT JOIN branch_transfer_events t ON t.shop_id=e.shop_id AND t.id=e.source_id
      WHERE e.shop_id=$1 AND e.product_id=$2 AND e.source_kind IN ('TRANSFER_DISPATCH','TRANSFER_ACCEPT','TRANSFER_QUARANTINE','TRANSFER_RETURN')
        AND t.id IS NULL
    )
    SELECT coalesce(a.mode,'LEGACY') AS "authorityMode",coalesce(a.epoch,0)::text AS epoch,
      p.id AS "productId",p.name AS "productName",p.unit_code AS "unitCode",p.track_stock AS tracked,
      p.stock_on_hand::text AS "globalPhysicalBase",p.reserved_pieces::text AS "globalReservedBase",
      (SELECT physical::text FROM global_movements) AS "originalMovementBase",
      (SELECT invalid::text FROM global_movements) AS "originalMovementMismatchCount",
      (SELECT coalesce(sum(physical_base),0)::text FROM local) AS "locationPhysicalBase",
      (SELECT coalesce(sum(reserved_base),0)::text FROM local) AS "locationReservedBase",
      (SELECT coalesce(sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base),0)::text FROM transfer_lines) AS "inTransitBase",
      (SELECT coalesce(sum(reserved_base),0)::text FROM claims) AS "claimedBase",
      (SELECT coalesce(sum(reserved_pieces) FILTER(WHERE status='POSTED'),0)::text FROM original) AS "originalReservedBase",
      (SELECT n::text FROM reservation_mismatch) AS "reservationMismatchCount",
      (SELECT n::text FROM transfer_mismatch) AS "transferMismatchCount",
      (SELECT n::text FROM orphan_events) AS "orphanTransferEventCount",
      (SELECT coalesce(jsonb_agg(jsonb_build_object('locationId',location_id,'locationName',name,'kind',kind,
        'physicalBase',physical_base::text,'reservedBase',reserved_base::text,'eventPhysicalBase',event_physical::text,
        'eventReservedBase',event_reserved::text,'claimedBase',claimed::text,
        'hasBalance',has_balance,
        'balanced',has_balance AND physical_base=event_physical AND reserved_base=event_reserved AND reserved_base=claimed AND (kind<>'QUARANTINE' OR reserved_base=0))
        ORDER BY location_id),'[]'::jsonb) FROM local) AS locations
    FROM product p LEFT JOIN g16_shop_authority a ON a.shop_id=$1
  `,[shop,productId]);
  const r=result.rows[0];
  if(!r) return g16Fail('G16_PRODUCT_NOT_FOUND',404);
  const issues:string[]=[];
  if(r.authorityMode!=='ACTIVE'||!r.tracked)issues.push('NOT_ACTIVE_TRACKED_STOCK');
  if(!r.locations.length)issues.push('NO_LOCATION_EVIDENCE');
  if(BigInt(r.inTransitBase)<0n||BigInt(r.locationPhysicalBase)+BigInt(r.inTransitBase)!==BigInt(r.globalPhysicalBase))
    issues.push('GLOBAL_PHYSICAL_MISMATCH');
  if(r.originalMovementBase!==r.globalPhysicalBase||r.originalMovementMismatchCount!=='0')
    issues.push('ORIGINAL_MOVEMENT_MISMATCH');
  if([r.locationReservedBase,r.claimedBase,r.originalReservedBase].some(x=>x!==r.globalReservedBase))
    issues.push('GLOBAL_RESERVATION_MISMATCH');
  if(r.locations.some(l=>!l.balanced))issues.push('LOCATION_EVIDENCE_MISMATCH');
  if(r.reservationMismatchCount!=='0')issues.push('ORIGINAL_RESERVATION_MISMATCH');
  if(r.transferMismatchCount!=='0'||r.orphanTransferEventCount!=='0')issues.push('TRANSFER_EVENT_MISMATCH');
  return {...r,issues,balanced:issues.length===0,
    scope:'AGGREGATE_AND_LOCATION_EVIDENCE_ONLY' as const};
}
