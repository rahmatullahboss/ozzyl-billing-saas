/**
 * Frozen public types for Ozzyl Billing's shop-scoped Expense Management V1.
 * Agent 00 owns this contract. Agent 01 (Fastify) and Agent 02 (React)
 * may import it, but MUST NOT edit it independently.
 *
 * Monetary values are integer poisha (1 BDT = 100 poisha).
 * Expenses and payments are distinct events: incurred != paid.
 */
export const EXPENSE_PAYMENT_METHODS = ['CASH','MANUAL_MOBILE','MANUAL_BANK'] as const;
export type ExpensePaymentMethod = typeof EXPENSE_PAYMENT_METHODS[number];
export type ExpenseLifecycle = 'ACTIVE' | 'VOIDED';
export type ExpensePaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID';
export type ExpenseIsoDate = string; // YYYY-MM-DD, validated on Fastify

export interface ExpenseCategoryDto {
  id:string;
  name:string;
  active:boolean;
  createdAt:string;
}

export interface ExpenseDto {
  id:string;
  categoryId:string;
  categoryName:string;
  title:string;
  paidTo:string | null;
  note:string | null;
  amountMinor:number;
  paidMinor:number;
  dueMinor:number;
  paymentStatus:ExpensePaymentStatus;
  spentOn:ExpenseIsoDate;
  status:ExpenseLifecycle;
  createdByUserId:string;
  createdByName:string;
  createdAt:string;
  updatedAt:string;
  voidedAt:string | null;
  voidReason:string | null;
}

export interface ExpensePaymentDto {
  id:string;
  expenseId:string;
  amountMinor:number;
  method:ExpensePaymentMethod;
  reference:string | null;
  paidOn:ExpenseIsoDate;
  recordedByUserId:string;
  recordedByName:string;
  createdAt:string;
}

export interface ExpenseAuditDto {
  id:string;
  actorUserId:string;
  action:string;
  reason:string | null;
  detail:Record<string,unknown>;
  createdAt:string;
}

export interface ExpenseDetailResponse {
  expense:ExpenseDto;
  payments:ExpensePaymentDto[];
  audit:ExpenseAuditDto[];
}

export interface ExpenseCategoryListResponse {
  categories:ExpenseCategoryDto[];
}

export interface ExpenseListResponse {
  items:ExpenseDto[];
  page:number;
  limit:number;
  total:number;
  hasNext:boolean;
}

/** Server receives only integer poisha. Client must convert taka with existing money helper. */
export interface ExpenseInitialPaymentInput {
  amountMinor:number;
  method:ExpensePaymentMethod;
  paidOn:ExpenseIsoDate;
  reference?:string | null;
}

export interface CreateExpenseInput {
  categoryId:string;
  title:string;
  paidTo?:string | null;
  note?:string | null;
  amountMinor:number;
  spentOn:ExpenseIsoDate;
  initialPayment?:ExpenseInitialPaymentInput | null;
}

export interface CreateExpenseResponse extends ExpenseDetailResponse {
  replayed?:boolean;
}

export type RecordExpensePaymentInput = ExpenseInitialPaymentInput;
export interface RecordExpensePaymentResponse extends ExpenseDetailResponse {
  replayed?:boolean;
}

/** Metadata-only correction; never edits amount, spent date or recorded payments. */
export interface UpdateExpenseMetadataInput {
  title:string;
  paidTo?:string | null;
  note?:string | null;
  categoryId:string;
  reason:string;
}

export interface VoidUnpaidExpenseInput {
  reason:string;
}

export interface ExpenseReportRow {
  key:string;
  count:number;
  incurredMinor:number;
}

export interface ExpensePaymentMethodRow {
  method:ExpensePaymentMethod;
  paidMinor:number;
  count:number;
}

export interface ExpenseDailyRow {
  date:ExpenseIsoDate;
  incurredMinor:number;
  paidMinor:number;
}

export interface ExpenseReportResponse {
  from:ExpenseIsoDate;
  to:ExpenseIsoDate;
  generatedAt:string;
  incurredMinor:number; // expenses with spentOn in range
  paidMinor:number; // payments with paidOn in range, including older expenses
  outstandingOnPeriodExpensesMinor:number; // remaining due on in-range expenses, as of now
  outstandingAllTimeMinor:number; // remaining due on all active shop expenses, as of now
  expenseCount:number;
  byCategory:ExpenseReportRow[];
  byPaymentMethod:ExpensePaymentMethodRow[];
  daily:ExpenseDailyRow[];
}

/** Routes are registered by Agent 00 in the existing authenticated Fastify app. */
export const EXPENSE_PATH_SEGMENTS = {
  categories:'expense-categories',
  expenses:'expenses',
  reports:'expense-reports'
} as const;
