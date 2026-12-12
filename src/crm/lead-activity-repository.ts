import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {crmLeadActivityCreateSchema} from './lead-activity-schema.js';

type Actor={shopId:string; id:string; role:string};
function forbidden():never{ const e:any=new Error('FORBIDDEN'); e.statusCode=403; e.code='FORBIDDEN'; throw e; }

export type CrmLeadActivity={id:string;shopId:string;leadId:string;activityType:string;body:string;happenedAt:string};

function mapRow(r:any):CrmLeadActivity{
  return {id:String(r.id),shopId:String(r.shop_id),leadId:String(r.lead_id),activityType:String(r.activity_type),body:String(r.body),happenedAt:new Date(r.happened_at).toISOString()};
}

export async function createCrmLeadActivity(actor:Actor,input:unknown):Promise<CrmLeadActivity>{
  if(actor.role!=='OWNER') forbidden();
  const data=crmLeadActivityCreateSchema.parse({...(input as any), shopId:actor.shopId});
  return scopedTx(actor.shopId, async (tx:PoolClient)=>{
    const q=await tx.query(
      `INSERT INTO crm_lead_activities(shop_id,lead_id,activity_type,body,happened_at,created_by)
       VALUES($1,$2,$3,$4,COALESCE($5::timestamptz,now()),$6)
       RETURNING id,shop_id,lead_id,activity_type,body,happened_at`,
      [actor.shopId,data.leadId,data.activityType,data.body,data.happenedAt??null,actor.id]
    );
    return mapRow(q.rows[0]);
  });
}

export async function listCrmLeadActivities(shopId:string,leadId:string):Promise<CrmLeadActivity[]>{
  return scopedTx(shopId, async (tx:PoolClient)=>{
    const q=await tx.query(`SELECT id,shop_id,lead_id,activity_type,body,happened_at FROM crm_lead_activities WHERE shop_id=$1 AND lead_id=$2 ORDER BY happened_at DESC,id DESC LIMIT 500`,[shopId,leadId]);
    return q.rows.map(mapRow);
  }, {readOnly:true});
}
