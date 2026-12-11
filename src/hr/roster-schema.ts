import {z} from 'zod';
import {hrEmployeeUuid,hrEmployeeDate} from './employee-schema.js';
import {plannedShiftMinutes,type RosterShift} from '../../shared/hr-roster-contract.js';

const minute=z.number().int().min(0).max(1439);
const shiftSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('OFF'),startMinute:z.null(),endMinute:z.null(),endDayOffset:z.literal(0)}),
  z.strictObject({kind:z.literal('SHIFT'),startMinute:minute,endMinute:minute,endDayOffset:z.union([z.literal(0),z.literal(1)])}),
]).refine(value=>{try{plannedShiftMinutes(value as RosterShift);return true;}catch{return false;}},'Invalid shift duration');
export const rosterAssignmentSchema=z.strictObject({
  employeeId:hrEmployeeUuid, date:hrEmployeeDate,
  expectedRevision:z.number().int().min(0).max(2147483646),
  requestId:hrEmployeeUuid, shift:shiftSchema
});
export type RosterAssignment=z.infer<typeof rosterAssignmentSchema>;
export const rosterReadSchema=z.strictObject({from:hrEmployeeDate,to:hrEmployeeDate}).refine(
  v=>v.to>=v.from&&(Date.parse(v.to+'T00:00:00Z')-Date.parse(v.from+'T00:00:00Z'))/86400000<=30,
  'Select a maximum 31 calendar day window');
