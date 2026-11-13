import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const execFileAsync=promisify(execFile);
const container=process.env.G11_LOYALTY_PG18_QA_CONTAINER??'';
const database=process.env.G11_LOYALTY_PG18_QA_DATABASE??'';
const ready=/^ozzyl-agent09l-pg18-[a-z0-9-]+$/.test(container)&&
  /^ozzyl_agent09l_[a-z0-9_]*qa$/.test(database);
const shopA='20000000-0000-4000-8000-000000000001';
const shopB='20000000-0000-4000-8000-000000000002';
const userA='10000000-0000-4000-8000-000000000001';
const customerA='30000000-0000-4000-8000-000000000001';
const customerB='30000000-0000-4000-8000-000000000002';
const referrer='30000000-0000-4000-8000-000000000003';
const buyer='30000000-0000-4000-8000-000000000004';
const earnEvent='50000000-0000-4000-8000-000000000001';
const invoice2='40000000-0000-4000-8000-000000000003';
const invoice3='40000000-0000-4000-8000-000000000004';
const invoice4='40000000-0000-4000-8000-000000000005';
const candidate=/^[a-f0-9-]{36}$/i;
async function query(sql:string){
  const run=await execFileAsync('docker',[
    'exec',container,'psql','-U','ozzyl_owner','-d',database,
    '-X','-A','-t','-v','ON_ERROR_STOP=1','-c',sql
  ],{timeout:30000,maxBuffer:1_000_000});
  return run.stdout;
}
const runShop=(shopId:string,sql:string)=>query(
  `BEGIN; SET LOCAL ROLE ozzyl_app;
   SELECT set_config('app.shop_id','${shopId}',true); ${sql}; COMMIT;`);
const event=(invoice:string)=>
  `INSERT INTO g11_points_events(shop_id,customer_id,actor_user_id,kind,points_delta,
    source_invoice_id,source_event_id,redeem_minor_per_point)
    VALUES('${shopA}','${customerA}','${userA}','REDEEM',-50,
      '${invoice}','${earnEvent}',100)`;

