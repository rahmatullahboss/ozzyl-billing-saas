import {z} from 'zod';
import {hrEmployeeUuid, hrEmployeeDate} from './employee-schema.js';
export const HR_LEAVE_TYPES = ['CASUAL','SICK','UNPAID','OTHER'] as const;
export const HR_LEAVE_STATUSES = ['PENDING','APPROVED','REJECTED','CANCELLED'] as const;
export const hrLeaveCreateSchema = z.strictObject({
  shopId: hrEmployeeUuid,
  employeeId: hrEmployeeUuid,
  fromDate: hrEmployeeDate,
  toDate: hrEmployeeDate,
  leaveType: z.enum(HR_LEAVE_TYPES),
  reason: z.string().trim().min(1).max(300).optional(),
}).refine(v=>v.toDate>=v.fromDate,'toDate must be >= fromDate');
export type HrLeaveCreateInput = z.infer<typeof hrLeaveCreateSchema>;
