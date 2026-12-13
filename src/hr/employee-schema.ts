import {z} from 'zod';

export const HR_EMPLOYEE_STATUSES = ['active', 'inactive'] as const;
export type HrEmployeeStatus = (typeof HR_EMPLOYEE_STATUSES)[number];

export const MAX_HR_BASE_SALARY_MINOR = 1_000_000_000_000;

export const hrEmployeeUuid = z.string().uuid();

export const hrEmployeeDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid ISO date (YYYY-MM-DD)').refine(value => {
  const [yearText, monthText, dayText] = value.split('-');
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === value;
}, 'Invalid calendar date');

const hrTrimmedText = (max: number) => z.string().trim().min(1).max(max);

export const hrEmployeePhone = z.string().trim().min(6).max(20).regex(/^[+\d][\d\s\-()]{5,19}$/, 'Invalid phone number');

export const hrBaseSalaryMinor = z.number().int().safe().min(0).max(MAX_HR_BASE_SALARY_MINOR);

export const hrEmployeeMasterRecordSchema = z.strictObject({
  id: hrEmployeeUuid,
  shopId: hrEmployeeUuid,
  userId: hrEmployeeUuid.optional(),
  name: hrTrimmedText(160),
  phone: hrEmployeePhone,
  roleTitle: hrTrimmedText(120),
  department: hrTrimmedText(120),
  joinDate: hrEmployeeDate,
  status: z.enum(HR_EMPLOYEE_STATUSES),
  baseSalaryMinor: hrBaseSalaryMinor.optional(),
});

export type HrEmployeeMasterRecord = z.infer<typeof hrEmployeeMasterRecordSchema>;

export const hrEmployeeCreateInputSchema = z.strictObject({
  shopId: hrEmployeeUuid,
  userId: hrEmployeeUuid.optional(),
  name: hrTrimmedText(160),
  phone: hrEmployeePhone,
  roleTitle: hrTrimmedText(120),
  department: hrTrimmedText(120),
  joinDate: hrEmployeeDate,
  status: z.enum(HR_EMPLOYEE_STATUSES),
  baseSalaryMinor: hrBaseSalaryMinor.optional(),
});

export type HrEmployeeCreateInput = z.infer<typeof hrEmployeeCreateInputSchema>;

export const hrEmployeeUpdateInputSchema = z.strictObject({
  userId: hrEmployeeUuid.nullable().optional(),
  name: hrTrimmedText(160).optional(),
  phone: hrEmployeePhone.optional(),
  roleTitle: hrTrimmedText(120).optional(),
  department: hrTrimmedText(120).optional(),
  joinDate: hrEmployeeDate.optional(),
  status: z.enum(HR_EMPLOYEE_STATUSES).optional(),
  baseSalaryMinor: hrBaseSalaryMinor.nullable().optional(),
  expectedBaseSalaryMinor: hrBaseSalaryMinor.nullable().optional(),
}).refine(value => Object.entries(value).some(([k,v]) => k!=='expectedBaseSalaryMinor'&&v!==undefined), 'At least one field must be provided')
  .refine(value => value.expectedBaseSalaryMinor===undefined||value.baseSalaryMinor!==undefined,'Salary expectation requires a salary update');

export type HrEmployeeUpdateInput = z.infer<typeof hrEmployeeUpdateInputSchema>;

export function parseHrEmployeeCreateInput(input: unknown): HrEmployeeCreateInput {
  return hrEmployeeCreateInputSchema.parse(input);
}

export function parseHrEmployeeUpdateInput(input: unknown): HrEmployeeUpdateInput {
  return hrEmployeeUpdateInputSchema.parse(input);
}

export function parseHrEmployeeMasterRecord(input: unknown): HrEmployeeMasterRecord {
  return hrEmployeeMasterRecordSchema.parse(input);
}
