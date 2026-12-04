import test from 'node:test';
import assert from 'node:assert/strict';
import {saleQuantityToBase,baseToSaleQuantity,dhakaWindow,classifyProduct,
  reorderForScenario,REORDER_ASSUMPTIONS,
  type RawProductVelocity} from '../shared/product-intelligence-contract.js';
const row=(changes:Partial<RawProductVelocity>={}):RawProductVelocity=>({
  id:'00000000-0000-4000-8000-000000000001',name:'নমুনা',sku:'A1',
  unit_code:'PCS',created_at:'2026-09-01T04:00:00Z',age_days:45,
  on_hand_base:'10',reserved_base:'2',available_base:'8',
  gross_quantity:'20.000',returned_quantity:'0',unit_mismatch_count:'0',...changes
});
test('Dhaka 30/60/90 inclusive windows cross midnight without browser timezone',()=>{
  assert.deepEqual([dhakaWindow(new Date('2026-11-09T17:59:59Z'),30).from,
    dhakaWindow(new Date('2026-11-09T17:59:59Z'),30).to],['2026-10-11','2026-11-09']);
  const next=dhakaWindow(new Date('2026-11-09T18:00:00Z'),30);
  assert.equal(next.from,'2026-10-12');
  assert.equal(next.to,'2026-11-10');
  assert.equal(next.begin.toISOString(),'2026-10-11T18:00:00.000Z');
  assert.equal(dhakaWindow(new Date('2026-11-09T18:00:00Z'),60).from,'2026-09-12');
  assert.equal(dhakaWindow(new Date('2026-11-09T18:00:00Z'),90).from,'2026-08-13');
});
test('PCS/KG/G/L/ML/M/CM are exact in integer base units',()=>{
  for(const [qty,unit,base] of [
    ['1','PCS','1'],['0.250','KG','250'],['250','G','250'],['2','L','2000'],
    ['2000','ML','2000'],['3','M','3000'],['3','CM','30']
  ] as const){
    assert.equal(saleQuantityToBase(qty,unit).toString(),base);
    assert.equal(saleQuantityToBase(baseToSaleQuantity(BigInt(base),unit),unit).toString(),base);
  }
  assert.throws(()=>saleQuantityToBase('0.5','PCS'),/UNSUPPORTED_UNIT_PRECISION/);
  assert.throws(()=>saleQuantityToBase('0.001','CM'),/UNSUPPORTED_UNIT_PRECISION/);
});
test('reserved stock is excluded from days cover and reorder',()=>{
  const result=classifyProduct(row(),30);
  assert.equal(result.availableBase,'8');
  assert.equal(result.daysOfCover,'12.00');
  assert.equal(result.classification,'NORMAL');
  assert.deepEqual(result.reorder&&[result.reorder.targetBase,result.reorder.suggestedBase],['27','19']);
  assert.equal(result.avgDailyDemand,'0.6667');
});
test('delivered quantity less physical returns counted once',()=>{
  const result=classifyProduct(row({gross_quantity:'20',returned_quantity:'5'}),30);
  assert.equal(result.netSoldBase,'15');
  assert.equal(result.netSoldQuantity,'15');
  assert.equal(result.daysOfCover,'16.00');
});
test('zero selling activity gives N/A cover not zero or Infinity',()=>{
  const result=classifyProduct(row({gross_quantity:'0',returned_quantity:'0'}),30);
  assert.equal(result.classification,'UNSOLD');
  assert.equal(result.daysOfCover,null);
  assert.equal(result.reorder,null);
  assert.equal(result.avgDailyDemand,'0.0000');
});
test('new product cannot be incorrectly called aged unsold or get reorder',()=>{
  const result=classifyProduct(row({age_days:12,gross_quantity:'0'}),90);
  assert.equal(result.classification,'NEW');
  assert.equal(result.observedDays,12);
  assert.equal(result.reorder,null);
});
test('preview requires 30-day observation and bounded target',()=>{
  assert.equal(classifyProduct(row({age_days:29}),30).reorder,null);
  assert.ok(classifyProduct(row({age_days:30}),30).reorder);
  assert.equal(classifyProduct(row({gross_quantity:'0',age_days:180}),90).reorder,null);
  assert.equal(classifyProduct(row({gross_quantity:'3000000000',age_days:180}),90).reorder,null);
});
test('FAST/SLOW thresholds are per configured selling unit, not a mixed global rank',()=>{
  assert.equal(classifyProduct(row({gross_quantity:'30'}),30).classification,'FAST');
  assert.equal(classifyProduct(row({gross_quantity:'1'}),30).classification,'SLOW');
  assert.equal(classifyProduct(row({gross_quantity:'15'}),30).classification,'NORMAL');
});
test('0.250 KG delivered and 0.050 KG returned retain exact 200g',()=>{
  const result=classifyProduct(row({unit_code:'KG',gross_quantity:'0.250',
    returned_quantity:'0.050',on_hand_base:'1000',reserved_base:'200',available_base:'800'}),30);
  assert.equal(result.netSoldBase,'200');
  assert.equal(result.netSoldQuantity,'0.2');
  assert.equal(result.daysOfCover,'120.00');
});
test('unit mismatch, excess returns or corrupt reservation show UNKNOWN',()=>{
  for(const changes of [
    {unit_mismatch_count:'1'},{returned_quantity:'25'},{reserved_base:'12'},
    {available_base:'9'},
    {on_hand_base:'10',reserved_base:'12',available_base:'-2'}
  ]){
    const result=classifyProduct(row(changes),30);
    assert.equal(result.classification,'UNKNOWN');
    assert.equal(result.reorder,null);
    assert.equal(result.dataQuality,'UNIT_OR_RETURN_MISMATCH');
  }
});
test('90-day dead stock requires aged on-hand inventory and no physical exits',()=>{
  const stale=classifyProduct(row({age_days:120,gross_quantity:'0'}),90);
  assert.equal(stale.classification,'DEAD_STOCK');
  assert.equal(stale.reorder,null);
  assert.equal(classifyProduct(row({age_days:120,gross_quantity:'0'}),30).classification,'UNSOLD');
  assert.equal(classifyProduct(row({age_days:60,gross_quantity:'0'}),90).classification,'UNSOLD');
});
test('owner reorder planning matches the original server default and recalculates exact base units',()=>{
  const item=classifyProduct(row(),30);
  assert.deepEqual(reorderForScenario(item,REORDER_ASSUMPTIONS),item.reorder);
  assert.deepEqual(reorderForScenario(item,{coverageDays:30,leadTimeDays:14,safetyDays:7}),{
    targetBase:'34',suggestedBase:'26',targetQuantity:'34',suggestedQuantity:'26'
  });
  assert.deepEqual(reorderForScenario(item,{coverageDays:30,leadTimeDays:0,safetyDays:0}),{
    targetBase:'20',suggestedBase:'12',targetQuantity:'20',suggestedQuantity:'12'
  });
});

