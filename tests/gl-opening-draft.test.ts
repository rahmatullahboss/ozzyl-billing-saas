import test from 'node:test';
import assert from 'node:assert/strict';
import {checkOpeningDraft,openingAccountCandidates,openingSources,openingSourceKinds,parseOpeningTaka,type OpeningAccount,type OpeningDraftLine} from '../shared/gl-opening-draft.js';
const accounts:OpeningAccount[]=[
  {id:'a',code:'ASSET',name:'Asset',kind:'ASSET',active:true,revision:'1'},
  {id:'l',code:'LIAB',name:'Liability',kind:'LIABILITY',active:true,revision:'2'},
  {id:'e',code:'EQ',name:'Equity',kind:'EQUITY',active:true,revision:'3'},
  {id:'i',code:'INACTIVE',name:'Inactive',kind:'ASSET',active:false,revision:'1'},
  {id:'r',code:'REVENUE',name:'Revenue',kind:'REVENUE',active:true,revision:'1'}
];
function draft():OpeningDraftLine[]{
  return openingSources.map(source=>{
    const kind=openingSourceKinds[source],account=accounts.find(a=>a.kind===kind)!;
    return {source,accountId:account.id,accountRevision:account.revision,evidenceRef:source+'-proof',
      amountMinor:source==='CASH'||source==='EQUITY'?'9007199254740993':'0',side:kind==='ASSET'?'DEBIT':'CREDIT'};
  });
}
test('taka entry converts to poisha exactly and rejects missing/rounded values',()=>{
  assert.equal(parseOpeningTaka('0'),'0');
  assert.equal(parseOpeningTaka('123.4'),'12340');
  assert.equal(parseOpeningTaka('90071992547409.93'),'9007199254740993');
  for(const value of ['','-1','1.001','1e3','01','92233720368547758.08'])assert.equal(parseOpeningTaka(value),null);
});
test('only active compatible account candidates; no guessed names or revenue',()=>{
  assert.deepEqual(openingAccountCandidates(accounts,'CASH').map(a=>a.id),['a']);
  assert.deepEqual(openingAccountCandidates(accounts,'SUPPLIER_PAYABLE').map(a=>a.id),['l']);
});
test('exact balanced draft above JS safe integer remains explicitly nonposting',()=>{
  const r=checkOpeningDraft(accounts,draft());
  assert.equal(r.complete,true);assert.equal(r.balanced,true);assert.equal(r.debitMinor,'9007199254740993');
  assert.equal(r.creditMinor,r.debitMinor);assert.equal(r.differenceMinor,'0');
  assert.equal(r.canPostJournal,false);assert.equal(r.canImportOpeningBalances,false);assert.equal(r.evidenceVerified,false);
});
test('missing source cannot become implicit zero',()=>{
  const r=checkOpeningDraft(accounts,draft().filter(l=>l.source!=='BANK'));
  assert.equal(r.complete,false);assert.ok(r.blockers.includes('MISSING_SOURCE:BANK'));
});
test('missing proof, stale revision, wrong/inactive accounts are rejected',()=>{
  const lines=draft();lines[0].evidenceRef='';lines[1].accountRevision='2';lines[2].accountId='i';lines[3].accountId='r';
  const r=checkOpeningDraft(accounts,lines);
  for(const code of ['MISSING_EVIDENCE_REF:RECEIVABLE_POS','STALE_ACCOUNT:RECEIVABLE_LEGACY','INVALID_ACCOUNT:CASH','INVALID_ACCOUNT:BANK'])assert.ok(r.blockers.includes(code));
  assert.equal(r.complete,false);
});
test('duplicate source evidence rejected, independent split lines allowed',()=>{
  const lines=draft();const cash=lines.find(x=>x.source==='CASH')!;
  assert.ok(checkOpeningDraft(accounts,[...lines,{...cash}]).blockers.includes('DUPLICATE_EVIDENCE_REF:CASH'));
  cash.amountMinor='9007199254740992';
  assert.equal(checkOpeningDraft(accounts,[...lines,{...cash,evidenceRef:'second-drawer',amountMinor:'1'}]).complete,true);
});
test('unknown, decimal, negative or out-of-range amounts never become zero',()=>{
  for(const value of ['','-1','1.2','9223372036854775808','01']){
    const lines=draft();lines[0].amountMinor=value;const r=checkOpeningDraft(accounts,lines);
    assert.equal(r.debitMinor,null);assert.equal(r.complete,false);
  }
});
test('one-poisha imbalance is detected exactly',()=>{
  const lines=draft();lines.find(l=>l.source==='EQUITY')!.amountMinor='9007199254740992';
  const r=checkOpeningDraft(accounts,lines);assert.equal(r.differenceMinor,'1');assert.equal(r.balanced,false);assert.equal(r.complete,false);
});
test('invalid normal side, duplicate account and aggregate overflow blocked',()=>{
  const lines=draft();lines[0].side='CREDIT';
  assert.ok(checkOpeningDraft(accounts,lines).blockers.includes('INVALID_SIDE:RECEIVABLE_POS'));
  assert.ok(checkOpeningDraft([...accounts,accounts[0]],draft()).blockers.includes('DUPLICATE_CHART_ACCOUNT'));
  const over=draft();over[0].amountMinor='9223372036854775807';
  assert.equal(checkOpeningDraft(accounts,over).debitMinor,null);
});
