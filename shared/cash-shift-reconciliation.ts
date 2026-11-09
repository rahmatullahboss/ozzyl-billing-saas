/**
 * G03 Cash Shift arithmetic foundation ONLY.
 * The caller MUST establish drawer/session attribution for each source event
 * before passing it to this pure helper. This function never queries or writes
 * sales, refunds, expenses, cash, bank balances or payroll.
 */
const MAX_SAFE=BigInt(Number.MAX_SAFE_INTEGER);
function minor(value:string,name:string):bigint{
  if(typeof value!=='string'||!/^(?:0|[1-9][0-9]*)$/.test(value))
    throw new RangeError(name+' must be exact nonnegative integer poisha');
  const parsed=BigInt(value);
  if(parsed>MAX_SAFE)throw new RangeError(name+' exceeds safe minor-unit range');
  return parsed;
}
function bounded(n:bigint,field:string):string{
  if(n>MAX_SAFE||n< -MAX_SAFE)throw new RangeError(field+' exceeds safe range');
  return n.toString();
}
export type CashShiftEvidenceTotals={
  openingFloatMinor:string;
  attributedCashCollectedMinor:string;
  attributedCashRefundsMinor:string;
  attributedCashPaidOutMinor:string;
  recordedDrawerCashInMinor:string;
  countedCashMinor:string;
};
export type CashShiftReconciliation={
  expectedCashMinor:string;
  countedCashMinor:string;
  varianceMinor:string;
  result:'BALANCED'|'SHORT'|'OVER';
};
export function calculateCashShiftReconciliation(t:CashShiftEvidenceTotals):CashShiftReconciliation{
  const float=minor(t.openingFloatMinor,'openingFloatMinor');
  const sales=minor(t.attributedCashCollectedMinor,'attributedCashCollectedMinor');
  const refunds=minor(t.attributedCashRefundsMinor,'attributedCashRefundsMinor');
  const paidOut=minor(t.attributedCashPaidOutMinor,'attributedCashPaidOutMinor');
  const cashIn=minor(t.recordedDrawerCashInMinor,'recordedDrawerCashInMinor');
  const counted=minor(t.countedCashMinor,'countedCashMinor');
  const expected=float+sales+cashIn-refunds-paidOut;
  if(expected<0n)throw new RangeError('negative expected cash: source events require reconciliation');
  const diff=counted-expected;
  return {expectedCashMinor:bounded(expected,'expectedCashMinor'),
    countedCashMinor:counted.toString(),varianceMinor:bounded(diff,'varianceMinor'),
    result:diff===0n?'BALANCED':diff<0n?'SHORT':'OVER'};
}
