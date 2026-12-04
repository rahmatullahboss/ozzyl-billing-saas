import test from 'node:test';
import assert from 'node:assert/strict';
import {compareOpeningSources} from '../shared/gl-opening-source-comparison.js';
import type {OpeningDraftLine,OpeningAccount} from '../shared/gl-opening-draft.js';
import type {OpeningEvidenceInput} from '../shared/gl-opening-evidence.js';
const account:OpeningAccount={id:'a',code:'AR-01',name:'AR',kind:'ASSET',active:true,revision:'1'};
const line:OpeningDraftLine={source:'RECEIVABLE_POS',accountId:'a',accountRevision:'1',evidenceRef:'POS-REF',amountMinor:'9007199254740993',side:'DEBIT'};
const date='2026-04-01';
const source:OpeningEvidenceInput={from:date,to:date,timeZone:'Asia/Dhaka',includesHistoricalDue:true,historicalDue:{basis:'RECORDED_TIME_BEFORE_LOCAL_MIDNIGHT_OR_CURRENT_SNAPSHOT',opening:{cutoff:'OPENING',completeDay:true,cutoffAt:'2026-03-31T18:00:00.000Z',shop:{exactDueMinor:line.amountMinor,knownDueMinor:line.amountMinor,knownInvoices:'2',unknownInvoices:'0',unknownOriginalMinor:'0'}}}};
const base={openingDate:date,revision:'7',fiscalStale:false,lines:[line],accounts:[account],source};
test('exact historical POS amount matched only; all other groups require evidence, no posting authority',()=>{
  const result=compareOpeningSources(base);
  assert.equal(result.draftRevision,'7');assert.equal(result.rows.length,10);
  assert.deepEqual(result.rows[0],{source:'RECEIVABLE_POS',status:'MATCHED_RECORDED_TOTAL',proposedMinor:line.amountMinor,recordedMinor:line.amountMinor,differenceMinor:'0'});
  assert.ok(result.rows.slice(1).every(x=>x.recordedMinor===null));
  assert.equal(result.rows.find(x=>x.source==='INVENTORY')?.status,'DRAFT_MISSING_OR_INVALID');
  assert.equal(result.rows.find(x=>x.source==='CASH')?.status,'EXTERNAL_EVIDENCE_REQUIRED');
  assert.equal(result.evidenceVerified,false);assert.equal(result.canPostJournal,false);
});
test('one poisha difference exact, multiple source lines sum without float',()=>{
  const result=compareOpeningSources({...base,lines:[{...line,amountMinor:'9007199254740992'},{...line,evidenceRef:'POS-2',amountMinor:'2'}]});
  assert.equal(result.rows[0].status,'AMOUNT_MISMATCH');assert.equal(result.rows[0].differenceMinor,'1');
});
test('missing draft is not zero; explicit zero compares only known zero source',()=>{
  assert.equal(compareOpeningSources({...base,lines:[]}).rows[0].status,'DRAFT_MISSING_OR_INVALID');
  const zero=structuredClone(source);zero.historicalDue!.opening!.shop!.exactDueMinor='0';zero.historicalDue!.opening!.shop!.knownDueMinor='0';
  assert.equal(compareOpeningSources({...base,source:zero,lines:[{...line,amountMinor:'0'}]}).rows[0].status,'MATCHED_RECORDED_TOTAL');
});
test('different cutoff, missing or incomplete historical evidence remain unknown',()=>{
  const wrong=structuredClone(source);wrong.historicalDue!.opening!.shop!.unknownInvoices='1';
  for(const evidence of [null,wrong,{...source,from:'2026-05-01'}]){
    const result=compareOpeningSources({...base,source:evidence});
    assert.equal(result.rows[0].status,'SOURCE_UNKNOWN');assert.equal(result.rows[0].recordedMinor,null);
  }
});
test('historical WAC cohort and supplier AP compare only exact complete same-cutoff evidence',()=>{
  const ap:OpeningAccount={...account,id:'p',kind:'LIABILITY'};
  const lines:OpeningDraftLine[]=[{...line,source:'INVENTORY',amountMinor:'1200'},
    {...line,source:'SUPPLIER_PAYABLE',accountId:'p',side:'CREDIT',amountMinor:'500'}];
  const inventory={basis:'SHOP_GLOBAL_TRACKED_COHORT' as const,cutoffAt:'2026-03-31T18:00:00.000Z',complete:true,exactMinor:'1200',knownCount:'1',unknownCount:'0'};
  const payables={...inventory,basis:'RECORDED_RECEIPTS_LESS_PAYMENTS_AND_AP_OFFSETS' as const,exactMinor:'501'};
  const result=compareOpeningSources({...base,accounts:[account,ap],lines,inventory,payables});
  assert.equal(result.rows.find(x=>x.source==='INVENTORY')?.status,'MATCHED_RECORDED_TOTAL');
  assert.equal(result.rows.find(x=>x.source==='SUPPLIER_PAYABLE')?.differenceMinor,'-1');
  const full={...inventory,scanState:'COMPLETE_SCAN' as const,totalCount:'1',scannedCount:'1',scanLimit:5000};
  assert.equal(compareOpeningSources({...base,accounts:[account,ap],lines,inventory:full,payables}).rows.find(x=>x.source==='INVENTORY')?.status,'MATCHED_RECORDED_TOTAL');
  for(const bad of [{...full,scannedCount:'0'},{...full,scanState:'SCAN_BUDGET_EXCEEDED' as const},{...full,knownCount:'0'},{...inventory,complete:false},{...inventory,unknownCount:'1'},
    {...inventory,cutoffAt:'2026-03-31T18:00:01.000Z'},{...inventory,exactMinor:null}]){
    const row=compareOpeningSources({...base,accounts:[account,ap],lines,inventory:bad,payables}).rows.find(x=>x.source==='INVENTORY');
    assert.equal(row?.status,'SOURCE_UNKNOWN');assert.equal(row?.recordedMinor,null);
  }
  assert.equal(result.evidenceVerified,false);assert.equal(result.canPostJournal,false);
});
test('stale fiscal/account or duplicate refs never match',()=>{
  for(const patch of [{fiscalStale:true},{accounts:[{...account,revision:'2'}]},{lines:[line,line]}]){
    assert.equal(compareOpeningSources({...base,...patch}).rows[0].status,'DRAFT_MISSING_OR_INVALID');
  }
});
