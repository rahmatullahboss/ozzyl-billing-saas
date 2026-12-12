import {z} from 'zod';
import {hrEmployeeUuid, hrEmployeeDate} from './employee-schema.js';

export const HR_ATTENDANCE_STATUSES = ['PRESENT','ABSENT','LATE','LEAVE'] as const;
export type HrAttendanceStatus = (typeof HR_ATTENDANCE_STATUSES)[number];

export const hrAttendanceCreateSchema = z.strictObject({
  shopId: hrEmployeeUuid,
  employeeId: hrEmployeeUuid,
  attendanceDate: hrEmployeeDate,
  status: z.enum(HR_ATTENDANCE_STATUSES),
  note: z.string().trim().min(1).max(200).optional(),
});
export type HrAttendanceCreateInput = z.infer<typeof hrAttendanceCreateSchema>;
