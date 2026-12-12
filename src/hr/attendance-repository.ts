import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {hrAttendanceCreateSchema} from './attendance-schema.js';

type Actor={shopId:string; id:string; role:string};
function forbidden():never{ const e:any=new Error('FORBIDDEN'); e.statusCode=403; e.code='FORBIDDEN'; throw e; }

export type HrAttendanceRecord={id:string;shopId:string;employeeId:string;attendanceDate:string;status:string;note:string|null};

function mapRow(r:any):HrAttendanceRecord{
  return {id:String(r.id),shopId:String(r.shop_id),employeeId:String(r.employee_id),attendanceDate:String(r.attendance_date).slice(0,10),status:String(r.status),note:r.note==null?null:String(r.note)};
}

export async function upsertHrAttendance(actor:Actor,input:unknown):Promise<HrAttendanceRecord>{
  if(actor.role!=='OWNER') forbidden();
  const data=hrAttendanceCreateSchema.parse({...((input as any)||{}), shopId:actor.shopId});
  return scopedTx(actor.shopId, async (tx:PoolClient)=>{
    const q=await tx.query(
      `INSERT INTO hr_attendance(shop_id,employee_id,attendance_date,status,note,created_by)
       VALUES($1,$2,$3::date,$4,$5,$6)
       ON CONFLICT (shop_id,employee_id,attendance_date)
       DO UPDATE SET status=EXCLUDED.status, note=EXCLUDED.note, updated_at=now()
       RETURNING id,shop_id,employee_id,attendance_date::text as attendance_date,status,note`,
      [actor.shopId,data.employeeId,data.attendanceDate,data.status,data.note??null,actor.id]
    );
    return mapRow(q.rows[0]);
  });
}

export async function listHrAttendance(shopId:string, fromDate:string, toDate:string):Promise<HrAttendanceRecord[]>{
  return scopedTx(shopId, async (tx:PoolClient)=>{
    const q=await tx.query(
      `SELECT id,shop_id,employee_id,attendance_date::text as attendance_date,status,note
         FROM hr_attendance WHERE shop_id=$1 AND attendance_date >= $2::date AND attendance_date <= $3::date
        ORDER BY attendance_date DESC, employee_id ASC LIMIT 1000`,
      [shopId,fromDate,toDate]
    );
    return q.rows.map(mapRow);
  }, {readOnly:true});
}