test('owner reorder scenario respects exact KG base quantity and reserved stock',()=>{
  const item=classifyProduct(row({unit_code:'KG',gross_quantity:'0.250',
    returned_quantity:'0.050',on_hand_base:'1000',reserved_base:'200',
    available_base:'800'}),30);
  const projected=reorderForScenario(item,{coverageDays:30,leadTimeDays:20,safetyDays:10});
  assert.deepEqual(projected,{
    targetBase:'400',suggestedBase:'0',targetQuantity:'0.4',suggestedQuantity:'0'
  });
});

test('owner reorder scenario fails closed for tampered, new, uncertain or excessive inputs',()=>{
  const valid=classifyProduct(row(),30);
  for(const altered of [
    {ageDays:10},{observedDays:1},{dataQuality:'UNIT_OR_RETURN_MISMATCH' as const},
    {netSoldBase:null},{netSoldBase:'0'},{netSoldBase:'1000000000000'},
    {netSoldBase:'5.25'},{availableBase:'-1'}, {availableBase:'invalid'}
  ]){
    assert.equal(reorderForScenario({...valid,...altered},REORDER_ASSUMPTIONS),null);
  }
  for(const scenario of [
    {coverageDays:0,leadTimeDays:7,safetyDays:3},
    {coverageDays:91,leadTimeDays:7,safetyDays:3},
    {coverageDays:30,leadTimeDays:-1,safetyDays:3},
    {coverageDays:30,leadTimeDays:91,safetyDays:3},
    {coverageDays:30,leadTimeDays:7,safetyDays:31},
    {coverageDays:30,leadTimeDays:1.5,safetyDays:3},
    {coverageDays:30,leadTimeDays:Number.NaN,safetyDays:3}
  ])assert.equal(reorderForScenario(valid,scenario),null);
});

test('no available stock and zero demand => ZERO_SALES, not UNSOLD',()=>{
  assert.equal(classifyProduct(row({on_hand_base:'0',reserved_base:'0',
    available_base:'0',gross_quantity:'0'}),30).classification,'ZERO_SALES');
});
