import {z} from 'zod';
import {EXPENSE_PAYMENT_METHODS} from '../shared/expense-contract.js';

export const MAX_EXPENSE_MINOR = 1_000_000_000_000;
export const expenseUuid = z.string().uuid();
export const expenseDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid ISO date').refine(value => {
  const [year, month, day] = value.split('-').map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day) ||
      year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  return new Date(Date.UTC(year,month-1,day)).toISOString().slice(0,10) === value;
}, 'Invalid calendar date');
export const expenseMoney = z.number().int().safe().min(1).max(MAX_EXPENSE_MINOR);
const optionalText = (max:number) => z.string().trim().max(max).nullable().optional().transform(x => x || null);
export const expenseCategoryInput = z.strictObject({name:z.string().trim().min(1).max(80)});
export const expenseCategoryUpdate = z.strictObject({
  name:z.string().trim().min(1).max(80).optional(),
  active:z.boolean().optional()
}).refine(x => x.name !== undefined || x.active !== undefined, 'No changes');
export const expensePaymentInput = z.strictObject({
  amountMinor:expenseMoney,
  method:z.enum(EXPENSE_PAYMENT_METHODS),
  paidOn:expenseDate,
  reference:optionalText(160)
});
export const expenseCreateInput = z.strictObject({
  categoryId:expenseUuid,
  title:z.string().trim().min(1).max(160),
  paidTo:optionalText(160),
  note:optionalText(500),
  amountMinor:expenseMoney,
  spentOn:expenseDate,
  initialPayment:expensePaymentInput.nullable().optional()
}).refine(x => !x.initialPayment || x.initialPayment.amountMinor <= x.amountMinor, 'Payment exceeds amount');
export const expenseMetadataInput = z.strictObject({
  categoryId:expenseUuid,
  title:z.string().trim().min(1).max(160),
  paidTo:optionalText(160),
  note:optionalText(500),
  reason:z.string().trim().min(8).max(300)
});
export const expenseVoidInput = z.strictObject({reason:z.string().trim().min(8).max(300)});
const filteredDate = expenseDate.optional();
export const expenseListQuery = z.strictObject({
  from:filteredDate,
  to:filteredDate,
  q:z.string().trim().max(100).optional(),
  categoryId:expenseUuid.optional(),
  paymentStatus:z.enum(['UNPAID','PARTIAL','PAID']).optional(),
  status:z.enum(['ACTIVE','VOIDED']).optional(),
  page:z.coerce.number().int().min(1).max(100_000).default(1),
  limit:z.coerce.number().int().min(1).max(100).default(25)
});
export const expenseReportQuery = z.strictObject({from:expenseDate,to:expenseDate});
export function validateExpenseRange(from?:string,to?:string) {
  if (!from || !to) return;
  const begin=Date.parse(from+'T00:00:00Z'),end=Date.parse(to+'T00:00:00Z');
  if (end < begin || end-begin > 365*86_400_000) {
    throw new ExpenseValidationError('INVALID_RANGE','সর্বোচ্চ ৩৬৬ দিনের সঠিক তারিখ দিন');
  }
}
export class ExpenseValidationError extends Error {
  readonly statusCode=422;
  readonly code:string;
  constructor(code:string,message:string){super(message);this.code=code;}
}
