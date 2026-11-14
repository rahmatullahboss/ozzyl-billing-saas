import type {FastifyInstance,FastifyRequest} from 'fastify';
import {z} from 'zod';
import type {ShopActor} from './auth.js';
import {scopedTx} from './db.js';
import {CustomerError} from './customer-repository.js';
import {reportMinor} from './report-money.js';
import {customerInvoiceFinancialView} from './customer-financial-view.js';
import {customerUuid,createCustomerInput,updateCustomerInput} from './customer-schema.js';

interface CustomerDeps {
  requireShop:(request:FastifyRequest,shopId:string,ownerOnly?:boolean)=>Promise<ShopActor>;
  requireActive:(member:ShopActor)=>void;
}
const params=z.strictObject({shopId:customerUuid});
const customerParams=params.extend({customerId:customerUuid});
const listQuery=z.object({q:z.string().trim().max(120).default(''),page:z.coerce.number().int().min(1).max(100000).default(1),
  limit:z.coerce.number().int().min(1).max(100).default(25)});
function formatCustomer(row:Record<string,unknown>){
  return {id:row.id,name:row.name,phone:row.phone,address:row.address??null,
    active:row.active,createdAt:row.created_at,updatedAt:row.updated_at};
}
function dbFail(error:unknown):never{
  if((error as {code?:string}).code==='23505')throw new CustomerError(409,'DUPLICATE_PHONE','এই মোবাইল নম্বরের গ্রাহক আগে থেকেই আছে');
  throw error;
}
export function registerCustomerRoutes(app:FastifyInstance,deps:CustomerDeps){
  app.get('/api/shops/:shopId/customers',async request=>{
    const {shopId}=params.parse(request.params);
    const member=await deps.requireShop(request,shopId);
    const {q,page,limit}=listQuery.parse(request.query);
    return scopedTx(shopId,async tx=>{
      const conditions=`shop_id=$1 AND ($2::text='' OR strpos(lower(name),lower($2))>0 OR strpos(phone,$2)>0 OR strpos(replace(phone,'+88',''),$2)>0) AND ($3::boolean OR active)`;
      const args=[shopId,q,member.role==='OWNER'];
      const count=await tx.query('SELECT count(*)::int AS total FROM customers WHERE '+conditions,args);
      const rows=await tx.query('SELECT id,name,phone,address,active,created_at,updated_at FROM customers WHERE '+conditions+' ORDER BY active DESC, name ASC, id ASC LIMIT $4 OFFSET $5',[...args,limit,(page-1)*limit]);
      return {customers:rows.rows.map(formatCustomer),total:count.rows[0].total,page,limit};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.post('/api/shops/:shopId/customers',async (request,reply)=>{
    const {shopId}=params.parse(request.params),member=await deps.requireShop(request,shopId);
    deps.requireActive(member);
    const body=createCustomerInput.parse(request.body);
    try{
      return reply.code(201).send(await scopedTx(shopId,async tx=>{
        const result=await tx.query('INSERT INTO customers(shop_id,name,phone,address) VALUES($1,$2,$3,$4) RETURNING *',[shopId,body.name,body.phone,body.address??null]);
        await tx.query("INSERT INTO audit_events(shop_id,user_id,action,target_id) VALUES($1,$2,'CUSTOMER_CREATED',$3)",[shopId,member.id,result.rows[0].id]);
        return {customer:formatCustomer(result.rows[0])};
      }));
    }catch(error){dbFail(error);}
  });
  app.get('/api/shops/:shopId/customers/:customerId',async request=>{
    const {shopId,customerId}=customerParams.parse(request.params);
    await deps.requireShop(request,shopId,true);
    return scopedTx(shopId,async tx=>{
      const found=await tx.query('SELECT * FROM customers WHERE shop_id=$1 AND id=$2',[shopId,customerId]);
      if(!found.rowCount)throw new CustomerError(404,'CUSTOMER_NOT_FOUND','গ্রাহক পাওয়া যায়নি');
      // One source snapshot: invoice paid/due includes the offsetting internal exchange
      // entries, but cashflow and customer history classify EXCHANGE_CREDIT as
      // NONCASH, not a second physical receipt/refund.
      const totals=await tx.query(`
        WITH balances AS (
          SELECT i.status,i.total_minor::numeric AS total_minor,i.paid_minor::numeric AS paid_minor,
            (COALESCE((SELECT SUM(r.credit_minor::numeric) FROM invoice_order_returns r
              WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0)
            +COALESCE((SELECT SUM(r.credit_minor::numeric) FROM invoice_order_partial_returns r
              WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0)) AS credit_minor,
            COALESCE((SELECT SUM(r.amount_minor::numeric) FROM refund_records r
              WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0) AS refund_minor
          FROM invoices i WHERE i.shop_id=$1 AND i.customer_id=$2
        )
        SELECT COUNT(*)::int AS invoice_count,
          COUNT(*) FILTER(WHERE status='POSTED')::int AS posted_count,
          COUNT(*) FILTER(WHERE status='REFUNDED')::int AS refunded_count,
          COUNT(*) FILTER(WHERE status='VOIDED')::int AS voided_count,
          COALESCE(SUM(total_minor) FILTER(WHERE status IN ('POSTED','REFUNDED')),0)::text AS gross_issued_minor,
          COALESCE(SUM(total_minor) FILTER(WHERE status='POSTED'),0)::text AS total_minor,
          COALESCE(SUM(paid_minor) FILTER(WHERE status='POSTED'),0)::text AS paid_minor,
          COALESCE(SUM(total_minor-credit_minor) FILTER(WHERE status='POSTED'),0)::text AS adjusted_active_sales_minor,
          COALESCE(SUM(total_minor-credit_minor-paid_minor+refund_minor)
            FILTER(WHERE status='POSTED'),0)::text AS due_minor
        FROM balances`,[shopId,customerId]);
      const moneyEvents=await tx.query(`
        SELECT
          COALESCE((SELECT SUM(p.amount_minor::numeric) FROM invoice_payments p
            JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
            WHERE p.shop_id=$1 AND i.customer_id=$2 AND p.method<>'EXCHANGE_CREDIT'),0)::text AS collected_minor,
          COALESCE((SELECT SUM(r.amount_minor::numeric) FROM refund_records r
            JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
            WHERE r.shop_id=$1 AND i.customer_id=$2 AND r.method<>'EXCHANGE_CREDIT'),0)::text AS refunded_minor,
          COALESCE((SELECT SUM(p.amount_minor::numeric) FROM invoice_payments p
            JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
            WHERE p.shop_id=$1 AND i.customer_id=$2 AND p.method='EXCHANGE_CREDIT'),0)::text AS internal_applied_minor,
          COALESCE((SELECT SUM(r.amount_minor::numeric) FROM refund_records r
            JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
            WHERE r.shop_id=$1 AND i.customer_id=$2 AND r.method='EXCHANGE_CREDIT'),0)::text AS internal_released_minor,
          (COALESCE((SELECT SUM(r.credit_minor::numeric) FROM invoice_order_returns r
            JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
            WHERE r.shop_id=$1 AND i.customer_id=$2),0)
          +COALESCE((SELECT SUM(r.credit_minor::numeric) FROM invoice_order_partial_returns r
            JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
            WHERE r.shop_id=$1 AND i.customer_id=$2),0))::text AS credited_minor`,
        [shopId,customerId]);
      const invoices=await tx.query(`
        SELECT i.id,i.invoice_no,i.total_minor,i.paid_minor,i.status,i.tracked_order,i.created_at,
          (COALESCE((SELECT SUM(r.credit_minor::numeric) FROM invoice_order_returns r
            WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0)
          +COALESCE((SELECT SUM(r.credit_minor::numeric) FROM invoice_order_partial_returns r
            WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0))::text AS credit_minor,
          COALESCE((SELECT SUM(r.amount_minor::numeric) FROM refund_records r
            WHERE r.shop_id=i.shop_id AND r.invoice_id=i.id),0)::text AS refund_minor
        FROM invoices i WHERE i.shop_id=$1 AND i.customer_id=$2
        ORDER BY i.created_at DESC,i.id DESC LIMIT 100`,[shopId,customerId]);
      const events=await tx.query(`
        SELECT to_char(event_day,'YYYY-MM-DD') AS event_day,kind,source_id,invoice_no,
          method,amount_minor,recorded_at,reason
        FROM (
          SELECT COALESCE(p.received_on,(i.created_at AT TIME ZONE 'Asia/Dhaka')::date) AS event_day,
            CASE WHEN p.method='EXCHANGE_CREDIT' THEN 'EXCHANGE_CREDIT_APPLIED' ELSE 'COLLECTION' END::text AS kind,p.id::text AS source_id,i.invoice_no,
            p.method::text AS method,p.amount_minor::text AS amount_minor,
            COALESCE(p.received_at,i.created_at) AS recorded_at,NULL::text AS reason
          FROM invoice_payments p JOIN invoices i ON i.shop_id=p.shop_id AND i.id=p.invoice_id
          WHERE p.shop_id=$1 AND i.customer_id=$2
          UNION ALL
          SELECT (r.recorded_at AT TIME ZONE 'Asia/Dhaka')::date,
            CASE WHEN r.method='EXCHANGE_CREDIT' THEN 'EXCHANGE_CREDIT_RELEASED' ELSE 'REFUND_RECORDED' END,
            r.id::text,i.invoice_no,r.method::text,r.amount_minor::text,r.recorded_at,r.reason
          FROM refund_records r JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
          WHERE r.shop_id=$1 AND i.customer_id=$2
          UNION ALL
          SELECT (r.recorded_at AT TIME ZONE 'Asia/Dhaka')::date,'CREDIT_ADJUSTMENT',
            r.id::text,i.invoice_no,NULL::text,r.credit_minor::text,r.recorded_at,NULL::text
          FROM invoice_order_returns r JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
          WHERE r.shop_id=$1 AND i.customer_id=$2
          UNION ALL
          SELECT (r.recorded_at AT TIME ZONE 'Asia/Dhaka')::date,'CREDIT_ADJUSTMENT',
            r.id::text,i.invoice_no,NULL::text,r.credit_minor::text,r.recorded_at,r.reason
          FROM invoice_order_partial_returns r JOIN invoices i ON i.shop_id=r.shop_id AND i.id=r.invoice_id
          WHERE r.shop_id=$1 AND i.customer_id=$2
        ) historical
        ORDER BY event_day DESC,recorded_at DESC,kind,source_id LIMIT 101
      `,[shopId,customerId]);
      const t=totals.rows[0],m=moneyEvents.rows[0];
      const collected=BigInt(m.collected_minor),refunded=BigInt(m.refunded_minor);
      const due=reportMinor(t.due_minor);
      if(due<0)throw new CustomerError(409,'CUSTOMER_STATEMENT_INTEGRITY','বকেয়া হিসাব যাচাই করা যায়নি');
      return {customer:formatCustomer(found.rows[0]),
        summary:{
          // These original three totals remain POSTED-only for backward compatibility.
          invoiceCount:t.invoice_count,postedInvoiceCount:t.posted_count,
          refundedInvoiceCount:t.refunded_count,voidedInvoiceCount:t.voided_count,
          totalMinor:reportMinor(t.total_minor),paidMinor:reportMinor(t.paid_minor),
          adjustedActiveSalesMinor:reportMinor(t.adjusted_active_sales_minor),
          grossIssuedMinor:reportMinor(t.gross_issued_minor),dueMinor:due,
          collectedEventMinor:reportMinor(collected),refundedRecordedMinor:reportMinor(refunded),
          creditAdjustmentMinor:reportMinor(m.credited_minor),
          internalCreditAppliedMinor:reportMinor(m.internal_applied_minor),
          internalCreditReleasedMinor:reportMinor(m.internal_released_minor),
          recordedNetFlowMinor:reportMinor(collected-refunded),recordedOnly:true
        },
        invoices:invoices.rows.map(r=>{
          const financial=customerInvoiceFinancialView({
            status:r.status,totalMinor:r.total_minor,paidMinor:r.paid_minor,
            creditMinor:r.credit_minor,refundMinor:r.refund_minor
          });
          return {id:r.id,number:String(r.invoice_no).padStart(6,'0'),
            totalMinor:reportMinor(r.total_minor),paidMinor:reportMinor(r.paid_minor),
            ...financial,status:r.status,trackedOrder:r.tracked_order===true,issuedAt:r.created_at};
        }),
        historyLimit:100,
        events:events.rows.slice(0,100).map(e=>({
          id:e.source_id,invoiceNumber:String(e.invoice_no).padStart(6,'0'),
          kind:e.kind,day:e.event_day,recordedAt:e.recorded_at,
          amountMinor:reportMinor(e.amount_minor),method:e.method??null,reason:e.reason??null,
          recordedOnly:e.kind==='REFUND_RECORDED',
          nonCash:e.kind==='CREDIT_ADJUSTMENT'||e.kind==='EXCHANGE_CREDIT_APPLIED'||
            e.kind==='EXCHANGE_CREDIT_RELEASED'
        })),
        eventsTruncated:events.rows.length>100};
    },{isolation:'REPEATABLE READ',readOnly:true});
  });
  app.patch('/api/shops/:shopId/customers/:customerId',async request=>{
    const {shopId,customerId}=customerParams.parse(request.params),member=await deps.requireShop(request,shopId,true);
    deps.requireActive(member);
    const body=updateCustomerInput.parse(request.body);
    if(Object.keys(request.body as object).length===0)
      throw new CustomerError(422,'EMPTY_UPDATE','কোনো পরিবর্তন নেই');
    try{
      return await scopedTx(shopId,async tx=>{
        const previous=await tx.query('SELECT id FROM customers WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shopId,customerId]);
        if(!previous.rowCount)throw new CustomerError(404,'CUSTOMER_NOT_FOUND','গ্রাহক পাওয়া যায়নি');
        const result=await tx.query(`UPDATE customers
          SET name=COALESCE($3,name),phone=COALESCE($4,phone),
            address=CASE WHEN $5::boolean THEN $6 ELSE address END,
            active=COALESCE($7,active),updated_at=now()
          WHERE shop_id=$1 AND id=$2 RETURNING *`,
          [shopId,customerId,body.name??null,body.phone??null,
            Object.prototype.hasOwnProperty.call(request.body,'address'),body.address??null,body.active??null]);
        await tx.query("INSERT INTO audit_events(shop_id,user_id,action,target_id) VALUES($1,$2,'CUSTOMER_UPDATED',$3)",[shopId,member.id,customerId]);
        return {customer:formatCustomer(result.rows[0])};
      });
    }catch(error){dbFail(error);}
  });
}
