import {z} from 'zod';
import {expenseUuid,expenseDate,expensePaymentInput,MAX_EXPENSE_MINOR} from '../expense-schema.js';
const common={payrollId:expenseUuid,requestId:expenseUuid,reviewReason:z.string().trim().min(8).max(300),deductionTreatment:z.enum(['NONE','NON_PAYABLE_REDUCTION'])};
export const payrollExpenseRead=z.strictObject({payrollId:expenseUuid});
export const payrollExpenseLink=z.discriminatedUnion('mode',[
 z.strictObject({...common,mode:z.literal('CREATE'),categoryId:expenseUuid,spentOn:expenseDate,confirmedNoExistingExpense:z.literal(true)}),
 z.strictObject({...common,mode:z.literal('LINK_EXISTING'),expenseId:expenseUuid,confirmedExistingExpense:z.literal(true)})
]);
export const payrollExpensePayment=z.strictObject({payrollId:expenseUuid,requestId:expenseUuid,expectedPaidMinor:z.number().int().safe().min(0).max(MAX_EXPENSE_MINOR),payment:expensePaymentInput,confirmedExternalPayment:z.literal(true)});
