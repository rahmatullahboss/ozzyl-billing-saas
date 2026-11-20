/** Gated clean-opening activation candidate; A00 owns admission. */
import {g16AssertCutoverEvidence,type G16CutoverEvidence} from '../../shared/g16-branch-warehouse-contract.js';
import {postG16LocationMovementTx} from '../stock-repository.js';
import {g16Audit,g16Fail,g16Once,g16PrincipalTx,type G16Principal,type G16Tx} from './g16-common.js';
import {g16VerifyCanonicalCutoverTx} from './g16-authority.js';
import {g16CertifiedOpeningProofTx,g16OpeningEpochLockTx} from './g16-opening-certification.js';

const fencedTables=['catalog_products','stock_movements','invoice_lines','invoices',
  'location_stock','location_stock_events','line_location_reservations','branch_transfers',
  'branch_transfer_lines','electronics_product_profiles','catalog_product_variants',
  'pharmacy_product_controls','product_pack_allocations','product_selling_units','product_bundle_components'];
export async function g16ActivateCertifiedOpeningTx(tx:G16Tx,p:G16Principal,key:string,evidence:G16CutoverEvidence){
  // Never enable this operator path before A00 independently admits the
  // candidate schema and stock/Finance/serial integration; default is OFF.
  if(process.env.OZZYL_G16_OPENING_ACTIVATION_ENABLED!=='true')
    g16Fail('G16_OPENING_ACTIVATION_DISABLED',403);
  await g16PrincipalTx(tx,p,true);
  const shop=p.actor.shopId;
  return g16Once(tx,p,'G16_ACTIVATE_OPENING',key,evidence,async()=>{
    if(evidence.shopId!==shop)g16Fail('G16_CROSS_SHOP_CUTOVER',403);
    const plan=g16AssertCutoverEvidence(evidence);
    await g16OpeningEpochLockTx(tx,shop);
    const fence=await tx.query<{name:string}>(`SELECT c.relname AS name FROM pg_catalog.pg_trigger t
      JOIN pg_catalog.pg_class c ON c.oid=t.tgrelid
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_catalog.pg_proc f ON f.oid=t.tgfoid
      JOIN pg_catalog.pg_namespace fn ON fn.oid=f.pronamespace
      WHERE n.nspname='public' AND fn.nspname='public' AND c.relname=ANY($1::text[])
        AND f.proname='g16_lock_original_stock_mutation'
        AND t.tgname='g16_certified_opening_fence' AND t.tgenabled IN('O','A')
        AND t.tgtype=31 AND NOT t.tgisinternal`,[fencedTables]);
    // BEFORE, ROW, INSERT, DELETE, UPDATE => tgtype 31.
    if(new Set(fence.rows.map(x=>x.name)).size!==fencedTables.length)
      g16Fail('G16_ORIGINAL_WRITER_FENCE_NOT_INSTALLED');
    const a=await tx.query<{mode:string;epoch:string;source_watermark:string;count_digest:string}>(`
      SELECT mode,epoch::text,source_watermark,count_digest FROM g16_shop_authority
      WHERE shop_id=$1 FOR UPDATE`,[shop]);
    const authority=a.rows[0];
    if(!authority||authority.mode!=='SHADOW'||authority.epoch!==String(evidence.authorityEpoch)||
       authority.source_watermark!==evidence.sourceEventWatermark||
       authority.count_digest!==evidence.physicalCountEvidenceDigest)
      g16Fail('G16_OPENING_STAGED_PROOF_REQUIRED');
    await g16VerifyCanonicalCutoverTx(tx,shop,evidence);
    const certified=await g16CertifiedOpeningProofTx(tx,shop,evidence.authorityEpoch,evidence);
    if(certified.physicalCountEvidenceDigest!==authority.count_digest||
       certified.sourceEventWatermark!==authority.source_watermark)
      g16Fail('G16_OPENING_SOURCE_ATTESTATION_MISMATCH');
    // Existing imported/legacy reservations or location history are never
    // automatically reconstructed. A00 must admit their exact lineage.
    if(evidence.products.some(x=>x.legacyReservedBase!==0||
      (!x.tracked&&x.legacyPhysicalBase!==0)))g16Fail('G16_OPENING_HISTORICAL_CUSTODY_HOLD');
    const prior=await tx.query<{occupied:boolean}>(`SELECT
      EXISTS(SELECT 1 FROM location_stock WHERE shop_id=$1)
      OR EXISTS(SELECT 1 FROM line_location_reservations WHERE shop_id=$1)
      OR EXISTS(SELECT 1 FROM branch_transfers WHERE shop_id=$1) AS occupied`,[shop]);
    if(prior.rows[0]?.occupied!==false)g16Fail('G16_OPENING_HISTORICAL_CUSTODY_HOLD');
    // Clean PCS only. The other agents own exact delegated custody;
    // counted cartons/IMEIs/batches alone cannot authorize a location write.
    const delegated=await tx.query<{blocked:boolean}>(`SELECT
      EXISTS(SELECT 1 FROM catalog_products WHERE shop_id=$1 AND track_stock AND unit_code<>'PCS')
      OR EXISTS(SELECT 1 FROM electronics_product_profiles WHERE shop_id=$1 AND serial_tracking_enabled)
      OR EXISTS(SELECT 1 FROM catalog_product_variants WHERE shop_id=$1)
      OR EXISTS(SELECT 1 FROM pharmacy_product_controls WHERE shop_id=$1)
      OR EXISTS(SELECT 1 FROM product_pack_allocations WHERE shop_id=$1 AND enabled)
      OR EXISTS(SELECT 1 FROM product_selling_units WHERE shop_id=$1 AND base_units_per_unit<>1)
      OR EXISTS(SELECT 1 FROM product_bundle_components WHERE shop_id=$1) AS blocked`,[shop]);
    if(delegated.rows[0]?.blocked!==false)g16Fail('G16_OPENING_DELEGATED_CUSTODY_HOLD');
    const counts=await tx.query<{id:string;product_id:string;location_id:string;counted_base:string}>(`
      SELECT id,product_id,location_id,counted_base::text FROM g16_opening_counts
      WHERE shop_id=$1 AND authority_epoch=$2 ORDER BY product_id,location_id`,[shop,authority.epoch]);
    if(counts.rowCount!==certified.certifiedLocations)g16Fail('G16_OPENING_COUNT_SET_CHANGED');
    for(const count of counts.rows){
      await tx.query('INSERT INTO location_stock(shop_id,location_id,product_id) VALUES($1,$2,$3)',
        [shop,count.location_id,count.product_id]);
      const amount=BigInt(count.counted_base);
      if(amount>0n)await postG16LocationMovementTx(tx,{
        shopId:shop,locationId:count.location_id,productId:count.product_id,actorId:p.actor.id,
        sourceKind:'CUTOVER',sourceId:count.id,physicalDelta:amount,reservedDelta:0n
      });
    }
    const reconciled=await tx.query<{product_id:string;physical:string;reserved:string}>(`
      SELECT p.id AS product_id,COALESCE(SUM(s.physical_base),0)::text AS physical,
        COALESCE(SUM(s.reserved_base),0)::text AS reserved FROM catalog_products p
      LEFT JOIN location_stock s ON s.shop_id=p.shop_id AND s.product_id=p.id
      WHERE p.shop_id=$1 AND p.track_stock GROUP BY p.id ORDER BY p.id`,[shop]);
    const expected=new Map(evidence.products.filter(x=>x.tracked).map(x=>[x.productId,x]));
    if(reconciled.rows.length!==expected.size||reconciled.rows.some(x=>
      x.physical!==String(expected.get(x.product_id)?.legacyPhysicalBase)||
      x.reserved!=='0'))g16Fail('G16_OPENING_POSTING_CONSERVATION_FAILURE');
    const saved=await tx.query(`UPDATE g16_shop_authority SET mode='ACTIVE',approved_by=$3,
      approved_at=now(),updated_at=now() WHERE shop_id=$1 AND epoch=$2 AND mode='SHADOW'
      RETURNING epoch`,[shop,authority.epoch,p.actor.id]);
    if(saved.rowCount!==1)g16Fail('G16_OPENING_AUTHORITY_RACE');
    await g16Audit(tx,p,'G16_CERTIFIED_OPENING_ACTIVATED',shop,{
      epoch:evidence.authorityEpoch,countDigest:authority.count_digest,
      sourceWatermark:authority.source_watermark,productCount:plan.productCount,
      certifiedLocations:counts.rowCount
    });
    return {mode:'ACTIVE' as const,epoch:evidence.authorityEpoch,
      productCount:plan.productCount,certifiedLocations:counts.rowCount};
  });
}
