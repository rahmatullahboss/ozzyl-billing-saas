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
   -- Original GRN pack factor and unit cost must agree with its source PO,
   -- never current WAC or a subsequently mutated source contract.
   (SELECT count(*)::int FROM ${t('pharmacy_batches')} b
     JOIN ${t('purchase_receipt_lines')} l
       ON l.shop_id=b.shop_id AND l.id=b.purchase_receipt_line_id
     LEFT JOIN ${t('purchase_order_lines')} pol
       ON pol.shop_id=l.shop_id AND pol.id=l.purchase_order_line_id
        AND pol.purchase_order_id=l.order_id
     WHERE b.purchase_receipt_line_id IS NOT NULL AND
       (pol.id IS NULL OR pol.product_id IS DISTINCT FROM l.product_id
        OR l.product_id IS DISTINCT FROM b.product_id
        OR l.received_pack_quantity*pol.base_units_per_pack IS DISTINCT FROM l.received_base_units
        OR l.received_cost_minor IS DISTINCT FROM ROUND(l.received_pack_quantity*pol.unit_cost_minor)))
       AS "invalidOriginalPoLineage",
   (SELECT count(*)::int FROM source_duplicates)
       AS "duplicatedOriginalGrnSources",
   (SELECT count(*)::int FROM ${t('cogs_stock_events')} e
     JOIN ${t('pharmacy_product_controls')} pc
       ON pc.shop_id=e.shop_id AND pc.product_id=e.product_id
     WHERE e.kind IN ('SALE','DAMAGE','SUPPLIER_RETURN')
       AND e.cost_minor IS NULL) AS "unknownPharmacyRecognizedCogs",
   (SELECT count(*)::int FROM ${t('cogs_product_valuations')} v
     JOIN ${t('pharmacy_product_controls')} pc
       ON pc.shop_id=v.shop_id AND pc.product_id=v.product_id
     WHERE v.unknown_base>0) AS "unreconciledPharmacyOpeningBase",
   (SELECT count(*)::int FROM ${t('cogs_stock_events')} e
     JOIN ${t('pharmacy_product_controls')} pc
       ON pc.shop_id=e.shop_id AND pc.product_id=e.product_id
     LEFT JOIN ${t('purchase_receipt_lines')} l
       ON l.shop_id=e.shop_id AND l.id=e.source_purchase_receipt_line_id
     WHERE e.kind='PURCHASE' AND
      (l.id IS NULL OR l.product_id IS DISTINCT FROM e.product_id))
      AS "pharmacyPurchaseCogsWithoutOriginalGrn",
    (SELECT count(*)::int FROM ${t('cogs_stock_events')} e
      JOIN ${t('pharmacy_product_controls')} pc
       ON pc.shop_id=e.shop_id AND pc.product_id=e.product_id
      WHERE e.kind='PURCHASE' AND
       (e.cost_minor IS NOT NULL OR
        e.unknown_reason IS DISTINCT FROM 'NON_SALE_PURCHASE_ASSET'
         OR e.valuation_version<2
         OR NOT EXISTS(SELECT 1 FROM ${t('stock_movements')} m
            WHERE m.shop_id=e.shop_id AND m.id=e.stock_movement_id
              AND m.product_id=e.product_id AND m.kind='PURCHASE'
              AND m.purchase_receipt_line_id=e.source_purchase_receipt_line_id
              AND m.delta_pieces=e.physical_base
              AND m.before_pieces=e.on_hand_before
              AND m.after_pieces=e.on_hand_after)
         OR NOT EXISTS(SELECT 1 FROM ${t('purchase_receipt_lines')} original
           WHERE original.shop_id=e.shop_id
             AND original.id=e.source_purchase_receipt_line_id
             AND original.product_id=e.product_id
             AND e.asset_after-e.asset_before=original.received_cost_minor)))
       AS "pharmacyPurchaseSidecarMalformed"`;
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
  SELECT shop_id,id,order_id,purchase_order_line_id,product_id,received_pack_quantity,
   received_cost_minor,received_base_units
   FROM public.purchase_receipt_lines WHERE FALSE`);
 await client.query(`CREATE TEMP TABLE purchase_order_lines AS
  SELECT shop_id,id,purchase_order_id,product_id,base_units_per_pack,unit_cost_minor
   FROM public.purchase_order_lines WHERE FALSE`);
 await client.query(`CREATE TEMP TABLE pharmacy_product_controls AS
  SELECT shop_id,product_id FROM public.pharmacy_product_controls WHERE FALSE`);
 await client.query(`CREATE TEMP TABLE cogs_stock_events AS
  SELECT shop_id,product_id,kind,cost_minor,unknown_reason,
   source_purchase_receipt_line_id,stock_movement_id,
   physical_base,on_hand_before,on_hand_after,valuation_version,asset_before,asset_after
  FROM public.cogs_stock_events WHERE FALSE`);
 await client.query(`CREATE TEMP TABLE stock_movements AS
  SELECT shop_id,id,product_id,kind,purchase_receipt_line_id,
   delta_pieces,before_pieces,after_pieces
  FROM public.stock_movements WHERE FALSE`);
 await client.query(`CREATE TEMP TABLE cogs_product_valuations AS
  SELECT shop_id,product_id,unknown_base FROM public.cogs_product_valuations WHERE FALSE`);
 const uuid=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
 const [shop,product,grn,batch,order,po,movement]=[201,202,203,204,207,208,209].map(uuid);
 await client.query(`INSERT INTO pg_temp.purchase_order_lines(
  shop_id,id,purchase_order_id,product_id,base_units_per_pack,unit_cost_minor)
  VALUES($1,$2,$3,$4,1,100)`,[shop,po,order,product]);
 await client.query(`INSERT INTO pg_temp.purchase_receipt_lines(
  shop_id,id,order_id,purchase_order_line_id,product_id,received_pack_quantity,
  received_cost_minor,received_base_units)
  VALUES($1,$2,$3,$4,$5,5,500,5)`,[shop,grn,order,po,product]);
 await client.query(`INSERT INTO pg_temp.pharmacy_batches(
   shop_id,id,product_id,purchase_receipt_line_id,
   saleable_pieces,quarantined_pieces)
   VALUES($1,$2,$3,$4,5,0)`,[shop,batch,product,grn]);
  await client.query('INSERT INTO pg_temp.pharmacy_product_controls(shop_id,product_id) VALUES($1,$2)',[shop,product]);
  await client.query('INSERT INTO pg_temp.cogs_product_valuations(shop_id,product_id,unknown_base) VALUES($1,$2,0)',[shop,product]);
  // PURCHASE is an asset entry rather than recognized sale COGS; its exact
  // original receipt provenance must still be verifiable.
  await client.query(`INSERT INTO pg_temp.stock_movements(
   shop_id,id,product_id,kind,purchase_receipt_line_id,delta_pieces,before_pieces,after_pieces)
   VALUES($1,$2,$3,'PURCHASE',$4,5,0,5)`,[shop,movement,product,grn]);
  await client.query(`INSERT INTO pg_temp.cogs_stock_events(
   shop_id,product_id,kind,cost_minor,unknown_reason,source_purchase_receipt_line_id,
   stock_movement_id,physical_base,on_hand_before,on_hand_after,valuation_version,asset_before,asset_after)
   VALUES($1,$2,'PURCHASE',NULL,'NON_SALE_PURCHASE_ASSET',$3,$4,5,0,5,2,0,500)`,
   [shop,product,grn,movement]);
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
  {sql:'UPDATE pg_temp.purchase_order_lines SET base_units_per_pack=2 WHERE id=$1',
   args:[po],code:'invalidOriginalPoLineage'},
  {sql:'UPDATE pg_temp.purchase_order_lines SET unit_cost_minor=101 WHERE id=$1',
   args:[po],code:'invalidOriginalPoLineage'},
  {sql:`INSERT INTO pg_temp.pharmacy_batches(
    shop_id,id,product_id,purchase_receipt_line_id,
    saleable_pieces,quarantined_pieces) VALUES($1,$2,$3,$4,1,0)`,
   args:[shop,uuid(206),product,grn],code:'duplicatedOriginalGrnSources'},
  {sql:`INSERT INTO pg_temp.cogs_stock_events(
    shop_id,product_id,kind,cost_minor,unknown_reason,source_purchase_receipt_line_id)
    VALUES($1,$2,'SALE',NULL,'MISSING_COST_EVIDENCE',NULL)`,
   args:[shop,product],code:'unknownPharmacyRecognizedCogs'},
  {sql:'UPDATE pg_temp.cogs_product_valuations SET unknown_base=1 WHERE shop_id=$1 AND product_id=$2',
   args:[shop,product],code:'unreconciledPharmacyOpeningBase'},
  {sql:"UPDATE pg_temp.cogs_stock_events SET source_purchase_receipt_line_id=NULL WHERE shop_id=$1 AND kind='PURCHASE'",
   args:[shop],code:'pharmacyPurchaseCogsWithoutOriginalGrn'}
 ];
 attacks.push(
   {
    // An original purchase increases inventory asset; it must not post a
    // recognized COGS amount alongside the genuine original GRN.
    sql:"UPDATE pg_temp.cogs_stock_events SET cost_minor=500 WHERE shop_id=$1 AND kind='PURCHASE'",
    args:[shop],code:'pharmacyPurchaseSidecarMalformed'
   },
   {
    // A present receipt ID does not justify claiming verified acquisition
    // when the original PURCHASE sidecar explicitly admits unknown evidence.
    sql:"UPDATE pg_temp.cogs_stock_events SET unknown_reason='MISSING_RECEIPT_PROVENANCE' WHERE shop_id=$1 AND kind='PURCHASE'",
    args:[shop],code:'pharmacyPurchaseSidecarMalformed'
   },
   // Original imported PURCHASE sidecar must agree with the immutable
   // physical movement, not merely carry a plausible GRN identifier.
   {sql:"UPDATE pg_temp.cogs_stock_events SET physical_base=6 WHERE shop_id=$1 AND kind='PURCHASE'",
    args:[shop],code:'pharmacyPurchaseSidecarMalformed'},
   {sql:"UPDATE pg_temp.cogs_stock_events SET on_hand_before=1 WHERE shop_id=$1 AND kind='PURCHASE'",
    args:[shop],code:'pharmacyPurchaseSidecarMalformed'},
   {sql:"UPDATE pg_temp.cogs_stock_events SET on_hand_after=6 WHERE shop_id=$1 AND kind='PURCHASE'",
    args:[shop],code:'pharmacyPurchaseSidecarMalformed'},
   {sql:"UPDATE pg_temp.cogs_stock_events SET valuation_version=1 WHERE shop_id=$1 AND kind='PURCHASE'",
    args:[shop],code:'pharmacyPurchaseSidecarMalformed'},
   {sql:"UPDATE pg_temp.stock_movements SET purchase_receipt_line_id=NULL WHERE shop_id=$1 AND kind='PURCHASE'",
    args:[shop],code:'pharmacyPurchaseSidecarMalformed'},
    {sql:"UPDATE pg_temp.cogs_stock_events SET asset_after=501 WHERE shop_id=$1 AND kind='PURCHASE'",
     args:[shop],code:'pharmacyPurchaseSidecarMalformed'}
  );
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
