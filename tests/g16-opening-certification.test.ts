import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {g16CertifiedOpeningProofTx} from '../src/branch/g16-opening-certification.js';
import type {G16CutoverEvidence} from '../shared/g16-branch-warehouse-contract.js';
import type {G16Tx} from '../src/branch/g16-common.js';

const shop='11111111-1111-4111-8111-111111111111';
const product='22222222-2222-4222-8222-222222222222';
const loc='33333333-3333-4333-8333-333333333333';
const owner='44444444-4444-4444-8444-444444444444';
const witness='55555555-5555-4555-8555-555555555555';
const event='66666666-6666-4666-8666-666666666666';
const invoice='88888888-8888-4888-8888-888888888888';
const reservationRow={invoice_line_id:event,invoice_id:invoice,source_location_id:loc,
  line_location_id:loc,reserved_base:'2',source_reserved:'2',branch_matches:true,
  provenance_digest:createHash('md5').update([shop,invoice,event,loc,'4'].join(':')).digest('hex'),
  reserve_events:'1',reserve_base:'4',reserve_source_valid:true,release_events:'0',
  handed_base:'2',handover_source_valid:true};
const sha=(value:string)=>createHash('sha256').update(value).digest('hex');
const movement={id:event,kind:'INITIAL',delta:'10',before:'0',after:'10'};
const fingerprint=sha(shop+'|'+product+'|'+JSON.stringify([event,'INITIAL','10','0','10'])+'\n');
const evidence:G16CutoverEvidence={
  shopId:shop,writerFenceConfirmed:true,authorityEpoch:1,
  sourceEventWatermark:sha(product+':'+fingerprint),
  physicalCountEvidenceDigest:sha('test'),
  products:[{shopId:shop,productId:product,tracked:true,
    legacyPhysicalBase:10,legacyReservedBase:0,
    locationCounts:[{shopId:shop,locationId:loc,kind:'SALEABLE',
      countedPhysicalBase:10,verified:true}],openReservations:[]}]
};
function fixture(override:{missingWitness?:boolean;revoked?:boolean;wrongLedger?:boolean;
  drift?:boolean;wrongLocation?:boolean;revokedPrimary?:boolean;wrongWitnessCount?:boolean;
  historicalTransfer?:boolean;historicalLocationDrift?:boolean;historicalOrphanEvent?:boolean;
  originalReservation?:Partial<typeof reservationRow>}={}){
  const count={id:'77777777-7777-4777-8777-777777777777',
    shop_id:shop,product_id:product,location_id:loc,
    authority_epoch:'1',counted_base:'10',location_kind:override.wrongLocation?'QUARANTINE':'SALEABLE',
    legacy_physical_base:'10',legacy_reserved_base:override.originalReservation?'2':'0',source_ledger_digest:fingerprint,
    photo_evidence_digest:sha('first independent count photo'),
    primary_actor_user_id:owner,witness_actor_user_id:override.missingWitness?null:witness,
    witness_evidence_digest:override.missingWitness?null:sha('second independent physical witness'),
    witness_counted_base:override.missingWitness?null:override.wrongWitnessCount?'9':'10'};
  const logs:string[]=[];
  const tx={async query(sql:string,params:unknown[]=[]){
    logs.push(sql);
    if(sql.includes('has_column_privilege(current_user,'))return {rows:[{ready:false}],rowCount:1};
    if(sql.includes('AS occupied,'))return {rows:[{occupied:!!override.originalReservation,transfers:!!override.historicalTransfer}],rowCount:1};
    if(sql.includes('FROM branch_transfers WHERE shop_id=$1 ORDER BY')||sql.includes('FROM branch_transfer_lines WHERE shop_id=$1 ORDER BY')||sql.includes('FROM branch_transfer_events WHERE shop_id=$1 ORDER BY')||sql.includes("FROM location_stock_events WHERE shop_id=$1 AND source_kind IN"))return {rows:[],rowCount:0};
    if(sql.includes('FROM location_stock WHERE shop_id=$1 ORDER BY'))return {rows:[{
      product_id:product,location_id:loc,physical_base:override.historicalLocationDrift?'9':'10',reserved_base:'2',revision:'3'}],rowCount:1};
    if(sql.includes('FROM line_location_reservations WHERE shop_id=$1 ORDER BY'))return {rows:[{
      invoice_line_id:event,invoice_id:invoice,product_id:product,source_location_id:loc,reserved_base:'2',
      provenance_digest:reservationRow.provenance_digest}],rowCount:1};
    if(sql.includes('FROM location_stock_events e WHERE e.shop_id=$1 ORDER BY e.id'))return {rows:[
      {product_id:product,location_id:loc,source_kind:'CUTOVER',delta_physical_base:'12',delta_reserved_base:'0',valid:true},
      {product_id:product,location_id:loc,source_kind:'RESERVE',delta_physical_base:'0',delta_reserved_base:'4',valid:!override.historicalOrphanEvent},
      {product_id:product,location_id:loc,source_kind:'HANDOVER',delta_physical_base:'-2',delta_reserved_base:'-2',valid:true}],rowCount:3};
    if(sql.includes('FROM g16_opening_counts c'))return {rows:[count],rowCount:1};
    if(sql.includes('LEFT JOIN line_location_reservations'))return override.originalReservation?
      {rows:[{...reservationRow,...override.originalReservation}],rowCount:1}:{rows:[],rowCount:0};
    if(sql.includes('g16_assert_opening_participant')){
      const participant=params[1];
      if(override.revoked||(override.revokedPrimary&&participant===owner))
        throw Object.assign(new Error('permission denied'),{code:'42501'});
      return {rows:[{g16_assert_opening_participant:true}],rowCount:1};
    }
    if(sql.includes('FROM catalog_products'))return {rows:[
      {stock_on_hand:override.drift?'9':'10',reserved_pieces:override.originalReservation?'2':'0',track_stock:true}],rowCount:1};
    if(sql.includes('FROM stock_movements'))return {rows:[
      override.wrongLedger?{...movement,delta:'9'}:movement],rowCount:1};
    throw Error('Unexpected query '+sql);
  }} as unknown as G16Tx;
  return {tx,logs};
}
test('Opening proof derives original-source watermark and count root from immutable source',async()=>{
  const {tx}=fixture();
  const result=await g16CertifiedOpeningProofTx(tx,shop,1,evidence);
  assert.equal(result.sourceEventWatermark,sha(product+':'+fingerprint));
  assert.equal(result.certifiedLocations,1);
  assert.equal(result.physicalCountEvidenceDigest,
    sha('G16-OPENING-COUNT-v1\n'+JSON.stringify([product,loc,'10',
      sha('first independent count photo'),witness,sha('second independent physical witness')])+'\n'));
});
test('Opening proof rejects owner checkbox without independently witnessed count',async()=>{
  const {tx}=fixture({missingWitness:true});
  await assert.rejects(()=>g16CertifiedOpeningProofTx(tx,shop,1,evidence),
    /G16_OPENING_UNVERIFIED_COUNT/);
});
test('Opening proof rejects a persisted witness with a different count',async()=>{
  const {tx}=fixture({wrongWitnessCount:true});
  await assert.rejects(()=>g16CertifiedOpeningProofTx(tx,shop,1,evidence),
    /G16_OPENING_UNVERIFIED_COUNT/);
});
test('Opening proof rejects stale original catalog quantity',async()=>{
  const {tx}=fixture({drift:true});
  await assert.rejects(()=>g16CertifiedOpeningProofTx(tx,shop,1,evidence),
    /G16_ORIGINAL_LEDGER_GAP/);
});
test('Opening proof rejects manipulated original stock movement',async()=>{
  const {tx}=fixture({wrongLedger:true});
  await assert.rejects(()=>g16CertifiedOpeningProofTx(tx,shop,1,evidence),
    /G16_ORIGINAL_MOVEMENT_CORRUPT/);
});
test('Opening proof rejects revoked witness grant',async()=>{
  const {tx}=fixture({revoked:true});
  await assert.rejects(()=>g16CertifiedOpeningProofTx(tx,shop,1,evidence),
    /G16_WITNESS_PERMISSION_REVOKED/);
});
test('Opening proof rejects revoked primary owner authority',async()=>{
  const {tx}=fixture({revokedPrimary:true});
  await assert.rejects(()=>g16CertifiedOpeningProofTx(tx,shop,1,evidence),
    /G16_WITNESS_PERMISSION_REVOKED/);
});
test('Opening proof rejects changed physical count location classification',async()=>{
  const {tx}=fixture({wrongLocation:true});
  await assert.rejects(()=>g16CertifiedOpeningProofTx(tx,shop,1,evidence),
    /G16_OPENING_UNVERIFIED_COUNT/);
});
test('Opening proof rejects unproven existing reserved invoice source',async()=>{
  const {tx}=fixture();
  const reserved={...evidence,products:[{...evidence.products[0],
    openReservations:[{invoiceLineId:event,locationId:loc,reservedBase:2,originalSourceVerified:true}]}]};
  await assert.rejects(()=>g16CertifiedOpeningProofTx(tx,shop,1,reserved),
    /G16_OPENING_ORIGINAL_RESERVATION_MISSING/);
});
const reservedEvidence={...evidence,products:[{...evidence.products[0],
  legacyReservedBase:2,openReservations:[{invoiceLineId:event,locationId:loc,
    reservedBase:2,originalSourceVerified:true}]}]};
