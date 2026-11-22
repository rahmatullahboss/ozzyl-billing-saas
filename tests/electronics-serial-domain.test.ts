import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeSerialNumber,verifySerialBatch,captureSerialsInReceipt,allocateSaleSerials,
  handoverAllocatedSerials,releaseAllocatedSerials,quarantineReturnedSerials,
  releaseInspectedReturnSerial,bindExchangeSerialUnits,SerialIntegrityError,
  serialPhysicalPieceCount,requireNoTrackedProductsWhenSerialOff
} from '../src/electronics-serial-domain.js';

const SHOP='11111111-1111-4111-8111-111111111111';
const PRODUCT='22222222-2222-4222-8222-222222222222';
const LINE='33333333-3333-4333-8333-333333333333';
const RECEIPT='44444444-4444-4444-8444-444444444444';
const ACTOR='55555555-5555-4555-8555-555555555555';
const HANDOVER='66666666-6666-4666-8666-666666666666';
const UNIT='77777777-7777-4777-8777-777777777777';

test('serial case normalization, exact unit count, duplicate and invalid serials',()=>{
 assert.equal(normalizeSerialNumber(' ab-123 '),'AB-123');
 assert.deepEqual(verifySerialBatch(['a-1234','b-1234'],2),['A-1234','B-1234']);
 assert.throws(()=>verifySerialBatch(['a-1234',' A-1234 '],2),e=>e instanceof SerialIntegrityError&&e.code==='SERIAL_DUPLICATE_IN_REQUEST');
 assert.throws(()=>verifySerialBatch(['a-1234'],2),e=>e instanceof SerialIntegrityError&&e.code==='SERIAL_COUNT_MISMATCH');
 assert.throws(()=>verifySerialBatch([],501),e=>e instanceof SerialIntegrityError&&e.code==='SERIAL_BATCH_SIZE_INVALID');
 assert.throws(()=>normalizeSerialNumber('abc\n0001'),/Invalid serial/);
 assert.throws(()=>normalizeSerialNumber('x'),/Too small/);
});
type Response={rows:unknown[];rowCount:number};
function queryMock(run:(sql:string,values:unknown[])=>Response|Promise<Response>){
 const calls:Array<{sql:string;values:unknown[]}>=[];
 return {
  calls,
  tx:{
   query:async<T=unknown>(sql:string,values:unknown[]=[]):Promise<{rows:T[];rowCount:number}>=>{
    calls.push({sql,values});
    const r=await run(sql,values);
    return {rows:r.rows as T[],rowCount:r.rowCount};
   }
  }
 };
}
const row=(...rows:unknown[]):Response=>({rows,rowCount:rows.length});
const legacySnapshot={quantity:'1',unit_code:'PCS',selling_unit_id:null,
  selling_factor:null,base_stock_units:null,bundle_base_factor:null,
  scale_base_units:null};
const policy={
 serial_tracking_enabled:true,brand:'ACME',model:'Model X',
 brand_warranty_months:24,shop_warranty_months:12,
 brand_terms:'Brand covers manufacturing',shop_terms:'Showroom service terms'
};
test('disabled runtime preserves ordinary products and requires exact tracked custody',async()=>{
  const absent=queryMock(()=>row({ready:false}));
  await requireNoTrackedProductsWhenSerialOff(absent.tx as never,SHOP,[PRODUCT]);
  assert.equal(absent.calls.length,1);
  const ordinary=queryMock(sql=>sql.includes('to_regclass')?row({ready:true}):row());
  await requireNoTrackedProductsWhenSerialOff(ordinary.tx as never,SHOP,[PRODUCT,PRODUCT]);
  assert.deepEqual(ordinary.calls[1].values,[SHOP,[PRODUCT]]);
  const tracked=queryMock(sql=>sql.includes('to_regclass')?row({ready:true}):row({exists:1}));
  await assert.rejects(requireNoTrackedProductsWhenSerialOff(tracked.tx as never,SHOP,[PRODUCT]),{code:'SERIAL_FEATURE_DISABLED'});
  const empty=queryMock(()=>{throw Error('No product means no custody query');});
  await requireNoTrackedProductsWhenSerialOff(empty.tx as never,SHOP,[]);
});

