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
