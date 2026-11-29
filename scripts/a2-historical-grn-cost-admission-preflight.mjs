/**
 * Read-only historical Pharmacy acquisition-cost admission scan.
 * A missing/ambiguous ORIGINAL receipt cost must never be silently filled
 * from current weighted average cost. This detects imported legacy source
 * gaps and duplicates; it does not itself repair any customer's history.
 */
import assert from 'node:assert/strict';

export function historicalGrnCostScanSql(schema='public'){
 assert.ok(schema==='public'||schema==='pg_temp');
 const t=x=>schema+'.'+x;
 return `WITH source_duplicates AS (
   SELECT shop_id,purchase_receipt_line_id
   FROM ${t('pharmacy_batches')}
   WHERE purchase_receipt_line_id IS NOT NULL
   GROUP BY shop_id,purchase_receipt_line_id
   HAVING count(*)>1
 ) SELECT
   (SELECT count(*)::int FROM ${t('pharmacy_batches')} b
      WHERE b.purchase_receipt_line_id IS NULL AND
       b.saleable_pieces+b.quarantined_pieces>0) AS "activeBatchesWithoutOriginalGrn",
   (SELECT count(*)::int FROM ${t('pharmacy_batches')} b
      WHERE b.purchase_receipt_line_id IS NULL AND
        b.saleable_pieces+b.quarantined_pieces=0) AS "inactiveLegacyLotsWithoutOriginalGrn",
   (SELECT count(*)::int FROM ${t('pharmacy_batches')} b
      LEFT JOIN ${t('purchase_receipt_lines')} l
       ON l.shop_id=b.shop_id AND l.id=b.purchase_receipt_line_id
      WHERE b.purchase_receipt_line_id IS NOT NULL AND
       (l.id IS NULL OR l.product_id IS DISTINCT FROM b.product_id
        OR l.received_cost_minor IS NULL OR l.received_cost_minor<0
        OR l.received_base_units IS NULL OR l.received_base_units<=0))
       AS "invalidOriginalAcquisitionEvidence",
   (SELECT count(*)::int FROM source_duplicates)
       AS "duplicatedOriginalGrnSources"`;
}
export async function historicalGrnCostCounts(client,schema='public'){
 const x=(await client.query(historicalGrnCostScanSql(schema))).rows;
 assert.equal(x.length,1);
 const result=x[0];
 for(const value of Object.values(result))
  assert.ok(Number.isInteger(value)&&value>=0);
 return result;
}
export function assertHistoricalGrnCostReady(counts){
 assert.deepEqual(Object.entries(counts).filter(([,n])=>n!==0),[],
   'HISTORICAL_GRN_ACQUISITION_COST_OWNER_RECONCILIATION_REQUIRED');
}
export async function verifyHistoricalGrnCostDiagnosticWithTemporaryFixtures(client){
 await client.query(`CREATE TEMP TABLE pharmacy_batches AS
  SELECT shop_id,id,product_id,purchase_receipt_line_id,
   saleable_pieces,quarantined_pieces
   FROM public.pharmacy_batches WHERE FALSE`);
 await client.query(`CREATE TEMP TABLE purchase_receipt_lines AS
  SELECT shop_id,id,product_id,received_cost_minor,received_base_units
   FROM public.purchase_receipt_lines WHERE FALSE`);
 const uuid=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
 const [shop,product,grn,batch]=[201,202,203,204].map(uuid);
 await client.query(`INSERT INTO pg_temp.purchase_receipt_lines(
  shop_id,id,product_id,received_cost_minor,received_base_units)
  VALUES($1,$2,$3,500,5)`,[shop,grn,product]);
 await client.query(`INSERT INTO pg_temp.pharmacy_batches(
   shop_id,id,product_id,purchase_receipt_line_id,
   saleable_pieces,quarantined_pieces)
   VALUES($1,$2,$3,$4,5,0)`,[shop,batch,product,grn]);
 assertHistoricalGrnCostReady(await historicalGrnCostCounts(client,'pg_temp'));
 const attacks=[
  {sql:'UPDATE pg_temp.pharmacy_batches SET purchase_receipt_line_id=NULL WHERE id=$1',
   args:[batch],code:'activeBatchesWithoutOriginalGrn'},
  {sql:'UPDATE pg_temp.pharmacy_batches SET purchase_receipt_line_id=NULL,saleable_pieces=0 WHERE id=$1',
   args:[batch],code:'inactiveLegacyLotsWithoutOriginalGrn'},
  {sql:'UPDATE pg_temp.purchase_receipt_lines SET received_cost_minor=NULL WHERE id=$1',
   args:[grn],code:'invalidOriginalAcquisitionEvidence'},
  {sql:'UPDATE pg_temp.purchase_receipt_lines SET product_id=$2 WHERE id=$1',
   args:[grn,uuid(205)],code:'invalidOriginalAcquisitionEvidence'},
  {sql:`INSERT INTO pg_temp.pharmacy_batches(
    shop_id,id,product_id,purchase_receipt_line_id,
    saleable_pieces,quarantined_pieces) VALUES($1,$2,$3,$4,1,0)`,
   args:[shop,uuid(206),product,grn],code:'duplicatedOriginalGrnSources'}
 ];
 for(const attack of attacks){
  await client.query('BEGIN');
  try{
   await client.query(attack.sql,attack.args);
   const counts=await historicalGrnCostCounts(client,'pg_temp');
   assert.ok(counts[attack.code]>0,'Missed imported original GRN ambiguity: '+attack.code);
  }finally{
   await client.query('ROLLBACK');
  }
  assertHistoricalGrnCostReady(await historicalGrnCostCounts(client,'pg_temp'));
 }
 return {fixture:'synthetic_original_5_piece_grn_cost_500',
   importedCostAnomaliesDetected:attacks.length,liveTablesWritten:false,
   costReplacedWithWac:false};
}
