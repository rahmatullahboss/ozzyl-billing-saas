import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import {summarizeG14Compare180Days,loadVerifiedMarginComparisons,
 G14_MAX_180_DAY_INVOICES} from '../src/retail/ri06-period-comparison.js';

const asOf='2026-11-11T12:00:00.000Z';
const local='2026-11-11';
const atAge=(age:number)=>new Date(Date.UTC(2026,10,11-age,6)).toISOString();
// PostgreSQL keyset timestamps preserve six fractional digits, unlike JS Date.
const exactAtAge=(age:number)=>atAge(age).replace(/Z$/,'123Z');
const known=(age:number,invoiceId='invoice-'+age,margin='100')=>({
  invoiceId,issuedAt:atAge(age),coverage:'KNOWN' as const,
  netRevenueMinor:margin,netPhysicalCogsMinor:'0',grossMarginMinor:margin
});
const unknown=(age:number,invoiceId='unknown-'+age)=>({
  invoiceId,issuedAt:atAge(age),coverage:'MISSING_SALE_COGS' as const,
  netRevenueMinor:null,netPhysicalCogsMinor:null,grossMarginMinor:null
});
test('G14 current versus previous 30/60/90 uses Dhaka local calendar boundaries',()=>{
  const data=summarizeG14Compare180Days([
    known(0,'d0','100'),known(29,'d29','100'),
    known(30,'d30','50'),known(59,'d59','50'),
    known(60,'d60','75'),known(89,'d89','75'),
    known(90,'d90','120'),known(119,'d119','120'),
    known(120,'d120','150'),known(179,'d179','150')
  ],local,asOf);
  assert.equal(data.reportState,'COMPLETE_SCAN');
  assert.equal(data.scannedInvoices,10);
  const [d30,d60,d90]=data.comparisons;
  assert.deepEqual(d30.current.invoices,2);
  assert.deepEqual(d30.previous.invoices,2);
  assert.equal(d30.current.fullPeriodGrossMarginMinor,'200');
  assert.equal(d30.previous.fullPeriodGrossMarginMinor,'100');
  assert.equal(d30.verifiedGrossMarginChangeMinor,'100');
  assert.equal(d30.grossMarginChangeBps,'10000');
  assert.equal(d60.current.fullPeriodGrossMarginMinor,'300');
  assert.equal(d60.previous.fullPeriodGrossMarginMinor,'390');
  assert.equal(d60.verifiedGrossMarginChangeMinor,'-90');
  assert.equal(d90.current.invoices,6);
  assert.equal(d90.previous.invoices,4);
  assert.equal(d90.current.fullPeriodGrossMarginMinor,'450');
  assert.equal(d90.previous.fullPeriodGrossMarginMinor,'540');
  assert.equal(d90.grossMarginChangeBps,'-1666');
  assert.equal(data.returnBasis,'LIFETIME_RECORDED_AS_OF_SNAPSHOT');
  assert.equal(data.historicalMonthEndSnapshot,false);
  assert.equal(data.auditedNetProfit,false);
});
test('G14 UNKNOWN in any period suppresses its FULL margin and comparison',()=>{
  const r=summarizeG14Compare180Days([
    known(0,'a','100'),unknown(30),known(61,'b','200')
  ],local,asOf);
  const [d30,d60,d90]=r.comparisons;
  assert.equal(d30.current.fullPeriodGrossMarginMinor,'100');
  assert.equal(d30.previous.fullPeriodGrossMarginMinor,null);
  assert.equal(d30.verifiedGrossMarginChangeMinor,null);
  assert.equal(d30.grossMarginChangeBps,null);
  assert.equal(d30.comparisonAvailability,'UNKNOWN_COVERAGE');
  assert.equal(d30.previous.unknownReasons.MISSING_SALE_COGS,1);
  assert.equal(d60.current.fullPeriodGrossMarginMinor,null);
  assert.equal(d60.previous.fullPeriodGrossMarginMinor,'200');
  assert.equal(d90.current.fullPeriodGrossMarginMinor,null);
});
test('G14 negative/zero prior gross margin never advertises misleading % change',()=>{
  const r=summarizeG14Compare180Days([
    known(0,'current','100'),known(30,'prev','0')
  ],local,asOf);
  assert.equal(r.comparisons[0].verifiedGrossMarginChangeMinor,'100');
  assert.equal(r.comparisons[0].grossMarginChangeBps,null);
  assert.equal(r.comparisons[0].comparisonAvailability,'NONPOSITIVE_PRIOR_BASE');
});
test('G14 BigInt aggregations beyond Number range retain exact signed amounts',()=>{
  const n='9007199254740990';
  const r=summarizeG14Compare180Days([
    known(0,'a',n),known(1,'b',n),known(30,'prior',n)
  ],local,asOf);
  assert.equal(r.comparisons[0].current.fullPeriodGrossMarginMinor,
    '18014398509481980');
  assert.equal(r.comparisons[0].verifiedGrossMarginChangeMinor,n);
  assert.equal(r.comparisons[0].grossMarginChangeBps,'10000');
});
test('G14 rejects duplicates, future/outside-window and forged UNKNOWN monetary value',()=>{
  assert.throws(()=>summarizeG14Compare180Days([known(0,'a'),known(1,'a')],local,asOf),
    /RI06_DUPLICATE_INVOICE_SCAN/);
  assert.throws(()=>summarizeG14Compare180Days([known(-1)],local,asOf),
    /RI06_FUTURE_INVOICE_SNAPSHOT/);
  assert.throws(()=>summarizeG14Compare180Days([{
    ...known(0),issuedAt:'2026-11-11T15:00:00.000Z'
  }],local,asOf),/RI06_FUTURE_INVOICE_SNAPSHOT/);
  assert.throws(()=>summarizeG14Compare180Days([known(180)],local,asOf),
    /RI06_OUT_OF_180_DAY_WINDOW/);
  assert.throws(()=>summarizeG14Compare180Days([{
    ...unknown(0),grossMarginMinor:'0'
  }],local,asOf),/RI06_UNKNOWN_WITH_MONEY/);
  assert.throws(()=>summarizeG14Compare180Days([{
    ...known(0),grossMarginMinor:'101'
  }],local,asOf),/RI06_PERIOD_MARGIN_DRIFT/);
  assert.throws(()=>summarizeG14Compare180Days(Array.from({length:1001},(_,i)=>
    known(i%180,'id-'+i)),local,asOf),/RI06_COMPARISON_SCAN_LIMIT/);
});

