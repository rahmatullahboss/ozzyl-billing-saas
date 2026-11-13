/** A00: production READ ONLY finance audit. Only aggregate counts are emitted;
 * no customer/actor/transaction rows, writes, migrations or deployment.
 * This cannot attest physically counted cash or actual bank settlement.
 */
import {spawnSync} from 'node:child_process';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const project='ozzyl-billing',container='ozzyl-billing-postgres-1';
const counts=['migrationCount','cashShifts','cashOpenShifts','cashClosedShifts',
  'cashDrawerEvents','cashRefundPayouts','cashSnapshotMismatches',
  'cashPayoutEventMismatches','cashRefundEventMismatches',
  'supplierReturns','supplierAllocations','supplierReceivables',
  'supplierRefundReceipts','supplierUnallocatedReturns',
  'supplierAllocationAmountMismatches','supplierReceivableMismatches',
  'supplierOverReceivedClaims','supplierUnrecordedReceipts'];
const anomalyKeys=['cashSnapshotMismatches','cashPayoutEventMismatches',
  'cashRefundEventMismatches','supplierUnallocatedReturns',
  'supplierAllocationAmountMismatches','supplierReceivableMismatches',
  'supplierOverReceivedClaims','supplierUnrecordedReceipts'];
export function assessFinanceReadOnlyCounts(raw){
  const valid=raw&&typeof raw==='object'&&counts.every(k=>
    Number.isSafeInteger(raw[k])&&raw[k]>=0);
  const mismatch=valid?anomalyKeys.reduce((sum,k)=>sum+raw[k],0):null;
  const activity=valid&&(
    raw.cashShifts+raw.cashDrawerEvents+raw.cashRefundPayouts+
    raw.supplierReturns+raw.supplierAllocations+
    raw.supplierReceivables+raw.supplierRefundReceipts>0);
  return {
    status:!valid?'READONLY_FINANCE_DATA_UNAVAILABLE':
      raw.migrationCount!==61?'READONLY_FINANCE_SCHEMA_MISMATCH':
        mismatch>0?'READONLY_FINANCE_INTEGRITY_HOLD':
          'READONLY_FINANCE_AGGREGATES_PASS',
    source:'running PostgreSQL aggregate SELECT, REPEATABLE READ READ ONLY',
    migrationCount:valid?raw.migrationCount:null,
    cashShifts:valid?raw.cashShifts:null,
    cashClosedShifts:valid?raw.cashClosedShifts:null,
    cashRefundPayouts:valid?raw.cashRefundPayouts:null,
    supplierReturns:valid?raw.supplierReturns:null,
    supplierAllocations:valid?raw.supplierAllocations:null,
    supplierReceivables:valid?raw.supplierReceivables:null,
    supplierRefundReceipts:valid?raw.supplierRefundReceipts:null,
    anomalies:valid?Object.fromEntries(anomalyKeys.map(k=>[k,raw[k]])):null,
    financeActivityObserved:!!activity,
    physicalWitnessStatus:activity?'NOT_ATTESTED':'NO_LIVE_ACTIVITY_TO_WITNESS',
    actualCashCountCertified:false,bankOrProviderSettlementCertified:false,
    productionDataModified:false,transactionMode:'READ ONLY',
    releaseAuthorized:false
  };
}
function run(args){
  const out=spawnSync('docker',args,{
    cwd:root,encoding:'utf8',timeout:15000,maxBuffer:250000
  });
  if(out.error||out.status!==0)throw Error('READ_ONLY_FINANCE_INSPECTION_UNAVAILABLE');
  return out.stdout.trim();
}
const sql="BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET LOCAL statement_timeout='3000ms';\nWITH events AS (\n SELECT shop_id,shift_id,\n  coalesce(sum(amount_minor) FILTER(WHERE event_kind IN ('CASH_SALE','CASH_COLLECTION')),0) AS collected,\n  coalesce(sum(amount_minor) FILTER(WHERE event_kind='CASH_REFUND'),0) AS refunded,\n  coalesce(sum(amount_minor) FILTER(WHERE event_kind='CASH_PAID_OUT'),0) AS paidout,\n  coalesce(sum(amount_minor) FILTER(WHERE event_kind='CASH_TOPUP'),0) AS topups\n FROM cash_drawer_events GROUP BY shop_id,shift_id\n), cash_integrity AS (\n SELECT count(*) FILTER(WHERE s.status='CLOSED' AND (\n  s.collected_cash_minor IS DISTINCT FROM coalesce(e.collected,0) OR\n  s.cash_refunds_minor IS DISTINCT FROM coalesce(e.refunded,0) OR\n  s.cash_paid_out_minor IS DISTINCT FROM coalesce(e.paidout,0) OR\n  s.cash_topups_minor IS DISTINCT FROM coalesce(e.topups,0) OR\n  s.expected_cash_minor IS DISTINCT FROM (\n   s.opening_float_minor+coalesce(e.collected,0)+coalesce(e.topups,0)-\n   coalesce(e.refunded,0)-coalesce(e.paidout,0)\n  ) OR s.variance_minor IS DISTINCT FROM (s.counted_cash_minor-s.expected_cash_minor)\n )) AS mismatch FROM cash_shifts s\n LEFT JOIN events e ON e.shop_id=s.shop_id AND e.shift_id=s.id\n), allocation_integrity AS (\n SELECT\n  count(*) FILTER(WHERE a.ap_offset_minor+a.receivable_minor<>r.credit_minor) AS mismatch,\n  count(*) FILTER(WHERE (a.receivable_minor>0 AND\n     (rec.id IS NULL OR rec.amount_minor<>a.receivable_minor)) OR\n    (a.receivable_minor=0 AND rec.id IS NOT NULL)) AS receivable_mismatch\n FROM purchase_supplier_return_allocations a\n JOIN purchase_supplier_returns r ON r.shop_id=a.shop_id AND r.id=a.return_id\n LEFT JOIN purchase_supplier_refund_receivables rec ON rec.shop_id=a.shop_id AND\n   rec.return_allocation_id=a.id\n), receipts AS (\n SELECT shop_id,receivable_id,sum(amount_minor) AS total_received\n FROM purchase_supplier_refund_receipts GROUP BY shop_id,receivable_id\n)\nSELECT jsonb_build_object(\n 'migrationCount',(SELECT count(*) FROM schema_migrations),\n 'cashShifts',(SELECT count(*) FROM cash_shifts),\n 'cashOpenShifts',(SELECT count(*) FROM cash_shifts WHERE status='OPEN'),\n 'cashClosedShifts',(SELECT count(*) FROM cash_shifts WHERE status='CLOSED'),\n 'cashDrawerEvents',(SELECT count(*) FROM cash_drawer_events),\n 'cashRefundPayouts',(SELECT count(*) FROM cash_refund_payouts),\n 'cashSnapshotMismatches',(SELECT mismatch FROM cash_integrity),\n 'cashPayoutEventMismatches',(\n  SELECT count(*) FROM cash_refund_payouts p LEFT JOIN cash_drawer_events d\n   ON d.shop_id=p.shop_id AND d.id=p.id AND d.shift_id=p.shift_id\n  WHERE d.id IS NULL OR d.event_kind<>'CASH_REFUND' OR\n   d.amount_minor<>p.amount_minor OR d.actor_user_id<>p.owner_user_id\n ),\n 'cashRefundEventMismatches',(\n  SELECT count(*) FROM cash_drawer_events d\n  LEFT JOIN cash_refund_payouts p ON p.shop_id=d.shop_id AND p.id=d.id\n  WHERE d.event_kind='CASH_REFUND' AND p.id IS NULL\n ),\n 'supplierReturns',(SELECT count(*) FROM purchase_supplier_returns),\n 'supplierAllocations',(SELECT count(*) FROM purchase_supplier_return_allocations),\n 'supplierReceivables',(SELECT count(*) FROM purchase_supplier_refund_receivables),\n 'supplierRefundReceipts',(SELECT count(*) FROM purchase_supplier_refund_receipts),\n 'supplierUnallocatedReturns',(\n  SELECT count(*) FROM purchase_supplier_returns r\n  LEFT JOIN purchase_supplier_return_allocations a\n  ON a.shop_id=r.shop_id AND a.return_id=r.id WHERE a.id IS NULL\n ),\n 'supplierAllocationAmountMismatches',(SELECT mismatch FROM allocation_integrity),\n 'supplierReceivableMismatches',(SELECT receivable_mismatch FROM allocation_integrity),\n 'supplierOverReceivedClaims',(\n  SELECT count(*) FROM purchase_supplier_refund_receivables r\n  LEFT JOIN receipts s ON s.shop_id=r.shop_id AND s.receivable_id=r.id\n  WHERE coalesce(s.total_received,0)>r.amount_minor\n ),\n 'supplierUnrecordedReceipts',(\n  SELECT count(*) FROM purchase_supplier_refund_receipts WHERE recorded_only IS DISTINCT FROM true\n )\n)::text;\nCOMMIT;";
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  let report;
  try{
    const projectLabel=run(['inspect',container,'--format',
      '{{index .Config.Labels "com.docker.compose.project"}}']);
    if(projectLabel!==project)throw Error('NOT_EXPECTED_PRODUCTION_PROJECT');
    const output=run(['exec',container,'psql','-X','-A','-t',
      '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',sql]);
    const lines=output.split(/\r?\n/).filter(Boolean);
    if(lines[0]!=='BEGIN'||lines[1]!=='SET'||lines.at(-1)!=='COMMIT')
      throw Error('READ_ONLY_SQL_TRANSACTION_INCOMPLETE');
    report=assessFinanceReadOnlyCounts(JSON.parse(lines[2]));
  }catch{
    report=assessFinanceReadOnlyCounts(null);
  }
  console.log(JSON.stringify(report));
  if(report.status!=='READONLY_FINANCE_AGGREGATES_PASS')process.exitCode=2;
}
