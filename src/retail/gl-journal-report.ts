/** GL-06A: exact read-only projection of already posted immutable journals.
 * Operational cash, sales and source events NOT present in GL entries remain
 * explicitly outside the output. Not a certified general ledger.
 */
export type JournalAccountRow={
 accountId:string;accountCode:string;accountName:string;accountKind:string;
 debitMinor:string;creditMinor:string;periodDebitMinor:string;periodCreditMinor:string
};
const nonnegative=(x:unknown):x is string=>typeof x==='string'&&/^(0|[1-9][0-9]*)$/.test(x);
const abs=(x:bigint)=>x<0n?-x:x;
export function projectPostedJournalAccounts(rows:readonly JournalAccountRow[]){
 if(rows.length>500)throw Error('GL_REPORT_ACCOUNT_CAPACITY');
 const ids=new Set<string>();
 let debit=0n,credit=0n,periodDebit=0n,periodCredit=0n;
 let revenuePeriod=0n,expensePeriod=0n,revenueAll=0n,expenseAll=0n;
 let assets=0n,liabilities=0n,equity=0n;
 const accounts=rows.map(r=>{
  if(!r.accountId||ids.has(r.accountId)||!['ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE'].includes(r.accountKind)||
    ![r.debitMinor,r.creditMinor,r.periodDebitMinor,r.periodCreditMinor].every(nonnegative))
   throw Error('GL_REPORT_SOURCE_INVALID');
  ids.add(r.accountId);
  const d=BigInt(r.debitMinor),c=BigInt(r.creditMinor);
  const pd=BigInt(r.periodDebitMinor),pc=BigInt(r.periodCreditMinor);
  if(pd>d||pc>c)throw Error('GL_REPORT_PERIOD_EXCEEDS_LIFETIME');
  debit+=d;credit+=c;periodDebit+=pd;periodCredit+=pc;
  const lifetime=d-c;
  const period=pd-pc;
  if(r.accountKind==='ASSET')assets+=lifetime;
  if(r.accountKind==='LIABILITY')liabilities-=lifetime;
  if(r.accountKind==='EQUITY')equity-=lifetime;
  if(r.accountKind==='REVENUE'){revenueAll-=lifetime;revenuePeriod-=period;}
  if(r.accountKind==='EXPENSE'){expenseAll+=lifetime;expensePeriod+=period;}
  return {...r,balanceMinor:lifetime.toString(),periodNetMinor:period.toString(),
   trialDebitMinor:(lifetime>0n?lifetime:0n).toString(),
   trialCreditMinor:(lifetime<0n?-lifetime:0n).toString()};
 });
 const debitTrial=accounts.reduce((v,r)=>v+BigInt(r.trialDebitMinor),0n);
 const creditTrial=accounts.reduce((v,r)=>v+BigInt(r.trialCreditMinor),0n);
 if(debit!==credit||periodDebit!==periodCredit||debitTrial!==creditTrial)
   throw Error('GL_REPORT_UNBALANCED_JOURNAL');
 const periodProfit=revenuePeriod-expensePeriod;
 const lifetimeProfit=revenueAll-expenseAll;
 const difference=assets-liabilities-equity-lifetimeProfit;
 if(difference!==0n)throw Error('GL_REPORT_ASSET_EQUATION_FAILED');
 return {
  accountCount:accounts.length,
  trialBalance:{accounts,debitMinor:debitTrial.toString(),creditMinor:creditTrial.toString(),
   periodDebitMinor:periodDebit.toString(),periodCreditMinor:periodCredit.toString(),balanced:true as const},
  profitLoss:{revenueMinor:revenuePeriod.toString(),expenseMinor:expensePeriod.toString(),
   netMinor:periodProfit.toString()},
  balanceSheet:{assetsMinor:assets.toString(),liabilitiesMinor:liabilities.toString(),
   equityMinor:equity.toString(),unclosedLifetimeProfitMinor:lifetimeProfit.toString(),
   differenceMinor:difference.toString(),balances:true as const}
 };
}
