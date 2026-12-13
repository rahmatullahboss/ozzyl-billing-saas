import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {hrEmployeeCreateInputSchema,hrEmployeeUpdateInputSchema,type HrEmployeeMasterRecord} from './employee-schema.js';

type Actor={shopId:string; id:string; role:string; active:boolean};
function forbidden():never{ const e:any=new Error('FORBIDDEN'); e.statusCode=403; e.code='FORBIDDEN'; throw e; }
function notFound():never{ const e:any=new Error('EMPLOYEE_NOT_FOUND'); e.statusCode=404; e.code='EMPLOYEE_NOT_FOUND'; throw e; }

function mapRow(r:any):HrEmployeeMasterRecord{
  const rec:any = {
    id:String(r.id),
    shopId:String(r.shop_id),
    name:String(r.name),
    phone:String(r.phone),
    roleTitle:String(r.role_title),
    department:String(r.department),
    joinDate:String(r.join_date).slice(0,10),
    status:r.status,
  };
  if(r.user_id!=null) rec.userId=String(r.user_id);
  if(r.base_salary_minor!=null) rec.baseSalaryMinor=Number(r.base_salary_minor);
  return rec as HrEmployeeMasterRecord;
}

export async function createHrEmployee(actor:Actor,input:unknown):Promise<HrEmployeeMasterRecord>{
  if(actor.role!=='OWNER') forbidden();
  const data=hrEmployeeCreateInputSchema.parse({...((input as any)||{}), shopId:actor.shopId});
  return scopedTx(actor.shopId, async (tx:PoolClient)=>{
    const q=await tx.query(
      `INSERT INTO hr_employees(shop_id,user_id,name,phone,role_title,department,join_date,status,base_salary_minor)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id,shop_id,user_id,name,phone,role_title,department,join_date::text as join_date,status,base_salary_minor`,
      [actor.shopId,data.userId??null,data.name,data.phone,data.roleTitle,data.department,data.joinDate,data.status,data.baseSalaryMinor??null]
    );
    return mapRow(q.rows[0]);
  });
}

export async function listHrEmployees(shopId:string):Promise<HrEmployeeMasterRecord[]>{
  return scopedTx(shopId, async (tx:PoolClient)=>{
    const q=await tx.query(
      `SELECT id,shop_id,user_id,name,phone,role_title,department,join_date::text as join_date,status,base_salary_minor
         FROM hr_employees WHERE shop_id=$1 ORDER BY join_date DESC,id DESC LIMIT 500`,
      [shopId]
    );
    return q.rows.map(mapRow);
  }, {readOnly:true});
}

export async function updateHrEmployee(actor:Actor,employeeId:string,input:unknown):Promise<HrEmployeeMasterRecord>{
  if(actor.role!=='OWNER') forbidden();
  const patch=hrEmployeeUpdateInputSchema.parse(input);
  return scopedTx(actor.shopId, async (tx:PoolClient)=>{
    // Serialize employee eligibility changes with leave approvals. Normalize UUIDs
    // before hashing so equivalent textual IDs acquire the same advisory lock.
    await tx.query('SELECT pg_advisory_xact_lock(hashtext($1::uuid::text),hashtext($2::uuid::text))',[actor.shopId,employeeId]);
    const cur=await tx.query(`SELECT id,base_salary_minor FROM hr_employees WHERE shop_id=$1 AND id=$2 FOR UPDATE`,[actor.shopId,employeeId]);
    if(!cur.rows[0]) notFound();
    if(patch.expectedBaseSalaryMinor!==undefined){
      const old=cur.rows[0].base_salary_minor==null?null:Number(cur.rows[0].base_salary_minor);
      if(old!==patch.expectedBaseSalaryMinor)throw Object.assign(Error('SALARY_STALE_REVISION'),{statusCode:409,code:'SALARY_STALE_REVISION'});
    }
    const hasUserId = Object.prototype.hasOwnProperty.call(patch,'userId');
    const hasBase = Object.prototype.hasOwnProperty.call(patch,'baseSalaryMinor');
    const q=await tx.query(
      `UPDATE hr_employees SET
         user_id=CASE WHEN $3::boolean THEN $4::uuid ELSE user_id END,
         name=COALESCE($5::text,name),
         phone=COALESCE($6::text,phone),
         role_title=COALESCE($7::text,role_title),
         department=COALESCE($8::text,department),
         join_date=COALESCE($9::date,join_date),
         status=COALESCE($10::text,status),
         base_salary_minor=CASE WHEN $11::boolean THEN $12::bigint ELSE base_salary_minor END,
         updated_at=now()
       WHERE shop_id=$1 AND id=$2
       RETURNING id,shop_id,user_id,name,phone,role_title,department,join_date::text as join_date,status,base_salary_minor`,
      [actor.shopId,employeeId,
       hasUserId, patch.userId ?? null,
       patch.name ?? null,
       patch.phone ?? null,
       patch.roleTitle ?? null,
       patch.department ?? null,
       patch.joinDate ?? null,
       patch.status ?? null,
       hasBase, patch.baseSalaryMinor ?? null]
    );
    return mapRow(q.rows[0]);
  });
}
