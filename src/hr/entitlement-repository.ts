import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {scopedHrEntitlementTx} from './entitlement-writer.js';
import {entitlementReadSchema,entitlementWriteSchema} from './entitlement-schema.js';
import {leaveBalance,type LeaveQuotas,type LeaveCounts} from '../../shared/hr-leave-entitlement.js';
type Actor={shopId:string;id:string;role:string;active:boolean;sessionTokenHash:string};
function fail(statusCode:number,code:string):never{throw Object.assign(new Error(code),{statusCode,code});}
async function requireOwner(tx:PoolClient,actor:Actor,write:boolean){
 if(actor.role!=='OWNER'||!actor.active||!/^[a-f0-9]{64}$/.test(actor.sessionTokenHash))fail(403,'ENTITLEMENT_OWNER_REQUIRED');
 const r=await tx.query(`SELECT 1 FROM public.sessions s JOIN public.users u ON u.id=s.user_id
 JOIN public.memberships m ON m.user_id=s.user_id JOIN public.shops sh ON sh.id=m.shop_id
 WHERE s.token_hash=$1 AND s.user_id=$2 AND s.expires_at>clock_timestamp() AND u.email_verified_at IS NOT NULL
 AND m.shop_id=$3 AND m.role='OWNER' AND m.active=true AND m.invite_revoked_at IS NULL
 AND (NOT $4::boolean OR (sh.subscription_disabled_at IS NULL AND (sh.subscription_mode='ONGOING' OR sh.active_until>clock_timestamp()))) LIMIT 1`,
 [actor.sessionTokenHash,actor.id,actor.shopId,write]);
 if(!r.rows[0])fail(403,'ENTITLEMENT_OWNER_REVOKED');
}
type Row={id:string;shop_id:string;employee_id:string;calendar_year:number;revision:number;request_id:string;casual_days:number|null;sick_days:number|null;unpaid_days:number|null;other_days:number|null;reason:string;actor_snapshot:string;created_at:Date};
const cols='id,shop_id,employee_id,calendar_year,revision,request_id,casual_days,sick_days,unpaid_days,other_days,reason,actor_snapshot,created_at';
function map(r:Row){return {id:r.id,shopId:r.shop_id,employeeId:r.employee_id,year:r.calendar_year,revision:r.revision,requestId:r.request_id,quotas:{CASUAL:r.casual_days,SICK:r.sick_days,UNPAID:r.unpaid_days,OTHER:r.other_days} as LeaveQuotas,reason:r.reason,actorId:r.actor_snapshot,createdAt:r.created_at};}
async function getEmployee(tx:PoolClient,actor:Actor,employeeId:string,year:number){
 const r=await tx.query('SELECT status,join_date::text AS join_date FROM public.hr_employees WHERE shop_id=$1 AND id=$2',[actor.shopId,employeeId]);
 if(!r.rows[0])fail(404,'EMPLOYEE_NOT_FOUND');
 if(String(r.rows[0].join_date)>String(year).padStart(4,'0')+'-12-31')fail(409,'ENTITLEMENT_BEFORE_JOIN');
 return r.rows[0];
}
async function current(tx:PoolClient,actor:Actor,employeeId:string,year:number){
 const r=await tx.query<Row>('SELECT '+cols+' FROM public.hr_leave_entitlement_revisions WHERE shop_id=$1 AND employee_id=$2 AND calendar_year=$3 ORDER BY revision DESC LIMIT 1',[actor.shopId,employeeId,year]);
 return r.rows[0]?map(r.rows[0]):null;
}
export async function readLeaveEntitlement(actor:Actor,input:unknown){
 const v=entitlementReadSchema.parse(input);
 return scopedTx(actor.shopId,async tx=>{
  await requireOwner(tx,actor,false);
  // Match quota and usage from the same database snapshot, without the 500-row UI cap.
  await getEmployee(tx,actor,v.employeeId,v.year);
  const r=await tx.query<Row & {used_casual:number;used_sick:number;used_unpaid:number;used_other:number;pending_count:number}>(`
   WITH policy AS (SELECT ${cols} FROM public.hr_leave_entitlement_revisions
     WHERE shop_id=$1 AND employee_id=$2 AND calendar_year=$3 ORDER BY revision DESC LIMIT 1),
   usage AS (SELECT
     COALESCE(sum(LEAST(to_date,make_date($3,12,31))-GREATEST(from_date,make_date($3,1,1))+1) FILTER(WHERE status='APPROVED' AND leave_type='CASUAL'),0)::int AS used_casual,
     COALESCE(sum(LEAST(to_date,make_date($3,12,31))-GREATEST(from_date,make_date($3,1,1))+1) FILTER(WHERE status='APPROVED' AND leave_type='SICK'),0)::int AS used_sick,
     COALESCE(sum(LEAST(to_date,make_date($3,12,31))-GREATEST(from_date,make_date($3,1,1))+1) FILTER(WHERE status='APPROVED' AND leave_type='UNPAID'),0)::int AS used_unpaid,
     COALESCE(sum(LEAST(to_date,make_date($3,12,31))-GREATEST(from_date,make_date($3,1,1))+1) FILTER(WHERE status='APPROVED' AND leave_type='OTHER'),0)::int AS used_other,
     count(*) FILTER(WHERE status='PENDING')::int AS pending_count
     FROM public.hr_leave_requests WHERE shop_id=$1 AND employee_id=$2 AND from_date<=make_date($3,12,31) AND to_date>=make_date($3,1,1))
   SELECT policy.*,usage.* FROM usage LEFT JOIN policy ON true`,[actor.shopId,v.employeeId,v.year]);
  const row=r.rows[0],policy=row.id?map(row):null;
  const used:LeaveCounts={CASUAL:row.used_casual,SICK:row.used_sick,UNPAID:row.used_unpaid,OTHER:row.used_other};
  return {shopId:actor.shopId,employeeId:v.employeeId,year:v.year,policy,balances:leaveBalance(v.year,policy?.quotas??null,used),pendingRequestCount:row.pending_count,basis:'CALENDAR_DAYS',postingAllowed:false};
 },{readOnly:true});
}
export async function saveLeaveEntitlement(actor:Actor,input:unknown){
 const v=entitlementWriteSchema.parse(input);
 return scopedHrEntitlementTx(actor,requireOwner,async tx=>{
  await tx.query('SELECT pg_advisory_xact_lock(hashtext($1::uuid::text),hashtext($2::uuid::text))',[actor.shopId,v.employeeId]);
  const e=await getEmployee(tx,actor,v.employeeId,v.year);
  const prior=await tx.query<Row>('SELECT '+cols+' FROM public.hr_leave_entitlement_revisions WHERE shop_id=$1 AND request_id=$2',[actor.shopId,v.requestId]);
  if(prior.rows[0]){
   const r=map(prior.rows[0]);
   if(r.employeeId!==v.employeeId||r.year!==v.year||r.revision!==v.expectedRevision+1||r.reason!==v.reason||r.actorId!==actor.id||
     (['CASUAL','SICK','UNPAID','OTHER'] as const).some(k=>r.quotas[k]!==v.quotas[k]))fail(409,'ENTITLEMENT_REQUEST_CONFLICT');
   return r;
  }
  if(e.status!=='active')fail(409,'EMPLOYEE_INACTIVE');
  const existing=await current(tx,actor,v.employeeId,v.year);
  if((existing?.revision??0)!==v.expectedRevision)fail(409,'ENTITLEMENT_STALE_REVISION');
  const q=v.quotas;
  const r=await tx.query<Row>('INSERT INTO public.hr_leave_entitlement_revisions(shop_id,employee_id,calendar_year,revision,request_id,casual_days,sick_days,unpaid_days,other_days,reason,actor_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING '+cols,
   [actor.shopId,v.employeeId,v.year,v.expectedRevision+1,v.requestId,q.CASUAL,q.SICK,q.UNPAID,q.OTHER,v.reason,actor.id]);
  return map(r.rows[0]);
 });
}
