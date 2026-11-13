import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const execFileAsync=promisify(execFile);
const container=process.env.G11_LOYALTY_PG18_QA_CONTAINER??'';
const database=process.env.G11_LOYALTY_PG18_QA_DATABASE??'';
const isolated=/^ozzyl-agent09l-pg18-[a-z0-9-]+$/.test(container)&&
  /^ozzyl_agent09l_[a-z0-9_]*qa$/.test(database);
async function sql(command:string){
  const {stdout}=await execFileAsync('docker',[
    'exec',container,'psql','-U','ozzyl_owner','-d',database,
    '-X','-A','-t','-v','ON_ERROR_STOP=1','-c',command
  ],{timeout:30000});
  return stdout;
}
const shop='20000000-0000-4000-8000-000000000001';
const actor='10000000-0000-4000-8000-000000000001';
const customer='30000000-0000-4000-8000-000000000001';
const wholesaler='30000000-0000-4000-8000-000000000003';
const invoice='40000000-0000-4000-8000-000000000008';
const evidence='50000000-0000-4000-8000-000000000008';
const snapshotInvoice='40000000-0000-4000-8000-000000000009';
const product='60000000-0000-4000-8000-000000000001';
const role=(sqlText:string)=>sql(`BEGIN; SET LOCAL ROLE ozzyl_app;
  SELECT set_config('app.shop_id','${shop}',true); ${sqlText}; COMMIT;`);

test('Agent09-L PG18 refund/expiration/wholesale immutable finance evidence',{
  skip:isolated?false:'Requires isolated Agent09-L QA PostgreSQL 18',concurrency:false
},async t=>{
  await t.test('earn 5 points from a fully paid real invoice with near expiry',async()=>{
    await role(`INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,
      total_minor,paid_minor,discount_minor,discount_mode,customer_id)
      VALUES('${invoice}','${shop}',7,'${actor}',500,500,0,'NONE','${customer}');
      INSERT INTO g11_points_events(id,shop_id,customer_id,actor_user_id,kind,
        points_delta,source_invoice_id,expires_at)
        VALUES('${evidence}','${shop}','${customer}','${actor}','EARN',
        5,'${invoice}',transaction_timestamp()+interval '2 seconds')`);
    const result=await role(`SELECT points_delta,kind FROM g11_points_events
      WHERE shop_id='${shop}' AND id='${evidence}'`);
    assert.match(result,/5\|EARN/);
  });
  await t.test('forged reversal denied before verified refund evidence exists',async()=>{
    await assert.rejects(()=>role(`INSERT INTO g11_points_events(
      shop_id,customer_id,actor_user_id,kind,points_delta,
      source_invoice_id,source_event_id)
      VALUES('${shop}','${customer}','${actor}','REVERSE_EARN',-5,
      '${invoice}','${evidence}')`));
  });
  await t.test('expired earn lot generates one immutable expiry event',async()=>{
    await new Promise(resolve=>setTimeout(resolve,2200));
    const result=await role(`INSERT INTO g11_points_events(
      shop_id,customer_id,actor_user_id,kind,points_delta,source_event_id)
      VALUES('${shop}','${customer}','${actor}','EXPIRE',-5,'${evidence}')`);
    assert.match(result,/INSERT 0 1/);
    await assert.rejects(()=>role(`INSERT INTO g11_points_events(
      shop_id,customer_id,actor_user_id,kind,points_delta,source_event_id)
      VALUES('${shop}','${customer}','${actor}','EXPIRE',-5,'${evidence}')`));
  });
  await t.test('full refund creates recorded-only evidence and exact zero reversal',async()=>{
    const result=await role(`INSERT INTO refund_records(
      shop_id,invoice_id,actor_user_id,original_cashier_user_id,
      amount_minor,method,reason) VALUES('${shop}','${invoice}',
      '${actor}','${actor}',500,'CASH','Agent09-L synthetic full refund');
      UPDATE invoices SET status='REFUNDED' WHERE shop_id='${shop}' AND id='${invoice}';
      INSERT INTO g11_points_events(shop_id,customer_id,actor_user_id,
        kind,points_delta,source_invoice_id,source_event_id)
      VALUES('${shop}','${customer}','${actor}','REVERSE_EARN',0,
        '${invoice}','${evidence}') RETURNING points_delta`);
    assert.match(result,/\n0\n/);
    await assert.rejects(()=>role(`INSERT INTO g11_points_events(shop_id,customer_id,actor_user_id,
      kind,points_delta,source_invoice_id,source_event_id)
      VALUES('${shop}','${customer}','${actor}','REVERSE_EARN',0,
        '${invoice}','${evidence}')`));
  });
  await t.test('wholesale price is immutable invoice-line snapshot, not current price',async()=>{
    const result=await role(`INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,
      total_minor,paid_minor,discount_minor,discount_mode,customer_id)
      VALUES('${snapshotInvoice}','${shop}',8,'${actor}',9000,9000,0,'NONE','${wholesaler}');
      INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,
        unit_price_minor,total_minor,product_id)
      VALUES('${shop}','${snapshotInvoice}',1,'Wholesale synthetic',1,9000,9000,'${product}');
      INSERT INTO g11_invoice_price_snapshots(shop_id,invoice_id,line_no,
        customer_id,product_id,pricing_mode,customer_tier,customer_group,
        list_unit_price_minor,applied_unit_price_minor)
      VALUES('${shop}','${snapshotInvoice}',1,'${wholesaler}','${product}',
        'WHOLESALE','VIP','WHOLESALE',10000,9000) RETURNING applied_unit_price_minor`);
    assert.match(result,/\n9000\n/);
    await assert.rejects(()=>sql(`UPDATE g11_invoice_price_snapshots
      SET applied_unit_price_minor=100 WHERE shop_id='${shop}' AND invoice_id='${snapshotInvoice}'`),
      /G11_LOYALTY_IMMUTABLE/);
  });
});
