import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessOpeningBalanceEvidence,formatVerifiedMinorBangla,type OpeningEvidenceInput
} from '../shared/gl-opening-evidence.js';
function report():OpeningEvidenceInput{
  return {
    from:'2026-12-01',to:'2026-12-04',timeZone:'Asia/Dhaka',
    includesHistoricalDue:true,
    historicalDue:{
      basis:'RECORDED_TIME_BEFORE_LOCAL_MIDNIGHT_OR_CURRENT_SNAPSHOT',
      opening:{
        cutoff:'OPENING',cutoffAt:'2026-11-30T18:00:00.000Z',
        completeDay:true,shop:{
          knownDueMinor:'1234567',exactDueMinor:'1234567',
          knownInvoices:'23',unknownInvoices:'0',unknownOriginalMinor:'0'
        }
      }
    }
  };
}
test('verified recorded-time cutoff exposes source-scoped AR candidate, never official opening GL',()=>{
  const e=assessOpeningBalanceEvidence(report());
  assert.equal(e.customerReceivables,'RECORDED_CUTOFF_KNOWN');
  assert.equal(e.recordedSystemReceivablesMinor,'1234567');
  assert.equal(e.recordedInvoiceCount,'23');
  assert.equal(e.asOfDhakaDay,'2026-12-01');
  assert.equal(e.cutoffAt,'2026-11-30T18:00:00.000Z');
  assert.equal(e.scope,'SHOP_ONLY');
  assert.equal(e.mode,'OPENING_EVIDENCE_ONLY');
  assert.equal(e.openingBalanceReady,false);
  assert.equal(e.canImportOpeningBalances,false);
  assert.equal(e.canPostJournal,false);
  assert.equal(e.periodOpen,false);
  assert.equal(e.periodClosed,false);
  assert.ok(e.blockerCodes.includes('LEGACY_OFF_SYSTEM_RECEIVABLES_UNVERIFIED'));
  assert.ok(e.blockerCodes.includes('BALANCED_OPENING_JOURNAL_NOT_IMPLEMENTED'));
});
test('legitimate zero recorded receivables is represented but never confirms cash, bank or full opening',()=>{
  const r=report();
  r.historicalDue!.opening!.shop!.knownDueMinor='0';
  r.historicalDue!.opening!.shop!.exactDueMinor='0';
  r.historicalDue!.opening!.shop!.knownInvoices='0';
  const e=assessOpeningBalanceEvidence(r);
  assert.equal(e.recordedSystemReceivablesMinor,'0');
  assert.equal(e.openingBalanceReady,false);
  assert.equal(e.bankAndMobile,'EXTERNAL_PROVIDER_STATEMENTS_REQUIRED');
  assert.equal(e.physicalCash,'PHYSICAL_CASH_COUNT_REQUIRED');
});
test('unknown invoice count makes exact due UNKNOWN even if a plausible amount is supplied',()=>{
  const r=report();
  r.historicalDue!.opening!.shop!.knownDueMinor='1000';
  r.historicalDue!.opening!.shop!.exactDueMinor='1000';
  r.historicalDue!.opening!.shop!.unknownInvoices='1';
  r.historicalDue!.opening!.shop!.unknownOriginalMinor='500';
  const e=assessOpeningBalanceEvidence(r);
  assert.equal(e.recordedSystemReceivablesMinor,null);
  assert.equal(e.recordedInvoiceCount,null);
  assert.equal(e.cutoffAt,null);
  assert.equal(e.customerReceivables,'SOURCE_UNKNOWN_OR_UNVERIFIED');
  assert.ok(e.blockerCodes.includes('POS_RECORDED_OPENING_DUE_UNVERIFIED'));
});
test('future/current partial source cutoff cannot become a historical opening',()=>{
  const r=report();
  r.historicalDue!.opening!.completeDay=false;
  assert.equal(assessOpeningBalanceEvidence(r).recordedSystemReceivablesMinor,null);
});
test('reject wrong provenance, timezone, cutoff, selected date and partial/forged source',()=>{
  for(const key of ['timeZone','includesHistoricalDue'] as const){
    const r=report();
    if(key==='timeZone')r.timeZone='UTC';
    else r.includesHistoricalDue=false;
    assert.equal(assessOpeningBalanceEvidence(r).recordedSystemReceivablesMinor,null,key);
  }
  for(const field of ['basis','cutoff','cutoffAt','knownDueMinor','knownInvoices',
    'unknownInvoices','unknownOriginalMinor','exactDueMinor'] as const){
    const r=report();
    if(field==='basis')r.historicalDue!.basis='INVOICE_DATE_ONLY';
    else if(field==='cutoff'||field==='cutoffAt')
      (r.historicalDue!.opening as unknown as Record<string,unknown>)[field]='BAD';
    else (r.historicalDue!.opening!.shop as unknown as Record<string,unknown>)[field]='1.5';
    assert.equal(assessOpeningBalanceEvidence(r).recordedSystemReceivablesMinor,null,field);
  }
  const inconsistent=report();
  inconsistent.historicalDue!.opening!.shop!.exactDueMinor='999';
  assert.equal(assessOpeningBalanceEvidence(inconsistent).recordedSystemReceivablesMinor,null);
  for(const wrong of ['2026-02-30','2026-12-41','2026-1-01','2026-13-01']){
    const r=report();r.from=wrong;
    assert.equal(assessOpeningBalanceEvidence(r).recordedSystemReceivablesMinor,null,wrong);
  }
  const reverse=report();reverse.from='2026-12-10';
  assert.equal(assessOpeningBalanceEvidence(reverse).recordedSystemReceivablesMinor,null);
  assert.equal(assessOpeningBalanceEvidence(null).asOfDhakaDay,null);
});
test('never infer system AR from a valid operating profit or event count',()=>{
  const r:OpeningEvidenceInput={from:'2026-12-01',to:'2026-12-04',timeZone:'Asia/Dhaka'};
  const e=assessOpeningBalanceEvidence(r);
  assert.equal(e.recordedSystemReceivablesMinor,null);
  assert.equal(e.canImportOpeningBalances,false);
  assert.equal(e.ownerEquity,'CAPITAL_AND_OPENING_EQUITY_PROOF_REQUIRED');
});
test('minor-unit display uses BigInt and does not convert unknown to zero',()=>{
  assert.equal(formatVerifiedMinorBangla(null),null);
  assert.equal(formatVerifiedMinorBangla('0'),'৳০.০০');
  assert.equal(formatVerifiedMinorBangla('1234567'),'৳১২,৩৪৫.৬৭');
  assert.equal(formatVerifiedMinorBangla('1.50'),null);
  assert.equal(formatVerifiedMinorBangla('-1'),null);
  assert.equal(formatVerifiedMinorBangla('90071992547409930001'),
    '৳৯,০০,৭১,৯৯,২৫,৪৭,৪০,৯৯,৩০০.০১');
});
