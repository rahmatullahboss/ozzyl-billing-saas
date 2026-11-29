import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PoolClient} from 'pg';
import {loadVerifiedMarginComparisons} from '../src/retail/ri06-period-comparison.js';
import {loadVerifiedMarginPage} from '../src/retail/ri06-verified-margin-service.js';

const asOf='2026-11-11T12:00:00.000Z';
const shop='shop-keyset';
const uuid=(index:number)=>'00000000-0000-4000-8000-'+
  String(999999999999-index).padStart(12,'0');
type SyntheticTestOptions={missingCostIndex?:number;duplicateSecondPage?:boolean};
function keysetTx(count:number,options:SyntheticTestOptions={}){
  const timestamp='2026-11-11T06:00:00.000Z';
  const all=Array.from({length:count},(_,i)=>({
    id:uuid(i),invoice_no:String(i+1),created_at:timestamp,created_at_exact:timestamp.replace('.000Z','.000000Z'),
    status:'POSTED',original_minor:'1000',discount_minor:'0',
    tax_minor:'0',tax_total_minor:null,credit_minor:'0',refunded_minor:'0'
  }));
  let fetched=0,invoiceBatches=0,active:typeof all=[];
  let metaCalls=0,lineQueries=0,eventQueries=0,countQueries=0,offsetQueries=0;
  const client={
    query:async(sql:string,params:unknown[]=[])=>{
      assert.equal(params[0],shop,'all SQL must be scoped to one authorized shop');
      if(/SELECT transaction_timestamp\(\) AS as_of/.test(sql)){
        metaCalls++;
        return {rows:[{as_of:asOf,as_of_dhaka_date:'2026-11-11',
          total:String(count)}],rowCount:1};
      }
      if(sql.includes('FROM invoices i')){
        invoiceBatches++;
        assert.match(sql,/\(i.created_at,i.id\)</);
        assert.doesNotMatch(sql,/\bOFFSET\b/);
        assert.equal(params[1],180);
        assert.equal(params[4],25);
        if(fetched===0){
          assert.equal(params[2],null);
          assert.equal(params[3],null);
        }else{
          assert.equal(params[2],all[fetched-1].created_at_exact);
          assert.equal(params[3],all[fetched-1].id);
        }
        active=options.duplicateSecondPage&&invoiceBatches===2
          ? all.slice(0,25)
          : all.slice(fetched,fetched+25);
        fetched+=active.length;
        return {rows:active,rowCount:active.length};
      }
      if(sql.includes('FROM invoice_lines l')){
        lineQueries++;
        assert.deepEqual(params[1],active.map(x=>x.id));
        const rows=active.map(invoice=>({
          invoice_id:invoice.id,id:invoice.id,line_no:1,
          product_id:invoice.id,description:'Source-backed SKU',
          tracked:true,pending:false,quantity:'1',unit_code:'PCS',
          original_line_gross_minor:'1000',partial_credit_minor:'0'
        }));
        return {rows,rowCount:rows.length};
      }
      if(sql.includes('FROM stock_movements m')){
        eventQueries++;
        const rows=active.map(invoice=>{
          const i=all.findIndex(x=>x.id===invoice.id);
          const missing=i===options.missingCostIndex;
          return {
            id:'movement-'+i,invoice_line_id:invoice.id,kind:'SALE',delta_pieces:'-1',
            movement_product_id:invoice.id,evidence_product_id:invoice.id,
            evidence_line_id:invoice.id,
            evidence_id:missing?null:'cost-'+i,
            cost_minor:missing?null:'200',unknown_reason:missing?'MISSING_COST_EVIDENCE':null,
            source_verified:!missing,
            source_evidence:missing?[]:[{
              kind:'APPROVED_OPENING',referenceId:'opening-'+i,sourceVersion:'v1'
            }]
          };
        });
        return {rows,rowCount:rows.length};
      }
      if(/count\s*\(/i.test(sql))countQueries++;
      if(/OFFSET/i.test(sql))offsetQueries++;
      throw Error('UNEXPECTED_SQL_'+sql.slice(0,50));
    }
  } as unknown as PoolClient;
  return {client,counts:()=>({metaCalls,invoiceBatches,lineQueries,
    eventQueries,countQueries,offsetQueries,fetched})};
}
test('G14 keyset can scan 251 invoices across 11 batches even with identical timestamp',async()=>{
  const qa=keysetTx(251);
  const r=await loadVerifiedMarginComparisons(qa.client,shop);
  assert.equal(r.reportState,'COMPLETE_SCAN');
  if(r.reportState==='COMPLETE_SCAN'){
    assert.equal(r.scannedInvoices,251);
    assert.equal(r.comparisons[0].current.invoices,251);
    assert.equal(r.comparisons[0].current.verifiedInvoices,251);
    assert.equal(r.comparisons[0].current.fullPeriodGrossMarginMinor,'200800');
    assert.equal(r.comparisons[0].previous.fullPeriodGrossMarginMinor,'0');
    assert.equal(r.comparisons[0].verifiedGrossMarginChangeMinor,'200800');
    assert.equal(r.comparisons[0].grossMarginChangeBps,null);
  }
  assert.deepEqual(qa.counts(),{
    metaCalls:1,invoiceBatches:11,lineQueries:11,eventQueries:11,
    countQueries:0,offsetQueries:0,fetched:251
  });
});
test('G14 1000 source rows preserve UNKNOWN and zero undocumented gross margin',async()=>{
  const qa=keysetTx(1000,{missingCostIndex:400});
  const r=await loadVerifiedMarginComparisons(qa.client,shop);
  assert.equal(r.reportState,'COMPLETE_SCAN');
  if(r.reportState==='COMPLETE_SCAN'){
    assert.equal(r.scannedInvoices,1000);
    assert.equal(r.comparisons[0].current.invoices,1000);
    assert.equal(r.comparisons[0].current.verifiedInvoices,999);
    assert.equal(r.comparisons[0].current.unknownInvoices,1);
    assert.equal(r.comparisons[0].current.fullPeriodGrossMarginMinor,null);
    assert.equal(r.comparisons[0].current.verifiedOnlyGrossMarginMinor,'799200');
    assert.equal(r.comparisons[0].verifiedGrossMarginChangeMinor,null);
    assert.equal(r.comparisons[0].grossMarginChangeBps,null);
  }
  assert.deepEqual(qa.counts(),{
    metaCalls:1,invoiceBatches:40,lineQueries:40,eventQueries:40,
    countQueries:0,offsetQueries:0,fetched:1000
  });
});
test('G14 1001 invoices report TOO_LARGE without any detail or partial profit',async()=>{
  const qa=keysetTx(1001);
  const r=await loadVerifiedMarginComparisons(qa.client,shop);
  assert.equal(r.reportState,'TOO_LARGE');
  if(r.reportState==='TOO_LARGE'){
    assert.equal(r.totalInvoices,'1001');
    assert.equal(r.comparisons,null);
    assert.equal(r.monetaryTotalsAvailable,false);
  }
  assert.equal(qa.counts().invoiceBatches,0);
  assert.equal(qa.counts().metaCalls,1);
});
test('G14 duplicate/cyclic cursor is rejected before a misleading complete comparison',async()=>{
  const qa=keysetTx(50,{duplicateSecondPage:true});
  await assert.rejects(()=>loadVerifiedMarginComparisons(qa.client,shop),
    /RI06_COMPARISON_CURSOR_ORDER/);
  assert.equal(qa.counts().invoiceBatches,2);
});
test('G14 internal scan refuses untrusted cursor or non-180-day window',async()=>{
  const qa=keysetTx(0);
  await assert.rejects(()=>loadVerifiedMarginPage(qa.client,shop,30,1,25,{
    totalInvoices:'0',cursor:null
  }),/RI06_INVALID_SCAN_CURSOR/);
  await assert.rejects(()=>loadVerifiedMarginPage(qa.client,shop,180,1,25,{
    totalInvoices:'1',cursor:{issuedAt:'not-a-date',invoiceId:'x'}
  }),/RI06_INVALID_SCAN_CURSOR/);
  await assert.rejects(()=>loadVerifiedMarginPage(qa.client,shop,180,1,25,{
    totalInvoices:'001',cursor:null
  }),/RI06_INVALID_SCAN_CURSOR/);
  assert.equal(qa.counts().metaCalls,0);
  assert.equal(qa.counts().invoiceBatches,0);
});