function sourceTx(total:string):PoolClient{
  let calls=0;
  return {query:async()=>{
    calls++;
    if(calls!==1)throw Error('SCAN_MUST_NOT_RUN_ON_OVERFLOW');
    return {rowCount:1,rows:[{
      as_of:asOf,as_of_dhaka_date:local,total
    }]};
  }} as unknown as PoolClient;
}
test('G14 high-volume scan returns TOO_LARGE with no money and without fetching invoices',async()=>{
  const r=await loadVerifiedMarginComparisons(sourceTx('1001'),'shop-a');
  assert.equal(r.reportState,'TOO_LARGE');
  assert.equal(r.totalInvoices,'1001');
  assert.equal(r.scanLimit,G14_MAX_180_DAY_INVOICES);
  assert.equal(r.comparisons,null);
  assert.equal(r.monetaryTotalsAvailable,false);
});
test('G14 empty tenant scan reports zeros with exact 30/60/90 coverage',async()=>{
  const r=await loadVerifiedMarginComparisons(sourceTx('0'),'shop-a');
  assert.equal(r.reportState,'COMPLETE_SCAN');
  if(r.reportState==='COMPLETE_SCAN'){
    assert.equal(r.scannedInvoices,0);
    assert.equal(r.comparisons.length,3);
    assert.equal(r.comparisons[0].current.fullPeriodGrossMarginMinor,'0');
    assert.equal(r.comparisons[0].grossMarginChangeBps,null);
  }
});