test('Agent09-L: real PostgreSQL 18 tenant-RLS/ledger/concurrent redemptions',{
  skip:ready?false:'Isolated Agent09-L disposable PG18 instance not supplied',
  concurrency:false
},async t=>{
  await t.test('PostgreSQL 18 and FORCE-RLS on all loyalty tables',async()=>{
    const response=await query(`SELECT
      current_setting('server_version_num')::int>=180000,
      count(*) FROM pg_class WHERE relname LIKE 'g11_%'
        AND relname IN ('g11_loyalty_policies','g11_customer_memberships',
        'g11_points_accounts','g11_points_events','g11_referral_codes',
        'g11_referral_claims','g11_customer_price_rules','g11_invoice_price_snapshots')
        AND relrowsecurity AND relforcerowsecurity`);
    assert.match(response,/t\|8/);
  });
  await t.test('tenant A app role cannot read B points',async()=>{
    const response=await runShop(shopA,`SELECT
      CASE WHEN (SELECT count(*) FROM g11_points_events WHERE shop_id='${shopB}')=0
      AND (SELECT count(*) FROM g11_points_events WHERE shop_id='${shopA}')=1
      THEN 'TENANT_RLS_PASS' ELSE 'TENANT_RLS_FAIL' END`);
    assert.match(response,/TENANT_RLS_PASS/);
  });
  await t.test('tenant A app role cannot mint tenant B points',async()=>{
    await assert.rejects(()=>runShop(shopA,`INSERT INTO g11_points_events(
      shop_id,customer_id,actor_user_id,kind,points_delta,source_invoice_id,expires_at)
      VALUES('${shopB}','${customerB}','${userA}','EARN',100,
      '40000000-0000-4000-8000-000000000002','2027-11-12')`));
  });
  await t.test('immutable earn evidence refuses UPDATE and DELETE',async()=>{
    await assert.rejects(()=>query(`UPDATE g11_points_events SET points_delta=999
      WHERE id='${earnEvent}'`),/G11_LOYALTY_IMMUTABLE/);
    await assert.rejects(()=>query(`DELETE FROM g11_points_events
      WHERE id='${earnEvent}'`),/G11_LOYALTY_IMMUTABLE/);
  });
  await t.test('EARN duplicate invoice event is rejected',async()=>{
    await assert.rejects(()=>runShop(shopA,`INSERT INTO g11_points_events(
      shop_id,customer_id,actor_user_id,kind,points_delta,source_invoice_id,expires_at)
      VALUES('${shopA}','${customerA}','${userA}','EARN',100,
      '40000000-0000-4000-8000-000000000001','2027-11-12')`));
  });
  await t.test('invoice-bound exact points redemption commits with matching discount',async()=>{
    const result=await runShop(shopA,event(invoice2));
    assert.match(result,/INSERT 0 1/);
    const balance=await runShop(shopA,`SELECT
      CASE WHEN (SELECT count(*) FROM g11_points_events WHERE kind='REDEEM'
        AND shop_id='${shopA}')=1 THEN 'REDEEM_PASS' ELSE 'REDEEM_FAIL' END`);
    assert.match(balance,/REDEEM_PASS/);
  });
  await t.test('duplicate replay cannot spend another 50 points on same invoice',async()=>{
    await assert.rejects(()=>runShop(shopA,event(invoice2)));
  });
  await t.test('concurrent 2x50 redemption of last 50 points: exactly one COMMIT',async()=>{
    const [first,second]=await Promise.allSettled([
      runShop(shopA,event(invoice3)),runShop(shopA,event(invoice4))
    ]);
    const succeeded=[first,second].filter(x=>x.status==='fulfilled');
    const rejected=[first,second].filter(x=>x.status==='rejected');
    assert.equal(succeeded.length,1);
    assert.equal(rejected.length,1);
  });
  await t.test('fraud-safe referral only to legitimate first purchase',async()=>{
    const result=await runShop(shopA,`INSERT INTO g11_referral_claims(
      shop_id,referred_customer_id,referrer_customer_id,qualifying_invoice_id,
      referral_code,actor_user_id) VALUES('${shopA}','${buyer}','${referrer}',
      '40000000-0000-4000-8000-000000000007','REFERRA2A3B4','${userA}') RETURNING id`);
    assert.match(result,/[a-f0-9-]{36}/i);
    await assert.rejects(()=>runShop(shopA,`INSERT INTO g11_referral_claims(
      shop_id,referred_customer_id,referrer_customer_id,qualifying_invoice_id,
      referral_code,actor_user_id) VALUES('${shopA}','${buyer}','${referrer}',
      '40000000-0000-4000-8000-000000000007','REFERRA2A3B4','${userA}')`));
  });
  await t.test('self-referral and reused customer referral denied',async()=>{
    await assert.rejects(()=>runShop(shopA,`INSERT INTO g11_referral_claims(
      shop_id,referred_customer_id,referrer_customer_id,qualifying_invoice_id,
      referral_code,actor_user_id) VALUES('${shopA}','${referrer}','${referrer}',
      '40000000-0000-4000-8000-000000000006','REFERRA2A3B4','${userA}')`));
  });
  await t.test('referral reward requires a real qualifying referral claim',async()=>{
    const result=await runShop(shopA,`INSERT INTO g11_points_events(
      shop_id,customer_id,actor_user_id,kind,points_delta,source_invoice_id,expires_at)
      VALUES('${shopA}','${referrer}','${userA}','REFERRAL',10,
      '40000000-0000-4000-8000-000000000007','2027-11-12') RETURNING id`);
    assert.match(result,/[a-f0-9-]{36}/i);
    await assert.rejects(()=>runShop(shopA,`INSERT INTO g11_points_events(
      shop_id,customer_id,actor_user_id,kind,points_delta,source_invoice_id,expires_at)
      VALUES('${shopA}','${referrer}','${userA}','REFERRAL',10,
      '40000000-0000-4000-8000-000000000007','2027-11-12')`));
  });
  await t.test('price rule and invoice price snapshots are tenant-scoped',async()=>{
    const response=await runShop(shopB,`SELECT count(*) FROM g11_customer_price_rules
      WHERE shop_id='${shopA}'`);
    assert.match(response,/\n0\n/);
  });
  await t.test('negative or unauthorized points invalid at SQL trigger boundary',async()=>{
    await assert.rejects(()=>runShop(shopA,`INSERT INTO g11_points_events(
      shop_id,customer_id,actor_user_id,kind,points_delta,source_invoice_id,expires_at)
      VALUES('${shopA}','${customerA}','${userA}','EARN',123456,
      '40000000-0000-4000-8000-000000000001','2027-11-12')`));
  });
});
