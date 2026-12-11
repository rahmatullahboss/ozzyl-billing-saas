import type {PoolClient} from 'pg';
import {scopedTx} from '../db.js';
import {parseCrmLead, crmLeadName, crmLeadPhone, crmLeadSource, crmLeadStatus, crmLeadNote, type CrmLead} from './lead-schema.js';
import {z} from 'zod';

type Actor={shopId:string; id:string; role:string};
function forbidden():never{ const e:any=new Error('FORBIDDEN'); e.statusCode=403; e.code='FORBIDDEN'; throw e; }

const uuid = z.string().uuid();
const isoDatetime = z.string().trim().refine((v)=>{ if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)) return false; const t=Date.parse(v); return Number.isFinite(t); }, 'ISO datetime required');

const createInput = z.strictObject({
  shopId: uuid,
  customerId: uuid.optional(),
  name: crmLeadName,
  phone: crmLeadPhone,
  source: crmLeadSource,
  status: crmLeadStatus,
  nextFollowUpAt: isoDatetime.optional(),
  note: crmLeadNote.optional(),
});

function mapRow(r:any):CrmLead{
  const obj:any = {
    leadId:String(r.id),
    shopId:String(r.shop_id),
    name:String(r.name),
    phone:String(r.phone),
    source:String(r.source),
    status:String(r.status),
  };
  if(r.customer_id!=null) obj.customerId=String(r.customer_id);
  if(r.next_follow_up_at!=null) obj.nextFollowUpAt=new Date(r.next_follow_up_at).toISOString();
  if(r.note!=null) obj.note=String(r.note);
  return parseCrmLead(obj);
}

export async function createCrmLead(actor:Actor,input:unknown):Promise<CrmLead>{
  if(actor.role!=='OWNER') forbidden();
  const data=createInput.parse({...(input as any), shopId:actor.shopId});
  return scopedTx(actor.shopId, async (tx:PoolClient)=>{
    const q=await tx.query(
      `INSERT INTO crm_leads(shop_id,customer_id,name,phone,source,status,next_follow_up_at,note)
       VALUES($1,$2,$3,$4,$5,$6,$7::timestamptz,$8)
       RETURNING id,shop_id,customer_id,name,phone,source,status,next_follow_up_at,note`,
      [actor.shopId,data.customerId??null,data.name,data.phone,data.source,data.status,data.nextFollowUpAt??null,data.note??null]
    );
    return mapRow(q.rows[0]);
  });
}

export async function listCrmLeads(shopId:string):Promise<CrmLead[]>{
  return scopedTx(shopId, async (tx:PoolClient)=>{
    const q=await tx.query(`SELECT id,shop_id,customer_id,name,phone,source,status,next_follow_up_at,note FROM crm_leads WHERE shop_id=$1 ORDER BY updated_at DESC,id DESC LIMIT 500`,[shopId]);
    return q.rows.map(mapRow);
  }, {readOnly:true});
}
