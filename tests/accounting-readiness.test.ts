import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  assessAccountingReadiness,ACCOUNTING_MANDATORY_EVENTS,
  type AccountingReadinessInput
} from '../shared/accounting-readiness.js';
const input=():AccountingReadinessInput=>({
  branchId:'11111111-1111-4111-8111-111111111111',
  from:'2026-11-01',to:'2026-11-30',
  events:ACCOUNTING_MANDATORY_EVENTS.map(kind=>({
    kind,shop:{count:'0',minor:'0'}
  })),
  shopOperatingResult:{
    coverage:'COMPLETE_RECORDED_SOURCES',blockers:[],
    netRevenueMinor:'10000',physicalCogsMinor:'4000',
    grossMarginMinor:'6000',recordedOperatingResultMinor:'3000',
    auditedNetProfit:false
  },
  historicalDue:{
    opening:{shop:{exactDueMinor:'5000',unknownInvoices:'0'},completeDay:true},
    closing:{shop:{exactDueMinor:'2000',unknownInvoices:'0'},completeDay:true}
  },
  bankSettlementVerified:false
});
test('complete G16 recorded source NEVER becomes GL, trial balance, bank verification or audited profit',()=>{
  const actual=assessAccountingReadiness(input());
  assert.equal(actual.scope,'SHOP_READ_ONLY');
  assert.equal(actual.eventSources,'RECORDED_SOURCE_AVAILABLE');
  assert.equal(actual.operatingSources,'RECORDED_OPERATING_EVIDENCE_AVAILABLE');
  assert.equal(actual.historicalReceivables,'KNOWN_AT_SNAPSHOT');
  assert.equal(actual.openingClosingCutoff,'FULL_DAYS');
  assert.equal(actual.outcome,'GL_NOT_READY');
  assert.equal(actual.canPostJournal,false);
  assert.equal(actual.trialBalanceAvailable,false);
  assert.equal(actual.providerSettlementVerified,false);
  assert.equal(actual.auditedNetProfitAvailable,false);
  assert.equal(actual.chartOfAccounts,'CONFIGURATION_AVAILABLE');
  assert.ok(actual.blockerCodes.includes('OPENING_BALANCE_NOT_IMPLEMENTED'));
  assert.equal(actual.journalWriter,'NOT_IMPLEMENTED');
  assert.ok(actual.blockerCodes.includes('BALANCED_JOURNAL_POSTING_NOT_IMPLEMENTED'));
});
test('partially reconstructed or unknown COGS remains unknown, never assumed zero',()=>{
  const source=input();
  source.shopOperatingResult={
    ...source.shopOperatingResult!,coverage:'INCOMPLETE_UNKNOWN',
    physicalCogsMinor:null,grossMarginMinor:null,recordedOperatingResultMinor:null,
    blockers:['PHYSICAL_COGS_UNKNOWN','TAX_SOURCE_UNKNOWN']
  };
  const actual=assessAccountingReadiness(source);
  assert.equal(actual.operatingSources,'SOURCE_INCOMPLETE');
  assert.deepEqual(actual.sourceOperatingBlockers,['PHYSICAL_COGS_UNKNOWN','TAX_SOURCE_UNKNOWN']);
  assert.equal(actual.auditedNetProfitAvailable,false);
});
test('unknown historical due and incomplete local cutoffs remain distinct',()=>{
  const partial=input();
  partial.historicalDue!.closing.shop.exactDueMinor=null;
  partial.historicalDue!.closing.shop.unknownInvoices='1';
  const unknown=assessAccountingReadiness(partial);
  assert.equal(unknown.historicalReceivables,'RECORDED_HISTORY_INCOMPLETE');
  assert.equal(unknown.openingClosingCutoff,'UNKNOWN');
  assert.ok(unknown.blockerCodes.includes('HISTORICAL_RECEIVABLES_INCOMPLETE'));
  const current=input();
  current.historicalDue!.closing.completeDay=false;
  const snapshot=assessAccountingReadiness(current);
  assert.equal(snapshot.historicalReceivables,'KNOWN_AT_SNAPSHOT');
  assert.equal(snapshot.openingClosingCutoff,'CURRENT_SNAPSHOT');
  assert.ok(snapshot.blockerCodes.includes('HISTORICAL_CLOSE_AT_CURRENT_SNAPSHOT'));
});
test('missing, forged and duplicate event coverage cannot be called source available',()=>{
  const missing=input();
  missing.events=missing.events.slice(1);
  assert.equal(assessAccountingReadiness(missing).eventSources,'SOURCE_INCOMPLETE');
  const duplicate=input();
  duplicate.events=[...duplicate.events,duplicate.events[0]];
  assert.equal(assessAccountingReadiness(duplicate).eventSources,'SOURCE_INCOMPLETE');
  const malformed=input();
  malformed.events=malformed.events.map((event,i)=>i===0?{
    ...event,shop:{count:'1',minor:'0.5'}
  }:event);
  assert.equal(assessAccountingReadiness(malformed).eventSources,'SOURCE_INCOMPLETE');
  const negative=input();
  negative.events=negative.events.map((event,i)=>i===0?{
    ...event,shop:{count:'1',minor:'-500'}
  }:event);
  assert.equal(assessAccountingReadiness(negative).eventSources,'RECORDED_SOURCE_AVAILABLE',
    'signed correction is allowed; never treated as actual bank movement');
});
test('bad calendar, reversed dates, absent source and absent operating evidence fail closed',()=>{
  assert.equal(assessAccountingReadiness(null).eventSources,'SOURCE_INCOMPLETE');
  assert.equal(assessAccountingReadiness(null).canPostJournal,false);
  const invalid=input();
  invalid.from='2026-02-30';
  assert.equal(assessAccountingReadiness(invalid).eventSources,'SOURCE_INCOMPLETE');
  const reversed=input();
  reversed.from='2026-12-01';
  assert.equal(assessAccountingReadiness(reversed).eventSources,'SOURCE_INCOMPLETE');
  const noOperating=input();
  delete noOperating.shopOperatingResult;
  assert.equal(assessAccountingReadiness(noOperating).operatingSources,'SOURCE_INCOMPLETE');
});
test('operating result requires exact recorded amounts and unambiguous source blockers',()=>{
  const forged=input();
  forged.shopOperatingResult!.grossMarginMinor=null;
  assert.equal(assessAccountingReadiness(forged).operatingSources,'SOURCE_INCOMPLETE');
  forged.shopOperatingResult!.grossMarginMinor='6000';
  forged.shopOperatingResult!.blockers=['NOT_SUPPORTED'];
  assert.equal(assessAccountingReadiness(forged).operatingSources,'SOURCE_INCOMPLETE');
  forged.shopOperatingResult!.blockers=['OTHER_BAD','customer data','<script>'];
  assert.deepEqual(assessAccountingReadiness(forged).sourceOperatingBlockers,['OTHER_BAD']);
});
