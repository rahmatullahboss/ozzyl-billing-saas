/**
 * STOCK-01: two-person, append-only G16 opening evidence. This prepares a
 * SHADOW cutover only. It never writes catalog stock, location_stock or a
 * second ledger. The original stock_movements history is the source fence.
 */
import {createHash} from 'node:crypto';
import {g16HistoricalOpeningProofTx} from './g16-historical-opening.js';
import {g16AssertCutoverEvidence,type G16CutoverEvidence} from '../../shared/g16-branch-warehouse-contract.js';
import {g16Audit,g16Fail,g16LocationTx,g16Once,g16PrincipalTx,
  type G16Principal,type G16Tx} from './g16-common.js';

type Count={id:string;shop_id:string;product_id:string;location_id:string;
  authority_epoch:string;counted_base:string;location_kind:string;
  legacy_physical_base:string;legacy_reserved_base:string;
  source_ledger_digest:string;photo_evidence_digest:string;
  primary_actor_user_id:string;witness_actor_user_id:string|null;
  witness_evidence_digest:string|null;witness_counted_base:string|null;};
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const hex=(s:string)=>/^[a-f0-9]{64}$/.test(s);
function qty(n:number){if(!Number.isSafeInteger(n)||n<0||n>1000000000)g16Fail('G16_COUNT_INVALID',422);return n;}
const canonical=(s:string)=>{if(!/^(0|[1-9][0-9]*)$/.test(s))g16Fail('G16_STOCK_INVALID');return BigInt(s);};

// Serialize even the first opening epoch (when no authority row exists).
// The actor check already holds a shared shop lock; upgrading it requires
// shop UPDATE privilege and deadlocks competing authenticated operators.
export async function g16OpeningEpochLockTx(tx:G16Tx,shop:string):Promise<void>{
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('g16-opening:'||$1::uuid::text,0))",[shop]);
}
async function nextEpoch(tx:G16Tx,shop:string):Promise<number>{
  await g16OpeningEpochLockTx(tx,shop);
  const a=await tx.query<{mode:string;epoch:string}>(`SELECT mode,epoch::text FROM g16_shop_authority
    WHERE shop_id=$1 FOR UPDATE`,[shop]);
  if(a.rows[0]?.mode==='ACTIVE')g16Fail('G16_OPENING_ACTIVE_FORBIDDEN');
  return Number(a.rows[0]?.epoch??'0')+1;
}
/** Hash ALL original stock movements, not a user-supplied watermark. A gap
 * between ledger deltas and current canonical stock must fail closed. */