test('GRN uses original purchase receipt line and recorded serial events, not stock ledger',async()=>{
 let n=0;
 const m=queryMock((sql,values)=>{
  if(sql.includes('FROM electronics_product_profiles'))return row(policy);
  if(sql.includes('FROM catalog_products'))return row({unit_code:'PCS'});
  if(sql.includes('INSERT INTO electronics_serial_units'))return row({id:n++?UNIT:LINE});
  return row({});
 });
 const ids=await captureSerialsInReceipt(m.tx as never,SHOP,PRODUCT,RECEIPT,'2',['B-1023','A-1023'],ACTOR);
 assert.deepEqual(ids,[LINE,UNIT]);
 const inserts=m.calls.filter(c=>c.sql.includes('INSERT INTO electronics_serial_units'));
 assert.equal(inserts.length,2);
 assert.deepEqual(inserts.map(x=>x.values[2]),[RECEIPT,RECEIPT]);
 assert.deepEqual(inserts.map(x=>x.values[3]),['A-1023','B-1023']);
 assert.equal(m.calls.filter(c=>c.sql.includes('INSERT INTO electronics_serial_events')).length,2);
 assert.equal(m.calls.filter(c=>c.sql.includes('stock_movements')).length,0);
});
test('GRN rejects inconsistent physical units and does not insert any serial',async()=>{
 const m=queryMock(sql=>sql.includes('FROM electronics_product_profiles')?row(policy):row({unit_code:'PCS'}));
 await assert.rejects(captureSerialsInReceipt(m.tx as never,SHOP,PRODUCT,RECEIPT,'3',['A-1023','B-1023'],ACTOR),
   e=>e instanceof SerialIntegrityError&&e.code==='SERIAL_COUNT_MISMATCH');
 assert.equal(m.calls.some(c=>c.sql.includes('INSERT INTO electronics_serial_units')),false);
});
test('untracked product never accepts incidental serial values',async()=>{
 const m=queryMock(()=>row({serial_tracking_enabled:false}));
 await assert.rejects(captureSerialsInReceipt(m.tx as never,SHOP,PRODUCT,RECEIPT,'1',['A-1023'],ACTOR),
   e=>e instanceof SerialIntegrityError&&e.code==='SERIAL_TRACKING_DISABLED');
});
test('sale allocation is conditional on AVAILABLE serial and snapshots two warranty sources',async()=>{
 const m=queryMock((sql,values)=>{
  if(sql.includes('FROM electronics_product_profiles'))return row(policy);
  if(sql.includes('FROM invoice_lines'))return row({...legacySnapshot});
  if(sql.includes('UPDATE electronics_serial_units'))return row({id:UNIT});
  if(sql.includes('INSERT INTO electronics_serial_warranties')){
    assert.equal(values[3],'ACME');assert.equal(values[4],'Model X');
    assert.equal(values[5],24);assert.equal(values[6],12);
  }
  return row({});
 });
 await allocateSaleSerials(m.tx as never,SHOP,PRODUCT,LINE,'1',['AB-1023'],ACTOR,false,new Date('2026-11-15T00:00:00Z'));
 const update=m.calls.find(c=>c.sql.includes('UPDATE electronics_serial_units'))!;
 assert.match(update.sql,/state='AVAILABLE'/);
 assert.equal(update.values[3],'DELIVERED');
 assert.equal(m.calls.filter(c=>c.sql.includes('INSERT INTO electronics_serial_warranties')).length,1);
});
test('MUS exact carton/box snapshots allocate one serial per physical piece',async()=>{
 const box={...legacySnapshot,quantity:'2',selling_unit_id:UNIT,
   selling_factor:'2',base_stock_units:'4'};
 const carton={...legacySnapshot,quantity:'1',selling_unit_id:UNIT,
   selling_factor:'12',base_stock_units:'12'};
 assert.equal(serialPhysicalPieceCount(box,'1'),2);
 assert.equal(serialPhysicalPieceCount(box,'2'),4);
 assert.equal(serialPhysicalPieceCount(carton,'1'),12);
 const serials=['A-1001','B-1001','C-1001','D-1001'];
 const m=queryMock(sql=>{
   if(sql.includes('FROM electronics_product_profiles'))return row(policy);
   if(sql.includes('FROM invoice_lines'))return row(box);
   if(sql.includes('UPDATE electronics_serial_units'))return row({id:UNIT});
   return row({});
 });
 await allocateSaleSerials(m.tx as never,SHOP,PRODUCT,LINE,'2',serials,ACTOR,true,new Date());
 assert.equal(m.calls.filter(c=>c.sql.includes('UPDATE electronics_serial_units')).length,4);
 assert.equal(m.calls.filter(c=>c.sql.includes('INSERT INTO electronics_serial_warranties')).length,4);
 const bad=queryMock(sql=>{
   if(sql.includes('FROM electronics_product_profiles'))return row(policy);
   if(sql.includes('FROM invoice_lines'))return row(box);
   throw Error('Wrong amount cannot mutate physical units');
 });
 await assert.rejects(allocateSaleSerials(
   bad.tx as never,SHOP,PRODUCT,LINE,'2',['A-1001','B-1001'],ACTOR,true,new Date()),
   e=>e instanceof SerialIntegrityError&&e.code==='SERIAL_COUNT_MISMATCH');
 assert.equal(bad.calls.some(c=>c.sql.includes('UPDATE electronics_serial_units')),false);
});
test('MUS/Serial missing snapshots and bundles/scale fail before any physical allocation',async()=>{
 const wrong=[
   {snap:{...legacySnapshot,selling_factor:'12'},code:'SERIAL_SELLING_SNAPSHOT_INCOMPLETE'},
   {snap:{...legacySnapshot,selling_unit_id:UNIT,selling_factor:'12',base_stock_units:'11'},
     code:'SERIAL_SELLING_SNAPSHOT_MISMATCH'},
   {snap:{...legacySnapshot,bundle_base_factor:'6'},code:'SERIAL_PACK_BUNDLE_SCALE_UNSUPPORTED'},
   {snap:{...legacySnapshot,scale_base_units:'2'},code:'SERIAL_PACK_BUNDLE_SCALE_UNSUPPORTED'}
 ];
 for(const {snap,code} of wrong){
   const m=queryMock(sql=>{
     if(sql.includes('FROM electronics_product_profiles'))return row(policy);
     if(sql.includes('FROM invoice_lines'))return row(snap);
     throw Error('No mutation permitted for unproven physical serial quantity');
   });
   await assert.rejects(allocateSaleSerials(
     m.tx as never,SHOP,PRODUCT,LINE,'1',['AB-1023'],ACTOR,false,new Date()),
     e=>e instanceof SerialIntegrityError&&e.code===code);
   assert.equal(m.calls.some(c=>c.sql.includes('UPDATE electronics_serial_units')),false);
 }
});
test('already sold/allocated serial cannot be sold again',async()=>{
 const m=queryMock(sql=>{
  if(sql.includes('FROM electronics_product_profiles'))return row(policy);
  if(sql.includes('FROM invoice_lines'))return row({...legacySnapshot});
  if(sql.includes('UPDATE electronics_serial_units'))return row();
  return row({});
 });
 await assert.rejects(allocateSaleSerials(m.tx as never,SHOP,PRODUCT,LINE,'1',['AB-1023'],ACTOR,false,new Date()),
   e=>e instanceof SerialIntegrityError&&e.code==='SERIAL_UNAVAILABLE');
 assert.equal(m.calls.some(c=>c.sql.includes('INSERT INTO electronics_serial_warranties')),false);
});
test('tracked allocation waits for exact physical-unit handover to start warranty',async()=>{
 const m=queryMock(sql=>{
  if(sql.includes('FROM electronics_product_profiles'))return row(policy);
  if(sql.includes('FROM invoice_lines'))return row({...legacySnapshot});
  if(sql.includes('UPDATE electronics_serial_units'))return row({id:UNIT});
  if(sql.includes('UPDATE electronics_serial_warranties'))return row({});
  return row({});
 });
 await allocateSaleSerials(m.tx as never,SHOP,PRODUCT,LINE,'1',['AB-1023'],ACTOR,true,new Date());
 const snapshot=m.calls.find(c=>c.sql.includes('INSERT INTO electronics_serial_warranties'))!;
 assert.equal(snapshot.values[9],null);
 await handoverAllocatedSerials(m.tx as never,SHOP,PRODUCT,LINE,HANDOVER,new Date(),['AB-1023'],ACTOR);
 assert.equal(m.calls.some(c=>c.sql.includes('UPDATE electronics_serial_warranties')),true);
});
test('G10 exchange binds original returned serial and replacement sale in the caller transaction',async()=>{
  const called:string[]=[];
  const m=queryMock((sql,values)=>{
    if(sql.includes('FROM electronics_product_profiles'))return row(policy);
    if(sql.includes('FROM invoice_lines'))return row({...legacySnapshot});
    if(sql.includes('FROM warranty_claims'))return row();
    if(sql.includes('SELECT id FROM electronics_serial_units'))return row({id:UNIT});
    if(sql.includes('UPDATE electronics_serial_units')){
      called.push(String(sql.includes("AND state='DELIVERED'")?values[1]:values[2]));
      return row({id:UNIT,handover_line_id:HANDOVER});
    }
    return row({});
  });
  await bindExchangeSerialUnits(m.tx as never,SHOP,LINE,'OLD-1234',
    PRODUCT,RECEIPT,'NEW-1234',ACTOR,new Date());
  assert.deepEqual(called,['OLD-1234','NEW-1234']);
  assert.equal(m.calls.filter(c=>c.sql.includes('stock_movements')).length,0);
  assert.equal(m.calls.filter(c=>c.sql.includes('INSERT INTO electronics_serial_warranties')).length,1);
  await assert.rejects(bindExchangeSerialUnits(m.tx as never,SHOP,LINE,'SAME-1111',
    PRODUCT,RECEIPT,'same-1111',ACTOR,new Date()),
    e=>e instanceof SerialIntegrityError&&e.code==='SERIAL_REPLACEMENT_REQUIRES_DIFFERENT_UNIT');
});