test('Opening proof accepts exact original reservation less original physical handover',async()=>{
  const {tx}=fixture({originalReservation:{}});
  const proof=await g16CertifiedOpeningProofTx(tx,shop,1,reservedEvidence);
  assert.equal(proof.certifiedLocations,1);
  assert.match(proof.historicalDigest!,/^[a-f0-9]{64}$/);
});
test('Opening proof rejects omitted outstanding original lines',async()=>{
  const {tx}=fixture({originalReservation:{}});
  await assert.rejects(()=>g16CertifiedOpeningProofTx(tx,shop,1,evidence),
    /G16_OPENING_ORIGINAL_RESERVATION_MISSING/);
});
for(const [label,patch] of [
  ['arbitrary claim digest',{provenance_digest:'fabricated-digest'}],
  ['wrong original location',{line_location_id:product}],
  ['wrong original branch',{branch_matches:false}],
  ['missing original reserve event',{reserve_events:'0'}],
  ['wrong original reserve location',{reserve_source_valid:false}],
  ['released reservation',{release_events:'1'}],
  ['unlinked original handover',{handover_source_valid:false}],
  ['incorrect handover quantity',{handed_base:'1'}]
] as const){
  test('Opening proof rejects '+label,async()=>{
    const {tx}=fixture({originalReservation:patch});
    await assert.rejects(()=>g16CertifiedOpeningProofTx(tx,shop,1,reservedEvidence),
      /G16_OPENING_ORIGINAL_RESERVATION_MISMATCH/);
  });
}
test('Opening proof rejects a missing location count',async()=>{
  const {tx}=fixture();
  const incomplete={...evidence,products:[{...evidence.products[0],locationCounts:[]}]};
  await assert.rejects(()=>g16CertifiedOpeningProofTx(tx,shop,1,incomplete),
    /G16_INCOMPLETE_OPENING_PROVENANCE/);
});

test('Historical adoption rejects prior transfers without exact source evidence',async()=>{
  const {tx}=fixture({originalReservation:{},historicalTransfer:true});
  await assert.rejects(()=>g16CertifiedOpeningProofTx(tx,shop,1,reservedEvidence),/G16_OPENING_HISTORICAL_TRANSFER_HOLD/);
});
test('Historical adoption rejects local balance drift even with a correct global ledger',async()=>{
  const {tx}=fixture({originalReservation:{},historicalLocationDrift:true});
  await assert.rejects(()=>g16CertifiedOpeningProofTx(tx,shop,1,reservedEvidence),/G16_OPENING_HISTORICAL_BALANCE_MISMATCH/);
});
test('Historical adoption rejects unproven location movement',async()=>{
  const {tx}=fixture({originalReservation:{},historicalOrphanEvent:true});
  await assert.rejects(()=>g16CertifiedOpeningProofTx(tx,shop,1,reservedEvidence),/G16_OPENING_HISTORICAL_EVENT_UNPROVEN/);
});
