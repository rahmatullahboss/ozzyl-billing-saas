import {z} from 'zod';
import {hrEmployeeUuid} from './employee-schema.js';
import {validateLeaveQuotas} from '../../shared/hr-leave-entitlement.js';
const year=z.number().int().min(1900).max(9999);
const quota=z.number().int().min(0).max(366).nullable();
export const entitlementReadSchema=z.strictObject({employeeId:hrEmployeeUuid,year:z.coerce.number().int().min(1900).max(9999)});
export const entitlementWriteSchema=z.strictObject({
 employeeId:hrEmployeeUuid,year,expectedRevision:z.number().int().min(0).max(2147483646),requestId:hrEmployeeUuid,
 quotas:z.strictObject({CASUAL:quota,SICK:quota,UNPAID:quota,OTHER:quota}),
 reason:z.string().trim().min(1).max(300)
}).refine(v=>{try{validateLeaveQuotas(v.year,v.quotas);return true;}catch{return false;}},'Invalid calendar-year entitlement');