test('ordinary return never consumes an open claim; exact approved nonstock authorization only',async()=>{
 const claim='88888888-8888-4888-8888-888888888888';
 for(const status of ['OPEN','IN_REPAIR','REPLACEMENT_APPROVED']){
  const m=queryMock(sql=>{
   if(sql.includes('FROM warranty_claims'))return row({id:claim,serial_unit_id:UNIT,status});
   if(sql.includes('SELECT id FROM electronics_serial_units'))return row({id:UNIT});
   return row({id:UNIT,handover_line_id:HANDOVER});
  });
  await assert.rejects(quarantineReturnedSerials(m.tx as never,SHOP,LINE,['AB-1023'],ACTOR,false),{code:'SERIAL_OPEN_WARRANTY_CLAIM'});
  assert.equal(m.calls.some(c=>c.sql.includes('UPDATE electronics_serial_units')),false);
  const auth={claimId:claim,unitId:UNIT,invoiceLineId:LINE};
  await assert.rejects(quarantineReturnedSerials(m.tx as never,SHOP,LINE,['AB-1023'],ACTOR,true,auth),{code:'SERIAL_WARRANTY_RETURN_AUTHORIZATION_MISMATCH'});
  if(status!=='REPLACEMENT_APPROVED')await assert.rejects(quarantineReturnedSerials(m.tx as never,SHOP,LINE,['AB-1023'],ACTOR,false,auth),{code:'SERIAL_WARRANTY_RETURN_AUTHORIZATION_MISMATCH'});
  else{
   await assert.rejects(quarantineReturnedSerials(m.tx as never,SHOP,LINE,['AB-1023'],ACTOR,false,{...auth,unitId:RECEIPT}),{code:'SERIAL_WARRANTY_RETURN_AUTHORIZATION_MISMATCH'});
   await quarantineReturnedSerials(m.tx as never,SHOP,LINE,['AB-1023'],ACTOR,false,auth);
   assert.equal(m.calls.find(c=>c.sql.includes('UPDATE electronics_serial_units'))?.values[3],'RETURN_NONSTOCK');
  }
 }
});

test('release reserved, quarantine returned and inspected restock never alter canonical stock ledger',async()=>{
 const m=queryMock(sql=>{
  if(sql.includes('FROM warranty_claims'))return row();
  if(sql.includes('SELECT id FROM electronics_serial_units'))return row({id:UNIT});
  if(sql.includes('UPDATE electronics_serial_units'))return row({id:UNIT,invoice_line_id:LINE,handover_line_id:HANDOVER});
  return row({});
 });
 await releaseAllocatedSerials(m.tx as never,SHOP,LINE,['AB-1023'],ACTOR);
 await quarantineReturnedSerials(m.tx as never,SHOP,LINE,['AB-1023'],ACTOR);
 await releaseInspectedReturnSerial(m.tx as never,SHOP,'AB-1023',ACTOR,'Inspected functional');
 assert.equal(m.calls.filter(c=>c.sql.includes('UPDATE electronics_serial_units')).length,3);
 assert.equal(m.calls.filter(c=>c.sql.includes('stock_movements')).length,0);
 await assert.rejects(releaseInspectedReturnSerial(m.tx as never,SHOP,'AB-1023',ACTOR,'no'),
   e=>e instanceof SerialIntegrityError&&e.code==='INSPECTION_NOTE_REQUIRED');
});
