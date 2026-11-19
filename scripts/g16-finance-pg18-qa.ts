/**
 * G16-FIN disposable PostgreSQL 18 QA; no production DB, no shared QA DB.
 * Run only against the task-owned loopback container 127.0.0.1:55587.
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg,{type PoolClient} from 'pg';

if(process.env.NODE_ENV==='production'||process.env.DATABASE_URL||
  process.env.DATABASE_OWNER_URL||process.env.G16_DATABASE_URL)
  throw Error('G16_FIN_EXISTING_DATABASE_ENV_DENIED');
const database=process.env.G16_FIN_QA_DATABASE??'g16finqa3';
if(!/^g16finqa[0-9]+$/.test(database))throw Error('G16_FIN_QA_DB_NAME_DENIED');
const url='postgres://postgres@127.0.0.1:55587/'+database;
process.env.DATABASE_OWNER_URL=url;
process.env.DATABASE_URL='postgres://ozzyl_app@127.0.0.1:55587/'+database;
process.env.DATABASE_APP_PASSWORD='qa';
process.env.NODE_ENV='test';
const {migrate}=await import('../src/migrate.js');
const {g16FinanceSummaryTx}=await import('../src/branch/g16-finance-report.js');
const {g16ResolveFinanceOriginTx}=await import('../src/branch/g16-finance-origin.js');
const {g16Once}=await import('../src/branch/g16-common.js');
const admin=new pg.Pool({connectionString:url,max:4});
const app=new pg.Pool({connectionString:process.env.DATABASE_URL,max:4});
const [shopA,shopB,ownerA,ownerB,cashier]=Array.from({length:5},()=>randomUUID());
const [branchA,branchB,branchOther,shift,invoiceA,invoiceB,invoiceOther,invoiceVoid,invoiceRefund,
  paymentAtA,paymentAtB,paymentB]=Array.from({length:12},()=>randomUUID());
const owner={actor:{id:ownerA,shopId:shopA,role:'OWNER'},sessionHash:'fixture-'+ownerA} as any;
const user={actor:{id:cashier,shopId:shopA,role:'CASHIER'},sessionHash:'fixture-'+cashier} as any;
const scope=async<T>(pool:pg.Pool,shop:string,fn:(tx:PoolClient)=>Promise<T>):Promise<T>=>{
  const c=await pool.connect();
  try{await c.query('BEGIN');await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
    const r=await fn(c);await c.query('COMMIT');return r;
  }catch(e){await c.query('ROLLBACK').catch(()=>undefined);throw e;}
  finally{c.release();}
};
let checks=0;
async function pass(name:string,fn:()=>Promise<void>){
  await fn();console.log('G16-FIN PG18 PASS',++checks,name);
}
async function rejected(name:string,fn:()=>Promise<unknown>,code?:string){
  await pass(name,async()=>{
    await assert.rejects(fn(),e=>!code||String((e as Error).message).includes(code));
  });
}
async function main(){
  try{
    await pass('bounded disposable PG18 identity',async()=>{
      const r=await admin.query("SELECT current_database() AS db,inet_server_addr() AS host,version() AS version");
      assert.equal(r.rows[0].db,database);
      assert.match(r.rows[0].version,/PostgreSQL 18/);
    });
    await admin.query("DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='ozzyl_owner') THEN CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS; END IF; END $$");
    await migrate();
    await pass('install only unnumbered G16+FIN candidates',async()=>{
      const r=await admin.connect();
      try{
        await r.query('BEGIN');
        await r.query(await readFile(new URL('../sql/candidates/g16_location_runtime_UNNUMBERED.sql',import.meta.url),'utf8'));
        await r.query(await readFile(new URL('../sql/candidates/g16_finance_origin_guard_UNNUMBERED.sql',import.meta.url),'utf8'));
        await r.query('COMMIT');
      }catch(e){await r.query('ROLLBACK').catch(()=>undefined);throw e;}
      finally{r.release();}
    });
    for(const [i,id] of [ownerA,ownerB,cashier].entries()){
      await admin.query('INSERT INTO users(id,email,display_name,password_hash) VALUES($1,$2,$3,$4)',
        [id,'finqa'+i+'@example.invalid','QA user '+i,'test-only']);
      await admin.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'1 day\')',
        ['fixture-'+id,id]);
    }
    await admin.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
      VALUES($1,$3,'Shop A',$5,now()+interval '20 days'),
            ($2,$4,'Shop B',$6,now()+interval '20 days')`,
      [shopA,shopB,'g16fina-'+randomUUID(),'g16finb-'+randomUUID(),ownerA,ownerB]);
    await admin.query(`INSERT INTO memberships(shop_id,user_id,role,active)
      VALUES($1,$3,'OWNER',true),($1,$4,'CASHIER',true),($2,$5,'OWNER',true)`,
      [shopA,shopB,ownerA,cashier,ownerB]);
    await admin.query(`INSERT INTO branches(shop_id,id,code,name,created_by)
      VALUES($1,$2,'BA','Branch A',$5),($1,$3,'BB','Branch B',$5),
        ($4,$6,'BC','Other shop branch',$7)`,
      [shopA,branchA,branchB,shopB,ownerA,branchOther,ownerB]);
    await admin.query(`INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by)
      VALUES($1,$2,$3,$4)`,[shopA,branchB,cashier,ownerA]);
    await admin.query(`INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest)
      VALUES($1,'SHADOW',1,'test-fixture','source-test'),($2,'SHADOW',1,'test-fixture','source-test')`,
      [shopA,shopB]);
    await pass('two-shop/two-branch synthetic invoice and event setup',async()=>{
      await scope(admin,shopA,async tx=>{
        await tx.query(`INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,total_minor,
          paid_minor,discount_minor,discount_mode,issue_branch_id,status)
          VALUES($1,$5,1,$6,10000,6000,1000,'FIXED',$7,'POSTED'),
          ($2,$5,2,$6,4000,0,0,'NONE',$8,'POSTED'),
          ($3,$5,3,$6,9999,0,0,'NONE',$7,'VOIDED'),
          ($4,$5,4,$6,2000,2000,0,'NONE',$8,'REFUNDED')`,
          [invoiceA,invoiceB,invoiceVoid,invoiceRefund,shopA,cashier,branchA,branchB]);
        await tx.query(`INSERT INTO invoice_payments
          (id,shop_id,invoice_id,method,amount_minor,collected_branch_id,received_by)
          VALUES($1,$4,$5,'CASH',3000,$6,$8),
                ($2,$4,$5,'MANUAL_BANK',3000,$7,$8),
                ($3,$4,$9,'MANUAL_BANK',2000,$7,$8)`,
          [paymentAtA,paymentAtB,paymentB,shopA,invoiceA,branchA,branchB,cashier,invoiceRefund]);
        const returnId=randomUUID();
        await tx.query(`INSERT INTO invoice_order_partial_returns
          (id,shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason)
          VALUES($1,$2,$3,$4,2000,1000,'Synthetic return evidence')`,
          [returnId,shopA,invoiceA,ownerA]);
        await tx.query(`INSERT INTO refund_records
          (shop_id,invoice_id,actor_user_id,original_cashier_user_id,
           partial_return_id,amount_minor,method,reason,refund_branch_id)
          VALUES($1,$2,$3,$4,$5,1000,'MANUAL_BANK','Synthetic cash out',$6),
                ($1,$7,$3,$4,NULL,2000,'MANUAL_BANK','Synthetic full refund',$6)`,
          [shopA,invoiceA,ownerA,cashier,returnId,branchB,invoiceRefund]);
        await tx.query(`INSERT INTO cash_shifts
          (id,shop_id,cashier_user_id,opened_by,opening_float_minor,branch_id)
          VALUES($1,$2,$3,$3,500,$4)`,[shift,shopA,cashier,branchA]);
        await tx.query(`INSERT INTO cash_drawer_events
          (shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,
           amount_minor,invoice_payment_id,branch_id)
          VALUES($1,$2,$3,$3,'CASH_SALE',3000,$4,$5)`,
          [shopA,shift,cashier,paymentAtA,branchA]);
      });
      await scope(admin,shopB,async tx=>{
        await tx.query(`INSERT INTO invoices(id,shop_id,invoice_no,cashier_user_id,
          total_minor,paid_minor,issue_branch_id)
          VALUES($1,$2,1,$3,50000,0,$4)`,
          [invoiceOther,shopB,ownerB,branchOther]);
      });
    });
    await pass('owner original-sale branch A gross, discount, partial due, revenue',async()=>{
      const a=await scope(app,shopA,tx=>g16FinanceSummaryTx(tx,owner,branchA));
      assert.equal(a.issuedMinor,'10000');
      assert.equal(a.grossBeforeDiscountMinor,'11000');
      assert.equal(a.discountMinor,'1000');
      assert.equal(a.originalSaleReturnCreditsMinor,'2000');
      assert.equal(a.netSalesMinor,'8000');
      assert.equal(a.dueMinor,'3000');
      assert.equal(a.verifiedRevenueMinor,'8000');
      assert.equal(a.collectedMinor,'3000');
      assert.equal(a.refundedMinor,'0');
      assert.equal(a.originalSaleRefundsMinor,'1000');
      assert.equal(a.cashDrawerCollectedMinor,'3000');
      assert.equal(a.voidedCount,'1');
      assert.equal(a.voidsProcessedCount,'0');
    });
    await pass('late collection/refund processed at B do not move A sale revenue',async()=>{
      const b=await scope(app,shopA,tx=>g16FinanceSummaryTx(tx,owner,branchB));
      assert.equal(b.issuedMinor,'6000');
      assert.equal(b.netSalesMinor,'4000');
      assert.equal(b.dueMinor,'4000');
      assert.equal(b.collectedMinor,'5000');
      assert.equal(b.refundedMinor,'3000');
      assert.equal(b.originalSaleRefundsMinor,'2000');
      assert.equal(b.cashDrawerCollectedMinor,'0');
    });
    await pass('shop B source not visible to shop A, FORCE RLS',async()=>{
      await scope(app,shopA,async tx=>{
        const f=await tx.query('SELECT id FROM invoices WHERE shop_id=$1',[shopB]);
        assert.equal(f.rowCount,0);
        const r=await tx.query("SELECT relforcerowsecurity FROM pg_class WHERE oid='public.invoices'::regclass");
        assert.equal(r.rows[0].relforcerowsecurity,true);
      });
    });
    await rejected('cashier never sees owner finance',()=>scope(app,shopA,
      tx=>g16FinanceSummaryTx(tx,user,branchB)),'G16_FIN_OWNER_ONLY');
    await rejected('cross-shop wrong source branch rejected by FK',()=>scope(admin,shopA,
      async tx=>tx.query(`INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,
        total_minor,paid_minor,issue_branch_id) VALUES($1,50,$2,10,0,$3)`,
        [shopA,cashier,branchOther])),'g16_invoice_issue_branch_fk');
    await rejected('invoice origin immutable after issue, including void/refund',()=>scope(admin,shopA,
      async tx=>tx.query('UPDATE invoices SET issue_branch_id=$1 WHERE id=$2',[branchB,invoiceA])),
      'G16_FIN_ISSUE_BRANCH_IMMUTABLE');
    await pass('void handling branch independent from original sale branch',async()=>{
      await scope(admin,shopA,async tx=>{
        await tx.query(`UPDATE invoices SET void_branch_id=$3
          WHERE shop_id=$1 AND id=$2 AND status='VOIDED'`,
          [shopA,invoiceVoid,branchB]);
      });
      const b=await scope(app,shopA,tx=>g16FinanceSummaryTx(tx,owner,branchB));
      assert.equal(b.voidsProcessedCount,'1');
      assert.equal(b.netSalesMinor,'4000');
    });
    await rejected('original sale issue timestamp immutable across later processing',()=>scope(admin,shopA,
      tx=>tx.query("UPDATE invoices SET created_at=created_at+interval '1 day' WHERE shop_id=$1 AND id=$2",
        [shopA,invoiceA])),'G16_FIN_ISSUED_AT_IMMUTABLE');
    await pass('no false branch backfill on historic NULL rows',async()=>{
      await scope(admin,shopA,async tx=>{
        await tx.query(`INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,
          paid_minor) VALUES($1,90,$2,10,0)`,[shopA,cashier]);
      });
      const a=await scope(app,shopA,tx=>g16FinanceSummaryTx(tx,owner,branchA));
      assert.equal(a.issuedMinor,'10000');
      const row=await scope(app,shopA,async tx=>tx.query(`SELECT COUNT(*)::text AS n
        FROM invoices WHERE shop_id=$1 AND issue_branch_id IS NULL`,[shopA]));
      assert.equal(row.rows[0].n,'1');
    });
    await pass('ACTIVE mode rejects new sources without branch, rolls back',async()=>{
      await scope(admin,shopA,async tx=>{
        await tx.query("UPDATE g16_shop_authority SET mode='ACTIVE' WHERE shop_id=$1",[shopA]);
      });
      for(const q of [
        `INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor)
          VALUES($1,99,$2,10,0)`,
        `INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor)
          VALUES($1,$2,'MANUAL_BANK',1)`,
        `INSERT INTO cash_shifts(shop_id,cashier_user_id,opened_by,opening_float_minor)
          VALUES($1,$2,$2,0)`
      ]){
        await assert.rejects(scope(admin,shopA,
          tx=>tx.query(q,[shopA,q.includes('invoice_payments')?invoiceA:cashier] as any)));
      }
      const c=await scope(app,shopA,async tx=>tx.query(`SELECT
        (SELECT COUNT(*)::int FROM invoices WHERE shop_id=$1 AND invoice_no=99) AS inv,
        (SELECT COUNT(*)::int FROM invoice_payments
          WHERE shop_id=$1 AND amount_minor=1) AS pay`,[shopA]));
      assert.equal(c.rows[0].inv,0);assert.equal(c.rows[0].pay,0);
    });
    await rejected('ACTIVE mode requires branch on newly voided invoice',()=>scope(admin,shopA,
      tx=>tx.query(`UPDATE invoices SET status='VOIDED',voided_at=now(),
        voided_by=$3,void_reason='Synthetic void' WHERE shop_id=$1 AND id=$2`,
        [shopA,invoiceB,ownerA])),'G16_FIN_VOID_BRANCH_REQUIRED');
    await rejected('void event cannot silently change sale origin',()=>scope(admin,shopA,
      tx=>tx.query(`UPDATE invoices SET issue_branch_id=$3
        WHERE shop_id=$1 AND id=$2`,[shopA,invoiceA,branchB])),
      'G16_FIN_ISSUE_BRANCH_IMMUTABLE');
    await rejected('cash event cannot mismatch its payment collection branch',()=>scope(admin,shopA,
      tx=>tx.query(`INSERT INTO cash_drawer_events
        (shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,
        amount_minor,invoice_payment_id,branch_id)
        VALUES($1,$2,$3,$3,'CASH_SALE',3000,$4,$5)`,
        [shopA,shift,cashier,paymentAtB,branchA])),'Cash drawer event does not match original cash payment evidence');
    await rejected('cash shift branch cannot be spoofed on drawer event',()=>scope(admin,shopA,
      tx=>tx.query(`INSERT INTO cash_drawer_events
        (shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,
        amount_minor,invoice_payment_id,branch_id)
        VALUES($1,$2,$3,$3,'CASH_SALE',3000,$4,$5)`,
        [shopA,shift,cashier,paymentAtA,branchB])),'G16_FIN_DRAWER_SOURCE_MISMATCH');
    await rejected('cash event payment branch must equal drawer branch',()=>scope(admin,shopA,
      async tx=>{
        const otherCash=randomUUID();
        await tx.query(`INSERT INTO invoice_payments
          (id,shop_id,invoice_id,method,amount_minor,collected_branch_id,received_by)
          VALUES($1,$2,$3,'CASH',100,$4,$5)`,
          [otherCash,shopA,invoiceA,branchB,cashier]);
        await tx.query(`INSERT INTO cash_drawer_events
          (shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,
           amount_minor,invoice_payment_id,branch_id)
          VALUES($1,$2,$3,$3,'CASH_SALE',100,$4,$5)`,
          [shopA,shift,cashier,otherCash,branchA]);
      }),'G16_FIN_PAYMENT_DRAWER_MISMATCH');
    await rejected('duplicate linked cash collection cannot double post',()=>scope(admin,shopA,
      tx=>tx.query(`INSERT INTO cash_drawer_events
        (shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,
        amount_minor,invoice_payment_id,branch_id)
        VALUES($1,$2,$3,$3,'CASH_SALE',3000,$4,$5)`,
        [shopA,shift,cashier,paymentAtA,branchA])),'cash_drawer_one_payment_event');
    await pass('concurrent cashier shift close versus collection serializes and rolls back',async()=>{
      // A closing drawer holds a shift row-lock while a different connection
      // attempts a new cash payment + drawer event in ONE posting transaction.
      // That writer cannot silently attach cash to a now-closed drawer.
      const a=await admin.connect(),b=await admin.connect(),newPayment=randomUUID();
      let closed=false;
      try{
        await a.query('BEGIN');
        await a.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
        await a.query(`UPDATE cash_shifts SET status='CLOSED',closed_at=clock_timestamp(),
          closed_by=$3,closing_note='Cashier handover and close',
          counted_cash_minor=3500,expected_cash_minor=3500,variance_minor=0,
          collected_cash_minor=3000,cash_refunds_minor=0,cash_paid_out_minor=0,
          cash_topups_minor=0 WHERE shop_id=$1 AND id=$2`,[shopA,shift,cashier]);
        await b.query('BEGIN');
        await b.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
        await b.query(`INSERT INTO invoice_payments
          (id,shop_id,invoice_id,method,amount_minor,collected_branch_id,received_by)
          VALUES($1,$2,$3,'CASH',100,$4,$5)`,
          [newPayment,shopA,invoiceA,branchA,cashier]);
        const competing=b.query(`INSERT INTO cash_drawer_events
          (shop_id,shift_id,cashier_user_id,actor_user_id,event_kind,
          amount_minor,invoice_payment_id,branch_id)
          VALUES($1,$2,$3,$3,'CASH_SALE',100,$4,$5)`,
          [shopA,shift,cashier,newPayment,branchA]);
        // Await lock-block observation in pg_locks rather than a timer.
        let blocked=false;
        for(let i=0;i<100;i++){
          const lock=await a.query(`SELECT EXISTS(
            SELECT 1 FROM pg_stat_activity WHERE pid=$1
              AND wait_event_type='Lock') AS blocked`,[b.processID]);
          if(lock.rows[0]?.blocked){blocked=true;break;}
          await new Promise(resolve=>setTimeout(resolve,15));
        }
        assert.equal(blocked,true,'cash writer did not wait for closing shift');
        await a.query('COMMIT');closed=true;
        await assert.rejects(competing,/Cash drawer shift is not open/);
        await b.query('ROLLBACK');
        const proof=await scope(app,shopA,tx=>tx.query(`SELECT
          (SELECT COUNT(*)::int FROM invoice_payments
            WHERE shop_id=$1 AND id=$2) AS payments,
          (SELECT COUNT(*)::int FROM cash_drawer_events
            WHERE shop_id=$1 AND invoice_payment_id=$2) AS drawer`,
          [shopA,newPayment]));
        assert.equal(proof.rows[0].payments,0);
        assert.equal(proof.rows[0].drawer,0);
      }finally{
        if(!closed)await a.query('ROLLBACK').catch(()=>undefined);
        await b.query('ROLLBACK').catch(()=>undefined);
        a.release();b.release();
      }
    });
    await pass('canonical idempotency replays exactly one audit event, different payload rejects',async()=>{
      const key=randomUUID().replaceAll('-','');
      const action='G16_FIN_QA_REPLAY';
      const run=(input:{branchId:string})=>scope(admin,shopA,async tx=>g16Once(
        tx,owner,action,key,input,async()=>{
          const r=await tx.query(`INSERT INTO audit_events
            (shop_id,user_id,action,detail) VALUES($1,$2,$3,'{}'::jsonb) RETURNING id`,
            [shopA,ownerA,action]);
          return {auditId:String(r.rows[0].id)};
        }
      ));
      const first=await run({branchId:branchA});
      const second=await run({branchId:branchA});
      assert.equal(first.replayed,false);
      assert.equal(second.replayed,true);
      assert.equal(first.auditId,second.auditId);
      await assert.rejects(run({branchId:branchB}),/G16_IDEMPOTENCY_MISMATCH/);
      const tally=await scope(admin,shopA,tx=>tx.query(`SELECT COUNT(*)::int AS n
        FROM audit_events WHERE shop_id=$1 AND action=$2`,[shopA,action]));
      assert.equal(tally.rows[0].n,1);
    });
    await pass('report-to-source money rows parity in both branches',async()=>{
      for(const branchId of [branchA,branchB]){
        const report=await scope(app,shopA,tx=>g16FinanceSummaryTx(tx,owner,branchId));
        const raw=await scope(app,shopA,tx=>tx.query(`SELECT
          (SELECT COALESCE(SUM(total_minor),0)::text FROM invoices
           WHERE shop_id=$1 AND issue_branch_id=$2
             AND status IN ('POSTED','REFUNDED')) AS billed,
          (SELECT COALESCE(SUM(amount_minor),0)::text FROM invoice_payments
           WHERE shop_id=$1 AND collected_branch_id=$2
             AND method<>'EXCHANGE_CREDIT') AS collected,
          (SELECT COALESCE(SUM(amount_minor),0)::text FROM refund_records
           WHERE shop_id=$1 AND refund_branch_id=$2
             AND method<>'EXCHANGE_CREDIT') AS refunded`,[shopA,branchId]));
        assert.equal(report.issuedMinor,raw.rows[0].billed);
        assert.equal(report.collectedMinor,raw.rows[0].collected);
        assert.equal(report.refundedMinor,raw.rows[0].refunded);
      }
    });
    await pass('helper resolves owner selected branch and retains origin',async()=>{
      const a=await scope(app,shopA,tx=>g16ResolveFinanceOriginTx(tx,owner,
        {kind:'INVOICE_ISSUE',branchId:branchA,stockKind:'NON_STOCK',sourceLocationIds:[]}));
      assert.equal(a,branchA);
    });
    console.log('G16-FIN PG18 TOTAL',checks);
  }finally{
    await Promise.allSettled([app.end(),admin.end()]);
  }
}
await main();
