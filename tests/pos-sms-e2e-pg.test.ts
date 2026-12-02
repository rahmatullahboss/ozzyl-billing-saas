/**
 * POS-SMS-04 disposable PostgreSQL 18 integration acceptance.
 * Never touches production or existing databases; no outbound SMS.
 * Restricted role provisioning is intentionally NOT applied because roles
 * are cluster-wide; A00/operator owns independent privilege certification.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import pg,{type PoolClient} from 'pg';

test('POS-SMS-04 engineering: PG18 outbox, EMI due, dedupe, RLS, links and HTTP provider HOLD',
 {timeout:120_000},async t=>{
  if(process.env.POS_SMS_PG_TEST!=='YES'){
    t.skip('Explicit disposable PG18 opt-in required');return;
  }
  const {config}=await import('../src/config.js');
  const own=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
  if(config.production||process.env.NODE_ENV==='production'||
     own.hostname!=='127.0.0.1'||app.hostname!=='127.0.0.1'||
     own.port!=='55492'||app.port!=='55492'||
     own.pathname!=='/ozzyl_billing'||app.pathname!=='/ozzyl_billing'||
     own.username!=='ozzyl_owner'||app.username!=='ozzyl_app')
    throw Error('POS_SMS_PG_REQUIRES_ISOLATED_LOCAL_QA');
  const suffix=randomUUID().replaceAll('-','').slice(0,14);
  const database='ozzyl_sms_qa_'+suffix;
  const adminUrl=new URL(own);adminUrl.pathname='/postgres';
  const ownerUrl=new URL(own);ownerUrl.pathname='/'+database;
  const appUrl=new URL(app);appUrl.pathname='/'+database;
  const admin=new pg.Client({connectionString:adminUrl.toString()});
  await admin.connect();let created=false,owner:pg.Client|null=null,pool:pg.Pool|null=null;
  try{
    const version=Number((await admin.query('SHOW server_version_num')).rows[0].server_version_num);
    assert.ok(version>=180000&&version<190000,'PostgreSQL 18 expected');
    await admin.query('CREATE DATABASE "'+database+'"');created=true;
    const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl.toString(),
      DATABASE_URL:appUrl.toString(),OZZYL_POS_SMS_OUTBOX_ENABLED:'false',
      OZZYL_SHOWROOM_EMI_ENABLED:'false',OZZYL_CUSTOMER_INVOICE_ENABLED:'false'};
    const migrator=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],{
      cwd:process.cwd(),env,encoding:'utf8',timeout:60_000,maxBuffer:2*1024*1024});
    assert.equal(migrator.status,0,'Canonical PG18 migrations: '+String(migrator.stderr).slice(-1900));
    owner=new pg.Client({connectionString:ownerUrl.toString()});await owner.connect();
    const sql=(name:string)=>readFileSync(new URL('../sql/candidates/'+name,import.meta.url),'utf8');
    assert.equal(sql('pos_sms_04_forward_only_UNNUMBERED.sql'),
      readFileSync('sql/099_pos_transactional_sms.sql','utf8'));
    assert.equal(sql('pos_sms_04_share_links_nonrevoking_UNNUMBERED.sql'),
      readFileSync('sql/098_customer_invoice_nonrevoking_links.sql','utf8'));
    const installed=await owner.query("SELECT filename FROM schema_migrations WHERE filename IN ('098_customer_invoice_nonrevoking_links.sql','099_pos_transactional_sms.sql')");
    assert.equal(installed.rowCount,2,'Durable migrations must be installed by canonical migrator');
    // Never execute the role-creation candidate inside a disposable database.
    const smsTables=['pos_sms_settings','pos_sms_suppressions',
      'pos_sms_outbox','pos_sms_attempts','pos_sms_delivery_receipts'];
    const rls=await owner.query(
      'SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname=ANY($1)',
      [smsTables]);
    assert.equal(rls.rowCount,5);
    assert.ok(rls.rows.every(x=>x.relrowsecurity&&x.relforcerowsecurity));
    const cols=await owner.query(`SELECT
      has_column_privilege('ozzyl_app','pos_sms_outbox','state','UPDATE') AS can_forge_delivery,
      has_column_privilege('ozzyl_app','pos_sms_outbox','source_key','INSERT') AS can_enqueue,
      has_table_privilege('ozzyl_app','pos_sms_delivery_receipts','INSERT') AS can_forge_receipt,
      to_regclass('customer_invoice_shares_one_active') IS NULL AS old_exclusive_index_gone`);
    assert.equal(cols.rows[0].can_forge_delivery,false);
    assert.equal(cols.rows[0].can_enqueue,true);
    assert.equal(cols.rows[0].can_forge_receipt,false);
    assert.equal(cols.rows[0].old_exclusive_index_gone,true);

    const shopA=randomUUID(),shopB=randomUUID(),userA=randomUUID(),userB=randomUUID();
    const customerA=randomUUID(),invoiceA=randomUUID();
    const seedUser=async(id:string,shop:string,customer?:string,invoice?:string)=>{
      await owner!.query(
        "INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'SMS QA','NOT_REAL',now())",
        [id,id+'@example.invalid']);
      await owner!.query(
        "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
        [shop,'sms-'+shop.slice(0,8),'SMS QA Shop',id]);
      await owner!.query(
        "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,id]);
      if(customer){
        await owner!.query(
          'INSERT INTO customers(id,shop_id,name,phone) VALUES($1,$2,$3,$4)',
          [customer,shop,'SMS Buyer','+8801712345678']);
        await owner!.query(
          'INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,'+
          'tracked_order,customer_id,customer_name,customer_phone,delivery_stage) '+
          "VALUES($1,$2,1,$3,50000,0,true,$4,'SMS Buyer','+8801712345678','PENDING')",
          [invoice,shop,id,customer]);
        await owner!.query(
          'INSERT INTO pos_sms_settings(shop_id,enabled,approved_provider,'+
          'approved_provider_account,sender_identity,provider_approved_at,'+
          'sender_approved_at,shop_authorized_at,monthly_cost_cap_minor) '+
          "VALUES($1,true,'SANDBOX','only-qa-account','QA',now(),now(),now(),10000)",
          [shop]);
        await owner!.query(
          'INSERT INTO pos_sms_suppressions(shop_id,customer_id,suppressed,'+
          'consent_granted,consent_evidence_ref,consent_recorded_at,reason) '+
          "VALUES($1,$2,false,true,'QA_CONSENT_NO_EXTERNAL_RECIPIENT',now(),'QA sandbox')",
          [shop,customer]);
      }
    };
    await seedUser(userA,shopA,customerA,invoiceA);
    await seedUser(userB,shopB);
    pool=new pg.Pool({connectionString:appUrl.toString(),max:3});
    const scoped=async<T>(shop:string,fn:(tx:PoolClient)=>Promise<T>)=>{
      const tx=await pool!.connect();
      try{
        await tx.query('BEGIN');
        await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
        const result=await fn(tx);
        await tx.query('COMMIT');return result;
      }catch(error){await tx.query('ROLLBACK');throw error;}finally{tx.release();}
    };
    process.env.POS_SMS_PHONE_HMAC_KEY='fake-local-HMAC-secret-with-at-least-32-bytes';
    const sms=await import('../src/pos-transactional-sms.js');
    const invoice=await import('../src/customer-invoice-routes.js');
    const emi=await import('../src/showroom-emi-repository.js');
    assert.equal(await scoped(shopA,tx=>sms.enqueueSaleConfirmation(tx,shopA,invoiceA)),true);
    assert.equal(await scoped(shopA,tx=>sms.enqueueSaleConfirmation(tx,shopA,invoiceA)),false);
    const cross=await scoped(shopB,tx=>tx.query(
      'SELECT id FROM pos_sms_outbox WHERE shop_id=$1',[shopA]));
    assert.equal(cross.rowCount,0,'Cross-shop RLS must return no rows');
    const listA=await scoped(shopA,tx=>tx.query(
      'SELECT event_type FROM pos_sms_outbox WHERE shop_id=$1',[shopA]));
    assert.equal(listA.rowCount,1);
    const a=await scoped(shopA,tx=>
      invoice.issueCustomerInvoiceNotificationLink(
        tx,shopA,invoiceA,'https://billing.example.invalid/'));
    const b=await scoped(shopA,tx=>
      invoice.issueCustomerInvoiceNotificationLink(
        tx,shopA,invoiceA,'https://billing.example.invalid/'));
    assert.notEqual(a,b);
    const active=await scoped(shopA,tx=>tx.query(
      'SELECT COUNT(*)::int AS count FROM customer_invoice_shares '+
      'WHERE shop_id=$1 AND invoice_id=$2 AND revoked_at IS NULL',
      [shopA,invoiceA]));
    assert.equal(active.rows[0].count,2,'Reissue must not revoke prior valid token');

    const today=new Date(Date.now()+6*3_600_000).toISOString().slice(0,10);
    const plan=await scoped(shopA,tx=>emi.createEmiPlan(tx,shopA,invoiceA,userA,{
      frequency:'MONTHLY',firstDueOn:today,installmentCount:2,
      reason:'Disposable PG18 QA signed terms'}));
    assert.ok(plan.planId);
    const first=await scoped(shopA,tx=>
      sms.schedulePosEmiReminders(tx,shopA,emi.readEmiPlan,new Date()));
    const replay=await scoped(shopA,tx=>
      sms.schedulePosEmiReminders(tx,shopA,emi.readEmiPlan,new Date()));
    assert.equal(first,1);
    assert.equal(replay,0,'Repeated cron execution must not duplicate EMI_DUE');
    const count=await scoped(shopA,tx=>tx.query(
      "SELECT count(*)::int AS n FROM pos_sms_outbox WHERE shop_id=$1 AND event_type='EMI_DUE'",
      [shopA]));
    assert.equal(count.rows[0].n,1);
    // Two concurrent real PostgreSQL schedulers may race for one NEW due.
    // The unique transactional source identity must commit exactly one.
    const invoiceConcurrent=randomUUID();
    await owner!.query(
      'INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,'+
      'tracked_order,customer_id,customer_name,customer_phone,delivery_stage) '+
      "VALUES($1,$2,2,$3,50000,0,true,$4,'SMS Buyer','+8801712345678','PENDING')",
      [invoiceConcurrent,shopA,userA,customerA]);
    const planConcurrent=await scoped(shopA,tx=>emi.createEmiPlan(tx,shopA,
      invoiceConcurrent,userA,{frequency:'MONTHLY',firstDueOn:today,
        installmentCount:2,reason:'Concurrent disposable PG18 QA terms'}));
    assert.ok(planConcurrent.planId);
    const concurrent=await Promise.all([
      scoped(shopA,tx=>sms.schedulePosEmiReminders(
        tx,shopA,emi.readEmiPlan,new Date())),
      scoped(shopA,tx=>sms.schedulePosEmiReminders(
        tx,shopA,emi.readEmiPlan,new Date()))
    ]);
    assert.equal(concurrent.reduce((sum,n)=>sum+n,0),1,
      'Two parallel schedules must insert exactly one newly-due job');
    const competing=await scoped(shopA,tx=>tx.query(
      "SELECT COUNT(*)::int AS n FROM pos_sms_outbox WHERE shop_id=$1 "+
      "AND invoice_id=$2 AND event_type='EMI_DUE'",[shopA,invoiceConcurrent]));
    assert.equal(competing.rows[0].n,1);
    // Simulate power loss during provider POST: a stale lease is UNKNOWN,
    // never silently rescheduled as a duplicate provider request.
    const stale=(await owner!.query(
      "SELECT id FROM pos_sms_outbox WHERE shop_id=$1 AND invoice_id=$2 "+
      "AND event_type='EMI_DUE'",[shopA,invoiceConcurrent])).rows[0].id;
    await owner!.query(
      "UPDATE pos_sms_outbox SET state='LEASED',lease_token=$3,"+
      "lease_until=clock_timestamp()-interval '3 minutes',attempts=1 "+
      "WHERE shop_id=$1 AND id=$2",[shopA,stale,randomUUID()]);
    await owner!.query('BEGIN');
    await owner!.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    const recovered=await sms.reconcilePosSmsLeases(owner! as PoolClient,shopA);
    await owner!.query('COMMIT');
    assert.equal(recovered,1);
    const quarantine=await scoped(shopA,tx=>tx.query(
      'SELECT state,lease_token FROM pos_sms_outbox WHERE shop_id=$1 AND id=$2',
      [shopA,stale]));
    assert.equal(quarantine.rows[0].state,'UNKNOWN_ACCEPTANCE');
    assert.equal(quarantine.rows[0].lease_token,null);
    const afterRestart=await scoped(shopA,tx=>
      sms.schedulePosEmiReminders(tx,shopA,emi.readEmiPlan,new Date()));
    assert.equal(afterRestart,0,'Worker recovery must not create a fresh duplicate');
    const tamper=await scoped(shopA,tx=>
      tx.query("UPDATE pos_sms_outbox SET state='DELIVERED' WHERE shop_id=$1",[shopA])
        .then(()=>false).catch(()=>true));
    assert.equal(tamper,true,'ozzyl_app cannot forge delivery');
    const http=spawnSync(process.execPath,
      ['--import','tsx','tests/pos-sms-e2e-http-pg-smoke.ts'],{
        cwd:process.cwd(),encoding:'utf8',timeout:45_000,maxBuffer:2*1024*1024,
        env:{...env,POS_SMS_HTTP_TEST:'YES',POS_SMS_HTTP_EXPECT_PROVIDER_HOLD:'YES',POS_SMS_LIVE_ENABLED:'false',
          OZZYL_POS_SMS_OUTBOX_ENABLED:'true',
          OZZYL_SHOWROOM_EMI_ENABLED:'true',
          OZZYL_CUSTOMER_INVOICE_ENABLED:'true',
          POS_SMS_PHONE_HMAC_KEY:'fake-local-HMAC-secret-with-at-least-32-bytes'}
      });
    assert.equal(http.status,0,'Real Fastify SMS E2E: '+
      String(http.stderr||http.error||http.stdout).slice(-2200));
    assert.match(http.stdout,/POS_SMS_HTTP_PROVIDER_HOLD_AND_REPOSITORY_ENGINE_PASS/);
    console.log('POS_SMS_ENABLED_HTTP_PROVIDER_ACCEPTANCE_HOLD: uncommissioned provider; no positive enabled-route certification');
    console.log('POS_SMS_PG18_REAL_OUTBOX_RLS_REISSUE_EMI_DEDUPE_PASS');
  }finally{
    if(pool)await pool.end();
    if(owner)await owner.end();
    if(created){
      await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1',[database]);
      await admin.query('DROP DATABASE "'+database+'"');
    }
    await admin.end();
  }
});
