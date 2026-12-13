/** Owner-only hypothetical payroll calculation. Does not create a payable, payslip, payment or journal. */
export const MAX_PAYROLL_COMPONENT_MINOR = 1_000_000_000_000;
export type PayrollPreviewInput = Readonly<{
  period: string;
  baseSalaryMinor: number | undefined;
  additionalEarningsMinor: number;
  deductionsMinor: number;
}>;
export type PayrollPreview = Readonly<{
  period: string;
  baseSalaryMinor: number;
  additionalEarningsMinor: number;
  grossMinor: number;
  deductionsMinor: number;
  estimatedNetMinor: number;
  postingAllowed: false;
  glCertified: false;
}>;
export function parsePayrollMinor(text: string): number {
  // Explicit integer minor units; blank input is not silently zero.
  if (!/^\d{1,13}$/.test(text)) throw new RangeError('INVALID_PAYROLL_AMOUNT');
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value > MAX_PAYROLL_COMPONENT_MINOR) throw new RangeError('INVALID_PAYROLL_AMOUNT');
  return value;
}
/** Convert user-entered BDT to integer minor units without floating-point rounding. */
export function parsePayrollTaka(text:string):number{
 if(!/^\d{1,11}(?:\.\d{1,2})?$/.test(text))throw RangeError('INVALID_PAYROLL_AMOUNT');
 const [whole,fraction='']=text.split('.');
 const value=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
 if(value>BigInt(MAX_PAYROLL_COMPONENT_MINOR))throw RangeError('INVALID_PAYROLL_AMOUNT');
 return Number(value);
}
export function formatPayrollTaka(minor:number):string{
 if(!Number.isSafeInteger(minor)||minor<0)throw RangeError('INVALID_PAYROLL_AMOUNT');
 const n=BigInt(minor);
 return (n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0');
}
export function buildPayrollPreview(input: PayrollPreviewInput): PayrollPreview {
  const {period, baseSalaryMinor: base, additionalEarningsMinor: earnings, deductionsMinor: deductions} = input;
  if (typeof period !== 'string' || !/^(?:19\d{2}|[2-9]\d{3})-(?:0[1-9]|1[0-2])$/.test(period))
    throw new RangeError('INVALID_PAYROLL_PERIOD');
  if (base === undefined) throw new RangeError('BASE_SALARY_NOT_CONFIGURED');
  for (const amount of [base, earnings, deductions]) {
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_PAYROLL_COMPONENT_MINOR)
      throw new RangeError('INVALID_PAYROLL_AMOUNT');
  }
  const gross = BigInt(base) + BigInt(earnings);
  if (BigInt(deductions) > gross) throw new RangeError('DEDUCTIONS_EXCEED_GROSS');
  return {period, baseSalaryMinor: base, additionalEarningsMinor: earnings,
    grossMinor: Number(gross), deductionsMinor: deductions, estimatedNetMinor: Number(gross - BigInt(deductions)),
    postingAllowed: false, glCertified: false};
}

/** Manual estimates only. No rate inference, legal certification, advance balance validation,
 * remittance, approval, persistence or ledger posting. All values are integer minor units. */
export type ClassifiedPayrollInput = Omit<PayrollPreviewInput,'deductionsMinor'> & Readonly<{
  otherDeductionsMinor:number;
  taxWithholdingMinor:number;
  statutoryDeductionMinor:number;
  advanceRecoveryMinor:number;
  employerContributionMinor?:number;
}>;
export function buildClassifiedPayrollPreview(input:ClassifiedPayrollInput) {
  const {otherDeductionsMinor,taxWithholdingMinor,statutoryDeductionMinor,advanceRecoveryMinor}=input;
  const employer=input.employerContributionMinor??0;
  if(!Number.isSafeInteger(employer)||employer<0||employer>MAX_PAYROLL_COMPONENT_MINOR||input.employerContributionMinor===0)throw new RangeError('INVALID_EMPLOYER_CONTRIBUTION');
  const components=[otherDeductionsMinor,taxWithholdingMinor,statutoryDeductionMinor,advanceRecoveryMinor];
  for(const amount of components){
    if(!Number.isSafeInteger(amount)||amount<0||amount>MAX_PAYROLL_COMPONENT_MINOR)
      throw new RangeError('INVALID_PAYROLL_AMOUNT');
  }
  const total=components.reduce((sum,amount)=>sum+BigInt(amount),0n);
  if(total>BigInt(MAX_PAYROLL_COMPONENT_MINOR)) throw new RangeError('INVALID_PAYROLL_AMOUNT');
  const preview=buildPayrollPreview({period:input.period,baseSalaryMinor:input.baseSalaryMinor,
    additionalEarningsMinor:input.additionalEarningsMinor,deductionsMinor:Number(total)});
  return {...preview,otherDeductionsMinor,taxWithholdingMinor,statutoryDeductionMinor,advanceRecoveryMinor,
    ...(employer>0?{employerContributionMinor:employer}:{}),employerCostMinor:preview.grossMinor-otherDeductionsMinor+employer,
    statutoryCertified:false as const,advanceBalanceVerified:false as const};
}

export type PayrollDeductionBreakdown=Pick<ClassifiedPayrollInput,'otherDeductionsMinor'|'taxWithholdingMinor'|'statutoryDeductionMinor'|'advanceRecoveryMinor'|'employerContributionMinor'>;
export const payrollDeductionKeys=['otherDeductionsMinor','taxWithholdingMinor','statutoryDeductionMinor','advanceRecoveryMinor'] as const;
export function samePayrollDeductionBreakdown(a:PayrollDeductionBreakdown|null|undefined,b:PayrollDeductionBreakdown|null|undefined):boolean{
 if(a==null||b==null)return a==null&&b==null;
 return payrollDeductionKeys.every(k=>a[k]===b[k])&&a.employerContributionMinor===b.employerContributionMinor;
}
export function hasPayrollLiabilityDeduction(d:PayrollDeductionBreakdown|null|undefined):boolean{
 return !!d&&(d.taxWithholdingMinor>0||d.statutoryDeductionMinor>0||d.advanceRecoveryMinor>0||(d.employerContributionMinor??0)>0);
}