async function ledgerFingerprint(tx:G16Tx,shop:string,product:string,physical:string){
  const events=await tx.query<{id:string;kind:string;delta:string;before:string;after:string}>(`
    SELECT id::text,kind,delta_pieces::text AS delta,
      before_pieces::text AS before,after_pieces::text AS after
    FROM stock_movements WHERE shop_id=$1 AND product_id=$2
    ORDER BY id LIMIT 25001`,[shop,product]);
  if(events.rows.length>25000)g16Fail('G16_OPENING_LEDGER_REVIEW_REQUIRED');
  let delta=0n;
  const digest=createHash('sha256').update(shop+'|'+product+'|');
  for(const ev of events.rows){
    const d=canonical(ev.delta.startsWith('-')?ev.delta.slice(1):ev.delta)*
      (ev.delta.startsWith('-')?-1n:1n);
    if(canonical(ev.before)+d!==canonical(ev.after))
      g16Fail('G16_ORIGINAL_MOVEMENT_CORRUPT');
    delta+=d;
    digest.update(JSON.stringify([ev.id,ev.kind,ev.delta,ev.before,ev.after])+'\n');
  }
  if(delta!==canonical(physical))g16Fail('G16_ORIGINAL_LEDGER_GAP');
  return digest.digest('hex');
}
async function productSnapshot(tx:G16Tx,shop:string,productId:string){
  const r=await tx.query<{stock_on_hand:string;reserved_pieces:string;track_stock:boolean}>(`
    SELECT stock_on_hand::text,reserved_pieces::text,track_stock
    FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[shop,productId]);
  const p=r.rows[0];
  if(!p?.track_stock)g16Fail('G16_OPENING_TRACKED_PRODUCT_REQUIRED');
  if(canonical(p.reserved_pieces)>canonical(p.stock_on_hand))
    g16Fail('G16_ORIGINAL_RESERVED_MISMATCH');
  return {...p,digest:await ledgerFingerprint(tx,shop,productId,p.stock_on_hand)};
}
async function authorizableCount(tx:G16Tx,p:G16Principal,locId:string,productId:string){
  await g16PrincipalTx(tx,p);
  const location=await g16LocationTx(tx,p,locId,'VIEW');
  const product=await productSnapshot(tx,p.actor.shopId,productId);
  return {location,product};
}
/** Primary physical counter is OWNER; a distinct current member must witness
 * an independently provided count and separate evidence digest. */
export async function g16RecordOpeningCountTx(tx:G16Tx,p:G16Principal,key:string,
  body:{productId:string;locationId:string;countedBase:number;photoEvidenceDigest:string}){
  if(p.actor.role!=='OWNER')g16Fail('G16_OPENING_OWNER_REQUIRED',403);
  qty(body.countedBase);
  if(!hex(body.photoEvidenceDigest))g16Fail('G16_PHYSICAL_EVIDENCE_DIGEST_REQUIRED',422);
  await g16PrincipalTx(tx,p,true);
  return g16Once(tx,p,'G16_OPENING_COUNT',key,body,async()=>{
    // nextEpoch serializes all count, witness, preview and SHADOW operations.
    const epoch=await nextEpoch(tx,p.actor.shopId);
    const {location,product}=await authorizableCount(tx,p,body.locationId,body.productId);
    const saved=await tx.query<{id:string}>(`INSERT INTO g16_opening_counts(
      shop_id,authority_epoch,product_id,location_id,location_kind,counted_base,
      legacy_physical_base,legacy_reserved_base,source_ledger_digest,
      photo_evidence_digest,primary_actor_user_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [p.actor.shopId,epoch,body.productId,body.locationId,location.kind,
       body.countedBase,product.stock_on_hand,product.reserved_pieces,
       product.digest,body.photoEvidenceDigest,p.actor.id]);
    await g16Audit(tx,p,'G16_OPENING_COUNT_RECORDED',saved.rows[0].id,
      {productId:body.productId,locationId:body.locationId,epoch});
    return {countId:saved.rows[0].id,authorityEpoch:epoch,witnessRequired:true};
  });
}
export async function g16WitnessOpeningCountTx(tx:G16Tx,p:G16Principal,key:string,
  countId:string,body:{countedBase:number;evidenceDigest:string}){
  qty(body.countedBase);
  if(!hex(body.evidenceDigest))g16Fail('G16_WITNESS_EVIDENCE_DIGEST_REQUIRED',422);
  await g16PrincipalTx(tx,p);
  return g16Once(tx,p,'G16_OPENING_WITNESS',key,{countId,...body},async()=>{
    // Immutable append-only count: no row-lock UPDATE privilege is granted.
    const r=await tx.query<Count>(`SELECT c.* FROM g16_opening_counts c
      WHERE c.shop_id=$1 AND c.id=$2`,[p.actor.shopId,countId]);
    const c=r.rows[0];
    if(!c)g16Fail('G16_OPENING_COUNT_NOT_FOUND',404);
    if(c.primary_actor_user_id===p.actor.id)g16Fail('G16_SELF_VERIFICATION_DENIED',403);
    const epoch=await nextEpoch(tx,p.actor.shopId);
    if(epoch!==Number(c.authority_epoch))g16Fail('G16_OPENING_EPOCH_STALE');
    const {location,product}=await authorizableCount(tx,p,c.location_id,c.product_id);
    if(location.kind!==c.location_kind||Number(c.counted_base)!==body.countedBase||
       product.stock_on_hand!==c.legacy_physical_base||
       product.reserved_pieces!==c.legacy_reserved_base||
       product.digest!==c.source_ledger_digest)
      g16Fail('G16_OPENING_WITNESS_MISMATCH');
    await tx.query(`INSERT INTO g16_opening_witnesses(
      shop_id,count_id,primary_actor_user_id,witness_actor_user_id,
      counted_base,evidence_digest)
      VALUES($1,$2,$3,$4,$5,$6)`,
      [p.actor.shopId,countId,c.primary_actor_user_id,p.actor.id,
       body.countedBase,body.evidenceDigest]);
    await g16Audit(tx,p,'G16_OPENING_INDEPENDENTLY_WITNESSED',countId,
      {productId:c.product_id,locationId:c.location_id,epoch});
    return {countId,authorityEpoch:epoch,verified:true};
  });
}
async function currentWitness(tx:G16Tx,shop:string,witness:string,locationId:string,ownerOnly=false){
  // Original membership/grant rows must be locked through a narrow dedicated
  // SECURITY DEFINER: granting UPDATE to an append-only evidence reader is unsafe.
  try{
    await tx.query('SELECT public.g16_assert_opening_participant($1,$2,$3,$4)',
      [shop,witness,locationId,ownerOnly]);
  }catch(error){
    if((error as {code?:string}).code==='42501')g16Fail('G16_WITNESS_PERMISSION_REVOKED',403);
    throw error;
  }
}
export async function g16OpeningPreviewTx(tx:G16Tx,p:G16Principal,evidence:G16CutoverEvidence){
  await g16PrincipalTx(tx,p,true);
  if(evidence.shopId!==p.actor.shopId)g16Fail('G16_CROSS_SHOP_CUTOVER',403);
  g16AssertCutoverEvidence(evidence);
  const epoch=await nextEpoch(tx,p.actor.shopId);
  if(epoch!==evidence.authorityEpoch)g16Fail('G16_OPENING_EPOCH_STALE');
  const proof=await g16CertifiedOpeningProofTx(tx,p.actor.shopId,epoch,evidence);
  return {...proof,authorityEpoch:epoch,mode:'SHADOW_ONLY' as const,activationBlocked:true};
}
export async function g16CertifiedOpeningProofTx(tx:G16Tx,shop:string,epoch:number,
  evidence:G16CutoverEvidence){
  const r=await tx.query<Count>(`SELECT c.*,w.witness_actor_user_id,w.evidence_digest AS witness_evidence_digest,
       w.counted_base::text AS witness_counted_base
    FROM g16_opening_counts c
    LEFT JOIN g16_opening_witnesses w ON w.shop_id=c.shop_id AND w.count_id=c.id
    WHERE c.shop_id=$1 AND c.authority_epoch=$2 ORDER BY c.product_id,c.location_id`,
    [shop,epoch]);
  const wanted=new Map<string,{base:number;kind:string}>();
  for(const sku of evidence.products)for(const loc of sku.locationCounts)
    wanted.set(sku.productId+'|'+loc.locationId,{base:loc.countedPhysicalBase,kind:loc.kind});
  if(r.rows.length!==wanted.size)g16Fail('G16_INCOMPLETE_OPENING_PROVENANCE');
  // Historical outstanding reservations require durable ORIGINAL invoice-line
  // linkage. A browser-supplied originalSourceVerified=true is never proof.
  for(const sku of evidence.products){
    if(!sku.tracked)continue;
    // Start from ORIGINAL outstanding invoice lines, not the optional claim
    // cache: a missing historical claim must be visible even in preview.
    // Reconstruct the original reservation from the immutable RESERVE event
    // and original SALE/HANDOVER pairs; a string digest alone is not custody.
    const originals=await tx.query<{
      invoice_line_id:string;invoice_id:string;source_location_id:string|null;
      line_location_id:string|null;reserved_base:string|null;source_reserved:string;
      provenance_digest:string|null;branch_matches:boolean;remote_source:boolean;
      reserve_events:string;reserve_base:string;reserve_source_valid:boolean;
      release_events:string;handed_base:string;handover_source_valid:boolean;
    }>(`SELECT l.id AS invoice_line_id,l.invoice_id,r.source_location_id,
        l.source_location_id AS line_location_id,r.reserved_base::text,
        l.reserved_pieces::text AS source_reserved,r.provenance_digest,
        COALESCE(loc.active AND loc.kind='SALEABLE' AND loc.branch_id IS NOT NULL AND i.issue_branch_id IS NOT NULL
       AND (loc.branch_id=i.issue_branch_id OR (
         to_regprocedure('public.g16_cross_branch_order_admitted()') IS NOT NULL
         AND i.handover_method IN('PICKUP_LATER','SHIP_LATER')
         AND (to_regprocedure('public.g16_all_remote_issue_ready()') IS NOT NULL
           OR EXISTS(SELECT 1 FROM invoice_lines origin_line
              JOIN inventory_locations origin_loc ON origin_loc.shop_id=origin_line.shop_id AND origin_loc.id=origin_line.source_location_id
              WHERE origin_line.shop_id=i.shop_id AND origin_line.invoice_id=i.id
                AND origin_loc.branch_id=i.issue_branch_id AND origin_loc.active AND origin_loc.kind='SALEABLE')))),false) AS branch_matches,
        COALESCE(loc.branch_id<>i.issue_branch_id,false) AS remote_source,
        re.events::text AS reserve_events,re.base::text AS reserve_base,
        re.valid AS reserve_source_valid,
        (SELECT count(*) FROM location_stock_events e
          WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id
            AND e.source_kind='RELEASE' AND e.source_id=l.id)::text AS release_events,
        ho.base::text AS handed_base,ho.valid AS handover_source_valid
      FROM invoice_lines l
      JOIN invoices i ON i.shop_id=l.shop_id AND i.id=l.invoice_id
      LEFT JOIN line_location_reservations r ON r.shop_id=l.shop_id
        AND r.invoice_line_id=l.id AND r.invoice_id=l.invoice_id AND r.product_id=l.product_id
      LEFT JOIN inventory_locations loc ON loc.shop_id=r.shop_id AND loc.id=r.source_location_id
      CROSS JOIN LATERAL (
        SELECT count(*) AS events,COALESCE(sum(e.delta_reserved_base),0) AS base,
          COALESCE(bool_and(e.location_id IS NOT DISTINCT FROM r.source_location_id
            AND e.delta_reserved_base>0 AND e.delta_physical_base=0),false) AS valid
        FROM location_stock_events e
        WHERE e.shop_id=l.shop_id AND e.product_id=l.product_id
          AND e.source_kind='RESERVE' AND e.source_id=l.id
      ) re
      CROSS JOIN LATERAL (
        SELECT COALESCE(sum(-m.delta_pieces),0) AS base,
          COALESCE(bool_and(m.delta_pieces<0 AND m.handover_line_id IS NOT NULL
            AND m.location_id IS NOT DISTINCT FROM r.source_location_id
            AND EXISTS(SELECT 1 FROM location_stock_events e
              WHERE e.shop_id=m.shop_id AND e.product_id=m.product_id
                AND e.source_kind='HANDOVER' AND e.source_id=m.handover_line_id
                AND e.location_id=m.location_id AND e.delta_physical_base=m.delta_pieces
                AND e.delta_reserved_base=m.delta_pieces)),true) AS valid
        FROM stock_movements m
        WHERE m.shop_id=l.shop_id AND m.product_id=l.product_id
          AND m.invoice_line_id=l.id AND m.kind='SALE'
      ) ho
      WHERE l.shop_id=$1 AND l.product_id=$2 AND i.status='POSTED'
        AND l.reserved_pieces>0 ORDER BY l.id`,
      [shop,sku.productId]);
    if(originals.rows.length!==sku.openReservations.length)
      g16Fail('G16_OPENING_ORIGINAL_RESERVATION_MISSING');
    // Old same-branch proof grants stay sufficient. Remote handover evidence
    // requires the original restricted receipt reader, never a guess from issue branch.
    const remoteIds=originals.rows.filter(row=>row.remote_source).map(row=>row.invoice_line_id);
    if(remoteIds.length){
      const ready=(await tx.query<{ready:boolean}>(`SELECT
        has_column_privilege(current_user,'public.invoice_handovers','handover_branch_id','SELECT')
        AND has_column_privilege(current_user,'public.invoice_handover_lines','invoice_line_id','SELECT') AS ready`)).rows[0]?.ready;
      if(!ready)g16Fail('G16_OPENING_ORIGINAL_RESERVATION_MISMATCH');
      const invalid=(await tx.query<{bad:boolean}>(`SELECT EXISTS(
        SELECT 1 FROM invoice_lines l
        JOIN inventory_locations loc ON loc.shop_id=l.shop_id AND loc.id=l.source_location_id
        JOIN stock_movements m ON m.shop_id=l.shop_id AND m.invoice_line_id=l.id AND m.kind='SALE'
        LEFT JOIN invoice_handover_lines h ON h.shop_id=m.shop_id AND h.id=m.handover_line_id AND h.invoice_id=l.invoice_id AND h.invoice_line_id=l.id
        LEFT JOIN invoice_handovers v ON v.shop_id=h.shop_id AND v.id=h.handover_id AND v.invoice_id=l.invoice_id
        WHERE l.shop_id=$1 AND l.id=ANY($2::uuid[])
          AND (h.id IS NULL OR v.id IS NULL OR v.handover_branch_id IS DISTINCT FROM loc.branch_id
            OR v.actor_user_id IS DISTINCT FROM m.actor_user_id OR h.quantity IS DISTINCT FROM -m.delta_pieces)) AS bad`,[shop,remoteIds])).rows[0]?.bad;
      if(invalid!==false)g16Fail('G16_OPENING_ORIGINAL_RESERVATION_MISMATCH');
    }
    const expected=new Map(sku.openReservations.map(x=>[x.invoiceLineId,x]));
    for(const row of originals.rows){
      const want=expected.get(row.invoice_line_id);
      if(!want||want.locationId!==row.source_location_id||
         row.line_location_id!==row.source_location_id||!row.branch_matches||
         row.reserved_base===null||
         BigInt(row.reserved_base)!==BigInt(want.reservedBase)||
         BigInt(row.source_reserved)!==BigInt(want.reservedBase)||
         row.reserve_events!=='1'||!row.reserve_source_valid||
         row.release_events!=='0'||!row.handover_source_valid||
         BigInt(row.reserve_base)-BigInt(row.handed_base)!==BigInt(want.reservedBase))
        g16Fail('G16_OPENING_ORIGINAL_RESERVATION_MISMATCH');
      const originalDigest=createHash('md5').update(
        [shop,row.invoice_id,row.invoice_line_id,row.source_location_id,row.reserve_base].join(':')).digest('hex');
      if(row.provenance_digest!==originalDigest)
        g16Fail('G16_OPENING_ORIGINAL_RESERVATION_MISMATCH');
    }
  }
  const countRoot=createHash('sha256').update('G16-OPENING-COUNT-v1\n');
  const source=new Map<string,string>();
  for(const c of r.rows){
    const expected=wanted.get(c.product_id+'|'+c.location_id);
    if(!expected||Number(c.counted_base)!==expected.base||
      c.location_kind!==expected.kind||
      !c.witness_actor_user_id||!c.witness_evidence_digest||
      c.witness_counted_base!==c.counted_base||
      c.primary_actor_user_id===c.witness_actor_user_id)
      g16Fail('G16_OPENING_UNVERIFIED_COUNT');
    await currentWitness(tx,shop,c.primary_actor_user_id,c.location_id,true);
    await currentWitness(tx,shop,c.witness_actor_user_id!,c.location_id);
    const p=await productSnapshot(tx,shop,c.product_id);
    if(p.stock_on_hand!==c.legacy_physical_base||
       p.reserved_pieces!==c.legacy_reserved_base||p.digest!==c.source_ledger_digest)
      g16Fail('G16_OPENING_ORIGINAL_SOURCE_CHANGED');
    if(source.has(c.product_id)&&source.get(c.product_id)!==p.digest)
      g16Fail('G16_OPENING_SKU_SOURCE_DRIFT');
    source.set(c.product_id,p.digest);
    countRoot.update(JSON.stringify([c.product_id,c.location_id,c.counted_base,
      c.photo_evidence_digest,c.witness_actor_user_id,c.witness_evidence_digest])+'\n');
  }
  const historicalDigest=await g16HistoricalOpeningProofTx(tx,shop,epoch,evidence);
  if(historicalDigest)countRoot.update('historical:'+historicalDigest+'\n');
  const watermark=hash([...source].sort(([a],[b])=>a.localeCompare(b))
    .map(([id,d])=>id+':'+d).join('\n'));
  return {physicalCountEvidenceDigest:countRoot.digest('hex'),
    sourceEventWatermark:watermark,certifiedLocations:r.rows.length,historicalDigest};
}