test('G14 full comparison service reads two pages under shop scope and reconciles all 26 invoices',async()=>{
  const count=26;
  const provenance=[{kind:'APPROVED_OPENING',referenceId:'opening-1',sourceVersion:'v1'}];
  const fakeInvoice=(n:number)=>({
    id:'invoice-'+n,invoice_no:String(1000+n),created_at:atAge(n%180),
    created_at_exact:exactAtAge(n%180),
    status:'POSTED',original_minor:'1000',discount_minor:'0',tax_minor:'0',
    tax_total_minor:null,credit_minor:'0',refunded_minor:'0'
  });
  const fakeLine=(n:number)=>({
    invoice_id:'invoice-'+n,id:'line-'+n,line_no:1,product_id:'product-'+n,
    description:'Product '+n,tracked:true,pending:false,quantity:'1',unit_code:'PCS',
    original_line_gross_minor:'1000',partial_credit_minor:'0'
  });
  const fakeEvent=(n:number)=>({
    id:'movement-'+n,invoice_line_id:'line-'+n,kind:'SALE',
    delta_pieces:'-1',movement_product_id:'product-'+n,
    evidence_product_id:'product-'+n,evidence_line_id:'line-'+n,
    evidence_id:'evidence-'+n,cost_minor:'300',unknown_reason:null,
    source_evidence:provenance,source_verified:true
  });
  const rows=[
    [{as_of:asOf,as_of_dhaka_date:local,total:String(count)}],
    Array.from({length:25},(_,i)=>fakeInvoice(i)),
    Array.from({length:25},(_,i)=>fakeLine(i)),
    Array.from({length:25},(_,i)=>fakeEvent(i)),
    [fakeInvoice(25)],
    [fakeLine(25)],
    [fakeEvent(25)]
  ];
  const statements:string[]=[],parameters:unknown[][]=[];
  const tx={query:async(sql:string,params?:unknown[])=>{
    const next=rows[statements.length];
    if(!next)throw Error('UNEXPECTED_SQL_CALL');
    assert.equal(params?.[0],'shop-123');
    statements.push(sql);parameters.push(params??[]);
    return {rows:next,rowCount:next.length};
  }} as unknown as PoolClient;
  const result=await loadVerifiedMarginComparisons(tx,'shop-123');
  assert.equal(result.reportState,'COMPLETE_SCAN');
  if(result.reportState==='COMPLETE_SCAN'){
    assert.equal(result.totalInvoices,'26');
    assert.equal(result.scannedInvoices,26);
    assert.equal(result.comparisons[0].current.invoices,26);
    assert.equal(result.comparisons[0].current.verifiedInvoices,26);
    assert.equal(result.comparisons[0].current.fullPeriodGrossMarginMinor,'18200');
    assert.equal(result.comparisons[0].previous.invoices,0);
    assert.equal(result.comparisons[1].current.invoices,26);
    assert.equal(result.comparisons[2].current.invoices,26);
  }
  assert.equal(statements.length,7);
  assert.equal(statements.filter(q=>q.includes('count(*)')).length,1);
  assert.ok(statements.slice(1).every(q=>!q.includes(' OFFSET ')));
  assert.ok(statements.filter(q=>q.includes('ORDER BY i.created_at DESC')).every(q=>q.includes('(i.created_at,i.id)<')));
  assert.equal(parameters[1][2],null);
  assert.equal(parameters[4][2],exactAtAge(24));
  assert.equal(parameters[4][3],'invoice-24');
  assert.ok(statements.every(q=>!/\b(?:INSERT|UPDATE|DELETE)\b/i.test(q)));
});
test('G14 fails closed if scanned page count drifts from snapshot metadata',async()=>{
  const rows=[
    [{as_of:asOf,as_of_dhaka_date:local,total:'1'}],
    []
  ];
  let call=0;
  const tx={query:async()=>({rows:rows[call++]??[],rowCount:1})} as unknown as PoolClient;
  await assert.rejects(()=>loadVerifiedMarginComparisons(tx,'shop-a'),
    /RI06_COMPARISON_PAGE_DRIFT/);
});
