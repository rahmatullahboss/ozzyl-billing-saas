/**
 * POS-EMI-02: owner-only read model, scoped to immutable shop + invoice.
 * No financial writer and no client-side balance calculations.
 */
import type {EmiTx,EmiDetail} from './showroom-emi-repository.js';
import {readEmiPlan,emiFail} from './showroom-emi-repository.js';
export type EmiListQuery={limit?:number;offset?:number;q?:string};
export type EmiContact={customerId:string|null;name:string;phone:string;invoiceNumber:string};
export type EmiListItem=EmiDetail&{customer:EmiContact};
const asMinor=(v:unknown):number=>{
  if(!/^(0|[1-9]\d*)$/.test(String(v)))emiFail('EMI_HISTORY_DRIFT','Invalid historical amount');
  const n=BigInt(String(v));
  if(n>BigInt(Number.MAX_SAFE_INTEGER))emiFail('EMI_HISTORY_DRIFT','Unsafe historical amount');
  return Number(n);
};
function contact(row:Record<string,unknown>):EmiContact{
  return {customerId:row.customer_id?String(row.customer_id):null,
    name:String(row.customer_name??''),phone:String(row.customer_phone??''),
    invoiceNumber:String(row.invoice_no??'').padStart(6,'0')};
}
export async function findOwnerEmiPlans(tx:EmiTx,shopId:string,options:EmiListQuery={}){
  const limit=options.limit??25,offset=options.offset??0,q=(options.q??'').trim();
  if(!Number.isSafeInteger(limit)||limit<1||limit>100||
      !Number.isSafeInteger(offset)||offset<0||q.length>120)
    emiFail('EMI_SEARCH_INVALID','Invalid EMI search or page',422);
  // strpos() treats % and _ literally. Exact invoice numbers are zero-padded.
  const from='FROM showroom_emi_plans p JOIN invoices i '+
    'ON i.shop_id=p.shop_id AND i.id=p.invoice_id '+
    "WHERE p.shop_id=$1 AND ($2='' OR "+
    "strpos(lower(coalesce(i.customer_name,'')),lower($2))>0 OR "+
    "strpos(lower(coalesce(i.customer_phone,'')),lower($2))>0 OR "+
    "strpos(lpad(i.invoice_no::text,6,'0'),$2)>0)";
  const [count,entries]=await Promise.all([
    tx.query('SELECT COUNT(*)::text AS total '+from,[shopId,q]),
    tx.query('SELECT p.id,i.customer_id,i.customer_name,i.customer_phone,i.invoice_no '+
      from+' ORDER BY p.created_at DESC,p.id DESC LIMIT $3 OFFSET $4',
    [shopId,q,limit,offset])
  ]);
  const total=asMinor(count.rows[0]?.total??0);
  const items:EmiListItem[]=[];
  for(const entry of entries.rows){
    const detail=await readEmiPlan(tx,shopId,entry.id);
    items.push({...detail,customer:contact(entry)});
  }
  return {items,limit,offset,total,hasNext:offset+items.length<total,query:q};
}
export async function findInvoiceEmiPlans(tx:EmiTx,shopId:string,invoiceId:string){
  const rows=await tx.query('SELECT p.id,i.customer_id,i.customer_name,i.customer_phone,i.invoice_no '+
    'FROM showroom_emi_plans p JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id '+
    'WHERE p.shop_id=$1 AND p.invoice_id=$2 '+
    "ORDER BY CASE WHEN p.status='ACTIVE' THEN 0 ELSE 1 END,p.created_at DESC,p.id DESC LIMIT 20",
    [shopId,invoiceId]);
  const items:EmiListItem[]=[];
  for(const entry of rows.rows)
    items.push({...await readEmiPlan(tx,shopId,entry.id),customer:contact(entry)});
  return {items};
}
export type EmiHistory={planId:string;revisions:Array<{
  revisionNo:number;frequency:'WEEKLY'|'MONTHLY';firstDueOn:string;
  installmentCount:number;principalMinor:number;paidBaselineMinor:number;
  reason:string;createdAt:string;
  installments:Array<{installmentNo:number;dueOn:string;dueMinor:number}>;
}>;events:Array<{action:string;reason:string;createdAt:string}>};
export async function readOwnerEmiHistory(tx:EmiTx,shopId:string,planId:string):Promise<EmiHistory>{
  const plan=await tx.query('SELECT id FROM showroom_emi_plans WHERE shop_id=$1 AND id=$2',
    [shopId,planId]);
  if(plan.rowCount!==1)emiFail('EMI_NOT_FOUND','EMI agreement not found',404);
  const [revisions,installments,events]=await Promise.all([
    tx.query("SELECT revision_no,frequency,to_char(first_due_on,'YYYY-MM-DD') AS first_due_on,"+
      'installment_count,principal_minor::text,paid_baseline_minor::text,reason,created_at '+
      'FROM showroom_emi_revisions WHERE shop_id=$1 AND plan_id=$2 ORDER BY revision_no',
      [shopId,planId]),
    tx.query("SELECT revision_no,installment_no,to_char(due_on,'YYYY-MM-DD') AS due_on,"+
      'due_minor::text FROM showroom_emi_installments '+
      'WHERE shop_id=$1 AND plan_id=$2 ORDER BY revision_no,installment_no',[shopId,planId]),
    tx.query('SELECT action,reason,created_at FROM showroom_emi_events '+
      'WHERE shop_id=$1 AND plan_id=$2 ORDER BY created_at,id',[shopId,planId])
  ]);
  const byRevision=new Map<number,EmiHistory['revisions'][number]>();
  for(const row of revisions.rows){
    const r:EmiHistory['revisions'][number]={
      revisionNo:Number(row.revision_no),frequency:row.frequency,firstDueOn:row.first_due_on,
      installmentCount:Number(row.installment_count),principalMinor:asMinor(row.principal_minor),
      paidBaselineMinor:asMinor(row.paid_baseline_minor),reason:String(row.reason),
      createdAt:new Date(row.created_at).toISOString(),installments:[]
    };
    byRevision.set(r.revisionNo,r);
  }
  for(const row of installments.rows){
    const rev=byRevision.get(Number(row.revision_no));
    if(!rev)emiFail('EMI_HISTORY_DRIFT','Schedule revision missing');
    rev.installments.push({
      installmentNo:Number(row.installment_no),dueOn:row.due_on,dueMinor:asMinor(row.due_minor)
    });
  }
  for(const rev of byRevision.values()){
    if(rev.installments.length!==rev.installmentCount||
      rev.installments.reduce((sum,x)=>sum+BigInt(x.dueMinor),0n)!==BigInt(rev.principalMinor))
      emiFail('EMI_HISTORY_DRIFT','Original schedule does not reconcile');
  }
  return {planId,revisions:[...byRevision.values()],
    events:events.rows.map(r=>({action:String(r.action),reason:String(r.reason),
      createdAt:new Date(r.created_at).toISOString()}))};
}
