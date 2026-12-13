import {z} from 'zod';
import {hrEmployeeUuid,hrBaseSalaryMinor} from './employee-schema.js';
export const payrollPeriod=z.string().regex(/^(?:19\d{2}|[2-9]\d{3})-(?:0[1-9]|1[0-2])$/);
const identity={employeeId:hrEmployeeUuid,period:payrollPeriod};
const command={...identity,requestId:hrEmployeeUuid,expectedRevision:z.number().int().min(0).max(2147483646),reason:z.string().trim().min(1).max(300)};
export const payrollReadSchema=z.strictObject(identity);
export const payrollDeductionBreakdownSchema=z.strictObject({otherDeductionsMinor:hrBaseSalaryMinor,taxWithholdingMinor:hrBaseSalaryMinor,statutoryDeductionMinor:hrBaseSalaryMinor,advanceRecoveryMinor:hrBaseSalaryMinor,employerContributionMinor:hrBaseSalaryMinor.refine(n=>n>0).optional()});
export const payrollDraftSchema=z.strictObject({...command,baseSalaryMinor:hrBaseSalaryMinor,additionalEarningsMinor:hrBaseSalaryMinor,deductionsMinor:hrBaseSalaryMinor,deductionBreakdown:payrollDeductionBreakdownSchema.optional()}).refine(x=>!x.deductionBreakdown||[x.deductionBreakdown.otherDeductionsMinor,x.deductionBreakdown.taxWithholdingMinor,x.deductionBreakdown.statutoryDeductionMinor,x.deductionBreakdown.advanceRecoveryMinor].reduce((sum,n)=>sum+BigInt(n),0n)===BigInt(x.deductionsMinor),'Deduction breakdown must match total').refine(x=>x.deductionsMinor<=x.baseSalaryMinor+x.additionalEarningsMinor,'Deductions exceed gross');
export const payrollApproveSchema=z.strictObject(command).refine(x=>x.expectedRevision>0,'Draft required');
export const payrollCommissionPreviewSchema=z.strictObject({...identity,targetMinor:hrBaseSalaryMinor,rateBps:z.number().int().min(0).max(10000),basis:z.enum(['ABOVE_TARGET','ALL_ON_TARGET'])});
export const payrollCommissionApplySchema=payrollCommissionPreviewSchema.extend({draftId:hrEmployeeUuid,expectedRevision:z.number().int().min(1).max(2147483646),requestId:hrEmployeeUuid,previewDigest:z.string().regex(/^[0-9a-f]{64}$/),otherEarningsMinor:hrBaseSalaryMinor,reason:z.string().trim().min(8).max(300),confirmedAttribution:z.literal(true)});
export const payrollCorrectionSchema=z.strictObject({...command,approvedId:hrEmployeeUuid,confirmedUnlinked:z.literal(true),reason:z.string().trim().min(8).max(300)}).refine(x=>x.expectedRevision>0,'Approval required');
export const payrollHistorySchema=payrollReadSchema.extend({beforeRevision:z.coerce.number().int().min(1).max(2147483647).optional()});
export const payrollMonthSchema=z.strictObject({period:payrollPeriod,afterEmployeeId:hrEmployeeUuid.optional()});
export const payrollBatchSchema=z.discriminatedUnion('mode',[
 z.strictObject({mode:z.literal('DRAFT'),period:payrollPeriod,items:z.array(payrollDraftSchema).min(1).max(50)}),
 z.strictObject({mode:z.literal('APPROVE'),period:payrollPeriod,items:z.array(payrollApproveSchema).min(1).max(50)})
]).superRefine((v,ctx)=>{
 const employees=new Set<string>(),requests=new Set<string>();
 for(const item of v.items){if(item.period!==v.period||employees.has(item.employeeId.toLowerCase())||requests.has(item.requestId.toLowerCase()))ctx.addIssue({code:'custom',message:'One request per employee in selected month'});employees.add(item.employeeId.toLowerCase());requests.add(item.requestId.toLowerCase());}
});
