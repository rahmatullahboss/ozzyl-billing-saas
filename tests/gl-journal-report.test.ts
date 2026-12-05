import test from 'node:test';
import assert from 'node:assert/strict';
import {projectPostedJournalAccounts,type JournalAccountRow} from '../src/retail/gl-journal-report.js';
const rows:JournalAccountRow[]=[
 {accountId:'ar',accountCode:'AR',accountName:'AR',accountKind:'ASSET',
  debitMinor:'9007199254740993',creditMinor:'200',periodDebitMinor:'9007199254740993',periodCreditMinor:'200'},
 {accountId:'revenue',accountCode:'REV',accountName:'Sales',accountKind:'REVENUE',
  debitMinor:'0',creditMinor:'9007199254740693',periodDebitMinor:'0',periodCreditMinor:'9007199254740693'},
 {accountId:'tax',accountCode:'TAX',accountName:'Tax',accountKind:'LIABILITY',
  debitMinor:'0',creditMinor:'100',periodDebitMinor:'0',periodCreditMinor:'100'}
];
test('posted-only trial balance and P&L/BS reconcile exact amounts beyond JS safe precision',()=>{
 const r=projectPostedJournalAccounts(rows);
 assert.equal(r.trialBalance.balanced,true);
 assert.equal(r.trialBalance.debitMinor,'9007199254740793');
 assert.equal(r.trialBalance.creditMinor,'9007199254740793');
 assert.equal(r.profitLoss.netMinor,'9007199254740693');
 assert.equal(r.balanceSheet.assetsMinor,'9007199254740793');
 assert.equal(r.balanceSheet.liabilitiesMinor,'100');
 assert.equal(r.balanceSheet.unclosedLifetimeProfitMinor,'9007199254740693');
 assert.equal(r.balanceSheet.differenceMinor,'0');
});
test('posting reversal and negative P&L are not hidden',()=>{
 const r=projectPostedJournalAccounts([
  {accountId:'asset',accountCode:'A',accountName:'A',accountKind:'ASSET',debitMinor:'100',creditMinor:'150',periodDebitMinor:'100',periodCreditMinor:'150'},
  {accountId:'revenue',accountCode:'R',accountName:'R',accountKind:'REVENUE',debitMinor:'150',creditMinor:'100',periodDebitMinor:'150',periodCreditMinor:'100'}
 ]);
 assert.equal(r.profitLoss.netMinor,'-50');assert.equal(r.balanceSheet.assetsMinor,'-50');
 assert.equal(r.balanceSheet.unclosedLifetimeProfitMinor,'-50');
});
test('different report window uses cumulative BS but period-specific profit',()=>{
 const r=projectPostedJournalAccounts([
  {accountId:'asset',accountCode:'A',accountName:'A',accountKind:'ASSET',debitMinor:'200',creditMinor:'0',periodDebitMinor:'0',periodCreditMinor:'0'},
  {accountId:'revenue',accountCode:'R',accountName:'R',accountKind:'REVENUE',debitMinor:'0',creditMinor:'200',periodDebitMinor:'0',periodCreditMinor:'0'}
 ]);
 assert.equal(r.profitLoss.netMinor,'0');
 assert.equal(r.balanceSheet.unclosedLifetimeProfitMinor,'200');
 assert.equal(r.trialBalance.periodDebitMinor,'0');
});
test('fail-closed invalid rows, incomplete accounts, unbalanced/overrun',()=>{
 assert.throws(()=>projectPostedJournalAccounts(rows.slice(0,2)),/ASSET_EQUATION|UNBALANCED/);
 assert.throws(()=>projectPostedJournalAccounts([...rows,rows[0]]),/SOURCE_INVALID/);
 assert.throws(()=>projectPostedJournalAccounts([{...rows[0],periodDebitMinor:'999999999999999999'}]),/PERIOD_EXCEEDS/);
 assert.throws(()=>projectPostedJournalAccounts([{...rows[0],accountKind:'MYSTERY'}]),/SOURCE_INVALID/);
 assert.throws(()=>projectPostedJournalAccounts(Array.from({length:501},(_,i)=>({
  accountId:'acct'+i,accountCode:'A',accountName:'A',accountKind:'ASSET',debitMinor:'0',
  creditMinor:'0',periodDebitMinor:'0',periodCreditMinor:'0'
 }))),/CAPACITY/);
});
