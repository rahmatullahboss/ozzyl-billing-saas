import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {scopedHrLeaveDecisionTx} from './leave-decision-writer.js';
import {hrLeaveCreateSchema} from './leave-schema.js';
import {planLeaveDecision} from '../../shared/hr-leave-decision.js';

type Actor={shopId:string; id:string; role:string};
type DecisionActor=Actor&{sessionTokenHash:string};
function forbidden():never{ const e:any=new Error('FORBIDDEN'); e.statusCode=403; e.code='FORBIDDEN'; throw e; }
function notFound():never{ const e:any=new Error('LEAVE_NOT_FOUND'); e.statusCode=404; e.code='LEAVE_NOT_FOUND'; throw e; }

function conflict(code:string):never{ const e:any=new Error(code); e.statusCode=409; e.code=code; throw e; }

export type HrLeaveRecord={id:string;shopId:string;employeeId:string;fromDate:string;toDate:string;leaveType:string;status:string;reason:string|null};
const mapRow=(r:any):HrLeaveRecord=>({id:String(r.id),shopId:String(r.shop_id),employeeId:String(r.employee_id),fromDate:String(r.from_date).slice(0,10),toDate:String(r.to_date).slice(0,10),leaveType:String(r.leave_type),status:String(r.status),reason:r.reason==null?null:String(r.reason)});

export async function createHrLeaveRequest(actor:Actor,input:unknown):Promise<HrLeaveRecord>{
  if(actor.role!=='OWNER') forbidden();
  const data=hrLeaveCreateSchema.parse({...((input as any)||{}), shopId:actor.shopId});
  return scopedTx(actor.shopId, async (tx:PoolClient)=>{
    const employee=await tx.query(`SELECT status,join_date::text AS join_date FROM hr_employees WHERE shop_id=$1 AND id=$2 FOR SHARE`,[actor.shopId,data.employeeId]);
    if(!employee.rows[0]) notFound();
    if(employee.rows[0].status!=='active'||data.fromDate<String(employee.rows[0].join_date)) conflict('LEAVE_EMPLOYEE_INELIGIBLE');
    const q=await tx.query(
      `INSERT INTO hr_leave_requests(shop_id,employee_id,from_date,to_date,leave_type,status,reason)
       VALUES($1,$2,$3::date,$4::date,$5,'PENDING',$6)
       RETURNING id,shop_id,employee_id,from_date::text,to_date::text,leave_type,status,reason`,
      [actor.shopId,data.employeeId,data.fromDate,data.toDate,data.leaveType,data.reason??null]
    );
    return mapRow(q.rows[0]);
  });
}

export async function listHrLeaveRequests(shopId:string):Promise<HrLeaveRecord[]>{
  return scopedTx(shopId, async (tx:PoolClient)=>{
    const q=await tx.query(`SELECT id,shop_id,employee_id,from_date::text,to_date::text,leave_type,status,reason FROM hr_leave_requests WHERE shop_id=$1 ORDER BY from_date DESC,id DESC LIMIT 500`,[shopId]);
    return q.rows.map(mapRow);
  }, {readOnly:true});
}

export async function decideHrLeaveRequest(actor:DecisionActor,leaveId:string,status:'APPROVED'|'REJECTED'|'CANCELLED'):Promise<HrLeaveRecord>{
  if(actor.role!=='OWNER') forbidden();
  return scopedHrLeaveDecisionTx(actor, async (tx:PoolClient)=>{
    // A shared shop+employee advisory lock serializes approvals without
    // granting the decision-only writer mutation privileges over HR employees.
    const target=await tx.query(`SELECT employee_id FROM hr_leave_requests WHERE shop_id=$1 AND id=$2`,[actor.shopId,leaveId]);
    if(!target.rows[0]) notFound();
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1::uuid::text),hashtext($2::uuid::text))',
      [actor.shopId,target.rows[0].employee_id]);
    const exists=await tx.query(
      'SELECT id,status,join_date::text AS join_date FROM hr_employees WHERE shop_id=$1 AND id=$2',
      [actor.shopId,target.rows[0].employee_id]
    );
    if(!exists.rows[0]) notFound();
    const cur=await tx.query(
      `SELECT id,shop_id,employee_id,from_date::text,to_date::text,leave_type,status,reason
         FROM hr_leave_requests WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[actor.shopId,leaveId]
    );
    if(!cur.rows[0]) notFound();
    const decision=planLeaveDecision(cur.rows[0].status,status);
    if(decision==='CONFLICT') conflict('LEAVE_DECISION_FINAL');
    if(decision==='REPLAY') return mapRow(cur.rows[0]);
    if(status==='APPROVED'){
      // A pending request may outlive the employee's active status or a corrected
      // join date. Do not apply a new approval against stale eligibility.
      if(exists.rows[0].status!=='active'||String(cur.rows[0].from_date)<String(exists.rows[0].join_date))
        conflict('LEAVE_EMPLOYEE_INELIGIBLE');
      const overlap=await tx.query(
        `SELECT id FROM hr_leave_requests
         WHERE shop_id=$1 AND employee_id=$2 AND id<>$3
           AND status='APPROVED' AND from_date <= $4::date
           AND to_date >= $5::date LIMIT 1`,
        [actor.shopId,cur.rows[0].employee_id,leaveId,cur.rows[0].to_date,cur.rows[0].from_date]
      );
      if(overlap.rows[0]) conflict('LEAVE_APPROVAL_OVERLAP');
    }
    const q=await tx.query(
      `UPDATE hr_leave_requests SET status=$3, decided_by=$4, decided_at=now(), updated_at=now() WHERE shop_id=$1 AND id=$2
       RETURNING id,shop_id,employee_id,from_date::text,to_date::text,leave_type,status,reason`,
      [actor.shopId,leaveId,status,actor.id]
    );
    return mapRow(q.rows[0]);
  });
}
