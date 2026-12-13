import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {scopedHrRosterTx} from './roster-writer.js';
import {rosterAssignmentSchema,rosterReadSchema} from './roster-schema.js';
import {rosterIntervalsOverlap,type RosterShift} from '../../shared/hr-roster-contract.js';

type Actor={shopId:string;id:string;role:string;active:boolean;sessionTokenHash:string};
export type RosterRecord={id:string;shopId:string;employeeId:string;date:string;revision:number;requestId:string;shift:RosterShift};
function fail(statusCode:number,code:string):never{
  throw Object.assign(new Error(code),{statusCode,code});
}
const columns='id,shop_id,employee_id,roster_date::text AS roster_date,revision,request_id,kind,start_minute,end_minute,end_day_offset';
type RosterRow={id:string;shop_id:string;employee_id:string;roster_date:string;revision:number;request_id:string;kind:string;start_minute:number|null;end_minute:number|null;end_day_offset:number};
function map(row:RosterRow):RosterRecord{
  const shift: RosterShift = row.kind==='OFF'
    ?{kind:'OFF',startMinute:null,endMinute:null,endDayOffset:0}
    :{kind:'SHIFT',startMinute:row.start_minute!,endMinute:row.end_minute!,endDayOffset:row.end_day_offset as 0|1};
  return {id:row.id,shopId:row.shop_id,employeeId:row.employee_id,date:row.roster_date,revision:row.revision,requestId:row.request_id,shift};
}
function sameShift(a:RosterShift,b:RosterShift){
  return a.kind===b.kind&&a.startMinute===b.startMinute&&a.endMinute===b.endMinute&&a.endDayOffset===b.endDayOffset;
}
function checkOwner(actor:Actor){if(actor.role!=='OWNER'||actor.active!==true)fail(403,'ROSTER_OWNER_REQUIRED');}
/** Transaction-local authenticated owner verification, with active subscription required for writes.
 * This still does not substitute for a separately restricted DB INSERT authority.
 */
async function requireLiveRosterOwner(tx:PoolClient,actor:Actor,write:boolean):Promise<void>{
  if(typeof actor.sessionTokenHash!=='string'||!/^[0-9a-f]{64}$/.test(actor.sessionTokenHash))
    fail(401,'ROSTER_SESSION_REQUIRED');
  const proof=await tx.query(`
    SELECT 1 FROM public.sessions se
    JOIN public.users u ON u.id=se.user_id
    JOIN public.memberships m ON m.user_id=se.user_id
    JOIN public.shops sh ON sh.id=m.shop_id
    WHERE se.token_hash=$1 AND se.user_id=$2
      AND se.expires_at > clock_timestamp() AND u.email_verified_at IS NOT NULL
      AND m.shop_id=$3 AND m.role='OWNER' AND m.active=true
      AND m.invite_revoked_at IS NULL
      AND (NOT $4::boolean OR (sh.subscription_disabled_at IS NULL
        AND (sh.subscription_mode='ONGOING' OR sh.active_until > clock_timestamp())))
    LIMIT 1
  `,[actor.sessionTokenHash,actor.id,actor.shopId,write]);
  if(!proof.rows[0])fail(403,'ROSTER_OWNER_SESSION_OR_SUBSCRIPTION_REVOKED');
}
/** Candidate only: route admission requires separate live session/entitlement and DB writer-boundary review. */
export async function assignRoster(actor:Actor,input:unknown):Promise<RosterRecord>{
  checkOwner(actor);
  const v=rosterAssignmentSchema.parse(input);
  return scopedHrRosterTx(actor,requireLiveRosterOwner,async(tx:PoolClient)=>{
    // Same normalized employee lock as employee edits and leave decisions.
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1::uuid::text),hashtext($2::uuid::text))',[actor.shopId,v.employeeId]);
    const e=await tx.query('SELECT status,join_date::text AS join_date FROM public.hr_employees WHERE shop_id=$1 AND id=$2',[actor.shopId,v.employeeId]);
    if(!e.rows[0])fail(404,'ROSTER_EMPLOYEE_NOT_FOUND');
    const prior=await tx.query<RosterRow>('SELECT '+columns+' FROM public.hr_roster_revisions WHERE shop_id=$1 AND request_id=$2',[actor.shopId,v.requestId]);
    if(prior.rows[0]){
      const r=map(prior.rows[0]);
      if(r.employeeId!==v.employeeId||r.date!==v.date||r.revision!==v.expectedRevision+1||!sameShift(r.shift,v.shift))
        fail(409,'ROSTER_REQUEST_CONFLICT');
      return r;
    }
    if(e.rows[0].status!=='active'||v.date<String(e.rows[0].join_date))fail(409,'ROSTER_EMPLOYEE_INELIGIBLE');
    const latest=await tx.query<RosterRow>('SELECT DISTINCT ON (roster_date) '+columns+
      ' FROM public.hr_roster_revisions WHERE shop_id=$1 AND employee_id=$2 AND roster_date BETWEEN $3::date-1 AND $3::date+1 ORDER BY roster_date,revision DESC',
      [actor.shopId,v.employeeId,v.date]);
    const current=latest.rows.find(r=>r.roster_date===v.date);
    if((current?.revision??0)!==v.expectedRevision)fail(409,'ROSTER_STALE_REVISION');
    for(const row of latest.rows){
      if(row.roster_date===v.date)continue;
      const neighbor=map(row);
      if(rosterIntervalsOverlap({date:v.date,shift:v.shift},{date:neighbor.date,shift:neighbor.shift}))
        fail(409,'ROSTER_OVERLAP');
    }
    const inserted=await tx.query<RosterRow>('INSERT INTO public.hr_roster_revisions(shop_id,employee_id,roster_date,revision,request_id,kind,start_minute,end_minute,end_day_offset,created_by) VALUES($1,$2,$3::date,$4,$5,$6,$7,$8,$9,$10) RETURNING '+columns,
      [actor.shopId,v.employeeId,v.date,v.expectedRevision+1,v.requestId,v.shift.kind,v.shift.startMinute,v.shift.endMinute,v.shift.endDayOffset,actor.id]);
    return map(inserted.rows[0]);
  });
}
export async function listRoster(actor:Actor,input:unknown):Promise<{items:RosterRecord[];truncated:boolean}>{
  checkOwner(actor);
  const v=rosterReadSchema.parse(input);
  return scopedTx(actor.shopId,async(tx:PoolClient)=>{
    await requireLiveRosterOwner(tx,actor,false);
    const q=await tx.query<RosterRow>('SELECT DISTINCT ON (roster_date,employee_id) '+columns+
      ' FROM public.hr_roster_revisions WHERE shop_id=$1 AND roster_date BETWEEN $2::date AND $3::date ORDER BY roster_date,employee_id,revision DESC LIMIT 1001',
      [actor.shopId,v.from,v.to]);
    return {items:q.rows.slice(0,1000).map(map),truncated:q.rows.length>1000};
  },{readOnly:true});
}
