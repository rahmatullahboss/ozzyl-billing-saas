import type {G16Tx,G16Principal} from './g16-common.js';
import {g16PrincipalTx,g16BranchTx,g16Fail} from './g16-common.js';

/**
 * Event-aware branch report, not a redistribution of historic shop totals.
 * A branch's issue/collection/refund dates are independent accounting facts.
 * Existing older NULL source branches remain explicitly UNATTRIBUTED.
 */
export async function g16BranchSummaryTx(tx:G16Tx,p:G16Principal,branchId:string){
  await g16PrincipalTx(tx,p);
  const shopId=p.actor.shopId;
  const branch=await g16BranchTx(tx,p,branchId,'VIEW');
  const mode=await tx.query<{mode:string;epoch:string}>(`
    SELECT mode,epoch::text FROM g16_shop_authority WHERE shop_id=$1`,[shopId]);
  const stock=await tx.query(`SELECT l.kind,
      COALESCE(SUM(s.physical_base),0)::text AS "physicalBase",
      COALESCE(SUM(s.reserved_base),0)::text AS "reservedBase",
      COALESCE(SUM(CASE WHEN l.kind='QUARANTINE' THEN 0
        ELSE s.physical_base-s.reserved_base END),0)::text AS "availableBase",
      COUNT(DISTINCT s.product_id)::text AS "productCount"
    FROM inventory_locations l
    LEFT JOIN location_stock s ON s.shop_id=l.shop_id AND s.location_id=l.id
    WHERE l.shop_id=$1 AND l.branch_id=$2
    GROUP BY l.kind ORDER BY l.kind`,[shopId,branchId]);
  const transfer=await tx.query(`SELECT
      COUNT(DISTINCT t.id) FILTER (WHERE t.status NOT IN ('RECEIVED','CANCELLED'))::text AS "openCount",
      COUNT(DISTINCT t.id) FILTER (WHERE t.status='RECEIVED')::text AS "completedCount",
      COALESCE(SUM(CASE WHEN src.branch_id=$2 THEN
        l.dispatched_base-l.accepted_base-l.quarantined_base-l.lost_base-l.return_received_base
        ELSE 0 END),0)::text AS "outboundInTransitBase",
      COALESCE(SUM(CASE WHEN dst.branch_id=$2 THEN
        l.dispatched_base-l.accepted_base-l.quarantined_base-l.lost_base-l.return_received_base
        ELSE 0 END),0)::text AS "inboundInTransitBase"
    FROM branch_transfers t
    JOIN inventory_locations src ON src.shop_id=t.shop_id AND src.id=t.source_location_id
    JOIN inventory_locations dst ON dst.shop_id=t.shop_id AND dst.id=t.destination_location_id
    LEFT JOIN branch_transfer_lines l ON l.shop_id=t.shop_id AND l.transfer_id=t.id
    WHERE t.shop_id=$1 AND (src.branch_id=$2 OR dst.branch_id=$2)`,[shopId,branchId]);
  const basics={branch:{id:branch.id,code:branch.code,name:branch.name},
    authority:{mode:mode.rows[0]?.mode??'LEGACY',epoch:mode.rows[0]?.epoch??'0',
      certified:mode.rows[0]?.mode==='ACTIVE'},
    stockByKind:stock.rows,transfers:transfer.rows[0]??null};
  if(p.actor.role!=='OWNER')return {...basics,finance:null,financeVisibility:'OWNER_ONLY' as const};
  const financial=await tx.query(`SELECT
      (SELECT COALESCE(SUM(total_minor),0)::text
       FROM invoices WHERE shop_id=$1 AND issue_branch_id=$2
         AND status IN ('POSTED','REFUNDED')) AS "issuedMinor",
      (SELECT COALESCE(SUM(p.amount_minor),0)::text
       FROM invoice_payments p WHERE p.shop_id=$1 AND p.collected_branch_id=$2) AS "collectedMinor",
      (SELECT COALESCE(SUM(r.amount_minor),0)::text
       FROM refund_records r WHERE r.shop_id=$1 AND r.refund_branch_id=$2) AS "refundedMinor",
      (SELECT COALESCE(SUM(e.amount_minor) FILTER (
          WHERE e.event_kind IN('CASH_SALE','CASH_COLLECTION')),0)::text
       FROM cash_drawer_events e WHERE e.shop_id=$1 AND e.branch_id=$2) AS "cashDrawerCollectedMinor",
      (SELECT COUNT(*)::text FROM cash_shifts WHERE shop_id=$1 AND branch_id=$2)
        AS "shiftCount"`,[shopId,branchId]);
  const unattributed=await tx.query(`SELECT
    (SELECT COUNT(*)::text FROM invoices WHERE shop_id=$1 AND issue_branch_id IS NULL)
      AS "historicInvoices",
    (SELECT COUNT(*)::text FROM invoice_payments
      WHERE shop_id=$1 AND collected_branch_id IS NULL)
      AS "historicCollections",
    (SELECT COUNT(*)::text FROM refund_records
      WHERE shop_id=$1 AND refund_branch_id IS NULL)
      AS "historicRefunds",
    (SELECT COUNT(*)::text FROM cash_shifts
      WHERE shop_id=$1 AND branch_id IS NULL)
      AS "historicShifts"`,[shopId]);
  return {...basics,finance:financial.rows[0],
    unapportionedHistory:unattributed.rows[0],
    financeVisibility:'OWNER' as const,
    reportingNote:'Branch event dates are distinct; historical NULL branch is not estimated'};
}
