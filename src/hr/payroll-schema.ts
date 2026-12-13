import {z} from 'zod';
import {hrEmployeeUuid,hrBaseSalaryMinor} from './employee-schema.js';
const period=z.string().regex(/^(?:19\d{2}|[2-9]\d{3})-(?:0[1-9]|1[0-2])$/);
const identity={employeeId:hrEmployeeUuid,period};
const command={...identity,requestId:hrEmployeeUuid,expectedRevision:z.number().int().min(0).max(2147483646),reason:z.string().trim().min(1).max(300)};
export const payrollReadSchema=z.strictObject(identity);
export const payrollDraftSchema=z.strictObject({...command,baseSalaryMinor:hrBaseSalaryMinor,additionalEarningsMinor:hrBaseSalaryMinor,deductionsMinor:hrBaseSalaryMinor}).refine(x=>x.deductionsMinor<=x.baseSalaryMinor+x.additionalEarningsMinor,'Deductions exceed gross');
export const payrollApproveSchema=z.strictObject(command).refine(x=>x.expectedRevision>0,'Draft required');
