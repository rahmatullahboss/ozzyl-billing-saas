/**
 * G11-Coupon065 independent disposable PostgreSQL 18 acceptance.
 * Run ONLY from an exact GitHub task SHA with G11_COUPON065_LOCAL_ONLY=YES.
 * Uses a fresh Docker container/loopback port and synthetic shops/customers.
 * Supports the 60-file historical source or the 61-file reviewed release candidate;
 * never touches production.
 */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {expectedCouponLedger} from './g11-coupon065-ledger-proof.mjs';
import pg from 'pg';

assert.equal(process.env.G11_COUPON065_LOCAL_ONLY,'YES');
assert.ok(!process.env.CI&&!process.env.GITHUB_ACTIONS);
assert.notEqual(process.env.NODE_ENV,'production');
assert.match(process.env.G11_COUPON065_EXPECTED_SHA??'',/^[0-9a-f]{40}$/);
function exec(bin,args,env=process.env,timeout=100000){
  const x=spawnSync(bin,args,{encoding:'utf8',env,timeout,maxBuffer:3*1024*1024});
  return {code:x.status,error:x.error?.code,stdout:x.stdout??'',stderr:x.stderr??''};
}
function required(bin,args,env=process.env){
  const r=exec(bin,args,env,60000);
  assert.equal(r.code,0,'LOCAL_COMMAND_FAILED: '+bin+' '+args[0]);
  return r.stdout.trim();
}
assert.equal(required('git',['rev-parse','HEAD']),process.env.G11_COUPON065_EXPECTED_SHA);
const sourceProof=await expectedCouponLedger(fileURLToPath(new URL('..',import.meta.url)));
const registered=sourceProof.sourceCandidateRegistered;
const id=randomBytes(6).toString('hex'),container='ozzyl-g11-coupon065-'+id;
const ownerPass=randomBytes(20).toString('hex'),appPass=randomBytes(20).toString('hex');
const writerPass=randomBytes(20).toString('hex'),writerRole='ozzyl_coupon_qa_'+id;
const dbName='ozzyl_billing';
let started=false,owner,app,writer,other,httpApp=null,stage='START',closeCouponPool=null,closeGenericPool=null;
const report={status:'G11_COUPON065_QA_HOLD',productionDatabaseMutated:false,
  migrationAppliedToProduction:false,sourceSha:process.env.G11_COUPON065_EXPECTED_SHA};
const expectedReject=async(client,sql,args=[],expected='23514',inTx=false)=>{
  if(inTx)await client.query('SAVEPOINT negative_probe');
  let code='';
  try{await client.query(sql,args);}catch(e){code=e.code??'';}
  if(inTx)await client.query('ROLLBACK TO SAVEPOINT negative_probe');
  assert.equal(code,expected,'unexpected SQL guard result');
};
try{
  stage='DOCKER_CREATE';
  required('docker',['run','-d','--rm','--pull=never','--name',container,
    '--label','ozzyl.qa=g11_coupon065','--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1536m','-e','POSTGRES_USER=ozzyl_owner',
    '-e','POSTGRES_DB='+dbName,'-e','POSTGRES_PASSWORD='+ownerPass,
    'postgres:18-alpine']);
  started=true;
  const port=/127\.0\.0\.1:(\d+)/.exec(required('docker',['port',container,'5432/tcp']))?.[1];
  assert.ok(port);
  const base='127.0.0.1:'+port+'/'+dbName;
  const ownerUrl='postgres://ozzyl_owner:'+ownerPass+'@'+base;
  const appUrl='postgres://ozzyl_app:'+appPass+'@'+base;
  const writerUrl='postgres://'+writerRole+':'+writerPass+'@'+base;
  const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,DATABASE_URL:appUrl,
    DATABASE_APP_PASSWORD:appPass,AUTH_SESSION_DATABASE_URL:'',
    AUTH_CONTROL_DATABASE_URL:'',CONSENT_WRITER_DATABASE_URL:'',
    CASH_REFUND_DATABASE_URL:'',DEALER_PLATFORM_ENABLED:'false',DEALER_DATABASE_URL:''};
  stage='PG18_STARTUP';
  for(let i=0;i<80;i++){
    try{owner=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1300});
      await owner.connect();break;}
    catch{await owner?.end().catch(()=>undefined);owner=null;
      await new Promise(r=>setTimeout(r,150));}
  }
  assert.ok(owner,'local PG18 unavailable');
  assert.ok(Number((await owner.query('SHOW server_version_num')).rows[0].server_version_num)>=180000);
  stage='MIGRATE_CANONICAL_SOURCE';
  const extract=r=>r.stdout.split('\n').map(x=>{try{return JSON.parse(x);}catch{return null;}})
    .find(x=>x?.status==='MIGRATION_PASS');
  const first=exec(process.execPath,['--import','tsx','src/migrate.ts'],env);
  assert.equal(first.code,0,'current canonical migration apply');
  assert.equal(extract(first)?.ledgerEntries,sourceProof.manifestCount);
  const replay=exec(process.execPath,['--import','tsx','src/migrate.ts'],env);
  assert.equal(replay.code,0,'current canonical migration replay');
  assert.equal(extract(replay)?.applied,0);
  assert.equal(extract(replay)?.skipped,sourceProof.manifestCount);
  stage='APPLY_CANDIDATE_065';
  const sql=await readFile(new URL('../sql/065_g11_coupon_financial_ledger.sql',import.meta.url),'utf8');
  // In the reviewed 61-file source, the actual canonical migrator already
  // installed pinned 065. Historical 60-source QA still applies it here.
  if(!registered){
    await owner.query('BEGIN');
    try{await owner.query(sql);await owner.query('COMMIT');}
    catch(e){await owner.query('ROLLBACK');throw e;}
  }
  const permissions=await owner.query(`SELECT
    (SELECT count(*) FROM pg_class c WHERE c.relname LIKE 'g11_coupon_%' AND
       c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity)::int AS forced,
    has_any_column_privilege('ozzyl_app','g11_coupon_offers','INSERT') AS app_offers,
    has_any_column_privilege('ozzyl_app','g11_coupon_redemptions','INSERT') AS app_claims,
    has_any_column_privilege('ozzyl_app','g11_coupon_reversals','INSERT') AS app_reversals,
    pg_has_role('ozzyl_app','ozzyl_coupon_writer','MEMBER') AS app_member,
    has_any_column_privilege('ozzyl_coupon_writer','g11_coupon_redemptions','INSERT') AS writer_claims`);
  assert.deepEqual(Object.values(permissions.rows[0]),[3,false,false,false,false,true]);
  stage='SYNTHETIC_SHOPS';
  const user=randomUUID(),secondOwner=randomUUID(),shop=randomUUID(),foreignShop=randomUUID(),
    customer=randomUUID(),otherCustomer=randomUUID(),foreignCustomer=randomUUID();
  await owner.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
    VALUES($1,$2,'Coupon QA Owner','synthetic',now()),($3,$4,'Foreign QA Owner','synthetic',now())`,
    [user,'coupon-'+id+'@example.invalid',secondOwner,'foreign-'+id+'@example.invalid']);
  await owner.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
    VALUES($1,$2,'Coupon Shop',$3,now()+interval '90 days'),
          ($4,$5,'Foreign Shop',$6,now()+interval '90 days')`,
    [shop,'coupon-'+id,user,foreignShop,'foreign-'+id,secondOwner]);
  await owner.query(`INSERT INTO memberships(shop_id,user_id,role,active)
    VALUES($1,$2,'OWNER',true),($3,$4,'OWNER',true)`,
    [shop,user,foreignShop,secondOwner]);
  await owner.query(`INSERT INTO customers(id,shop_id,name,phone,active)
    VALUES($1,$2,'Coupon Buyer','+8801712345678',true),
          ($3,$2,'Second Buyer','+8801712345679',true),
          ($4,$5,'Foreign Buyer','+8801712345680',true)`,
    [customer,shop,otherCustomer,foreignCustomer,foreignShop]);
  await owner.query('CREATE ROLE '+writerRole+
    " LOGIN INHERIT PASSWORD '"+writerPass+
    "' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS");
  await owner.query('GRANT ozzyl_app TO '+writerRole+' WITH INHERIT TRUE, SET FALSE');
  await owner.query('GRANT ozzyl_coupon_writer TO '+writerRole+' WITH INHERIT TRUE, SET FALSE');
  app=new pg.Client({connectionString:appUrl});
  writer=new pg.Client({connectionString:writerUrl});
  other=new pg.Client({connectionString:writerUrl});
  await app.connect();await writer.connect();await other.connect();
  const owned=(await owner.query(`SELECT rolcanlogin,rolsuper,rolbypassrls FROM pg_roles
    WHERE rolname='ozzyl_coupon_writer'`)).rows[0];
  assert.deepEqual(Object.values(owned),[false,false,false]);
  stage='GENERIC_APP_FORGERY';
  await expectedReject(app,`INSERT INTO g11_coupon_offers(shop_id,code,created_by,active,
    discount_mode,discount_value,starts_at,ends_at,campaign_use_limit,customer_use_limit)
    VALUES($1,'FORGED_COUPON',$2,true,'FIXED_MINOR',1000,now(),now()+interval '10 days',1,1)`,
    [shop,user],'42501');

  const offerResult=await owner.query(`INSERT INTO g11_coupon_offers
    (shop_id,code,created_by,active,discount_mode,discount_value,
     starts_at,ends_at,campaign_use_limit,customer_use_limit)
    VALUES($1,'G11QAONE',$2,false,'FIXED_MINOR',1000,
      now()-interval '1 day',now()+interval '10 days',1,1)
    RETURNING id`,[shop,user]);
  const offerId=offerResult.rows[0].id;
  const foreignOffer=(await owner.query(`INSERT INTO g11_coupon_offers
    (shop_id,code,created_by,active,discount_mode,discount_value,
     starts_at,ends_at,campaign_use_limit,customer_use_limit)
    VALUES($1,'G11FOREIGN',$2,false,'FIXED_MINOR',1000,
      now()-interval '1 day',now()+interval '10 days',1,1)
    RETURNING id`,[foreignShop,secondOwner])).rows[0].id;
  await owner.query('UPDATE g11_coupon_offers SET active=TRUE WHERE id=ANY($1::uuid[])',
    [[offerId,foreignOffer]]);
  const makeInvoice=async(customerId,invoiceNo)=>{
    const r=await owner.query(`INSERT INTO invoices
      (shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,customer_id,
       discount_minor,discount_mode,discount_rate_bps)
      VALUES($1,$2,$3,9000,9000,$4,1000,'FIXED',0) RETURNING id`,
      [shop,invoiceNo,user,customerId]);
    return r.rows[0].id;
  };
  const invoice1=await makeInvoice(customer,1),invoice2=await makeInvoice(otherCustomer,2);
  const insert=`INSERT INTO g11_coupon_redemptions
      (shop_id,offer_id,customer_id,invoice_id,actor_user_id,idem_key,
       request_fingerprint,discount_minor)
      VALUES($1,$2,$3,$4,$5,$6,$7,1000) RETURNING id`;
  const scoped=async(db,work)=>{
    await db.query('BEGIN');
    await db.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
    try{const v=await work(db);await db.query('COMMIT');return v;}
    catch(e){await db.query('ROLLBACK');throw e;}
  };
  stage='ONE_USE_CONCURRENT_RACE';
  const claim=(db,invoice,who,key)=>scoped(db,tx=>tx.query(insert,
    [shop,offerId,who,invoice,user,key,'c'.repeat(64)]));
  const claims=await Promise.allSettled([
    claim(writer,invoice1,customer,'g11_qa_claim_one_a'),
    claim(other,invoice2,otherCustomer,'g11_qa_claim_two_b')
  ]);
  assert.equal(claims.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(claims.filter(x=>x.status==='rejected').length,1);
  assert.equal(claims.find(x=>x.status==='rejected')?.reason?.code,'23514');
  const winning=claims[0].status==='fulfilled'
    ?{invoice:invoice1,who:customer,receipt:claims[0].value.rows[0].id}
    :{invoice:invoice2,who:otherCustomer,receipt:claims[1].value.rows[0].id};
  assert.equal(Number((await owner.query('SELECT count(*)::int AS n FROM g11_coupon_redemptions')).rows[0].n),1);
  stage='FORCE_RLS_AND_IMMUTABILITY';
  await scoped(writer,async tx=>{
    assert.equal((await tx.query('SELECT id FROM g11_coupon_offers WHERE id=$1',[foreignOffer])).rowCount,0);
    await expectedReject(tx,`INSERT INTO g11_coupon_redemptions
      (shop_id,offer_id,customer_id,invoice_id,actor_user_id,idem_key,request_fingerprint,discount_minor)
      VALUES($1,$2,$3,$4,$5,$6,$7,1000)`,
      [foreignShop,foreignOffer,foreignCustomer,winning.invoice,user,
       'g11_qa_foreign_claim','a'.repeat(64)],'23514',true);
    await expectedReject(tx,'DELETE FROM g11_coupon_redemptions WHERE id=$1',[winning.receipt],'42501',true);
  }).catch(e=>{if(e?.code==='25P02')throw Error('PG_TRANSACTION_ABORTED_ON_NEGATIVE_PROBE');throw e});
  // The previous intentional errors are checked outside a fresh transaction to
  // avoid PG aborted-transaction state leaking to the remaining assertions.
  await expectedReject(owner,'UPDATE g11_coupon_redemptions SET discount_minor=1 WHERE id=$1',
    [winning.receipt]);
  stage='VERIFIED_FULL_REFUND_RESTORE';
  const repository=await import('../src/g11-coupon-pg-repository.js');
  const actor={shopId:shop,userId:user,role:'OWNER'};
  const verified=await scoped(writer,async tx=>{
    await tx.query("UPDATE invoices SET status='REFUNDED' WHERE shop_id=$1 AND id=$2",
      [shop,winning.invoice]);
    const refund=(await tx.query(`INSERT INTO refund_records
      (shop_id,invoice_id,actor_user_id,original_cashier_user_id,
       amount_minor,method,reason)
      VALUES($1,$2,$3,$3,9000,'CASH','Synthetic full refund proof') RETURNING id`,
      [shop,winning.invoice,user])).rows[0].id;
    await expectedReject(tx,`INSERT INTO g11_coupon_reversals
      (shop_id,redemption_id,invoice_id,reversal_event_id,reversal_type,credited_minor)
      VALUES($1,$2,$3,$4,'FULL_RETURN',1000)`,
      [shop,winning.receipt,winning.invoice,randomUUID()],'23514',true);
    return repository.recordG11CouponReversalTx(tx,actor,{
      redemptionId:winning.receipt,invoiceId:winning.invoice,
      reversalEventId:refund,kind:'FULL_RETURN'
    });
  });
  assert.equal(verified.creditMinor,'1000');
  assert.equal(verified.plan?.restoredUsage,true);
  await expectedReject(owner,`UPDATE g11_coupon_reversals SET credited_minor=1
    WHERE redemption_id=$1`,[winning.receipt]);
  const next=await makeInvoice(winning.who,3);
  const again=await claim(writer,next,winning.who,'g11_qa_restored_one');
  assert.equal(again.rowCount,1,'full refund frees exactly one coupon use');
  await expectedReject(owner,`UPDATE g11_coupon_offers SET discount_value=5
    WHERE id=$1`,[offerId]);
  stage='REAL_REPOSITORY_DRAFT_AND_LOCKED_QUOTE';
  const now=Date.now();
  const rule={code:'G11REALREPO',discountMode:'FIXED_MINOR',discountValue:'1000',
    minimumSubtotalMinor:'100',maximumCouponDiscountMinor:null,
    startsAt:new Date(now-86400000).toISOString(),
    endsAt:new Date(now+10*86400000).toISOString(),
    campaignUseLimit:'2',customerUseLimit:'1'};
  const draft=await scoped(writer,tx=>repository.issueG11CouponOfferTx(tx,actor,rule));
  assert.equal(draft.active,false,'new draft must not be activated silently');
  const pricing={code:rule.code,customerId:customer,
    authoritativeSubtotalMinor:'10000',
    authoritativeEligibleSubtotalMinor:'10000',
    existingManualDiscountMinor:'0'};
  await assert.rejects(
    ()=>scoped(writer,tx=>repository.quoteG11CouponInCheckoutTx(tx,actor,pricing)),
    /G11_COUPON_NOT_AVAILABLE/);
  const enabled=await scoped(writer,tx=>repository.activateG11CouponOfferTx(tx,actor,draft.id));
  assert.equal(enabled.active,true);
  const preview=await scoped(writer,tx=>repository.quoteG11CouponInCheckoutTx(tx,actor,pricing));
  assert.equal(preview.quote.eligible,true);
  assert.equal(preview.quote.discountMinor,'1000');
  assert.equal(preview.offer.code,rule.code);
  const repoInvoice=await makeInvoice(customer,4);
  const repoClaim=await scoped(writer,tx=>repository.recordG11CouponRedemptionTx(tx,
    actor,{shopId:shop,customerId:customer,code:rule.code,
      idempotencyKey:'g11_repo_same_invoice_001'},
    draft.id,repoInvoice,preview.quote.discountMinor));
  assert.match(repoClaim,/^[a-f0-9-]{36}$/i);
  await scoped(writer,tx=>repository.closeG11CouponOfferTx(tx,actor,draft.id));
  await assert.rejects(
    ()=>scoped(writer,tx=>repository.activateG11CouponOfferTx(tx,actor,draft.id)),
    /G11_COUPON_ACTIVATION_DENIED/);
  await assert.rejects(
    ()=>scoped(writer,tx=>repository.quoteG11CouponInCheckoutTx(tx,actor,pricing)),
    /G11_COUPON_NOT_AVAILABLE/);
  stage='CANONICAL_PARTIAL_RETURN_PROPORTIONAL_CREDITS';
  const partialRule={...rule,code:'G11PARTIAL',campaignUseLimit:'1',
    customerUseLimit:'1'};
  const partialDraft=await scoped(writer,tx=>
    repository.issueG11CouponOfferTx(tx,actor,partialRule));
  await scoped(writer,tx=>repository.activateG11CouponOfferTx(
    tx,actor,partialDraft.id));
  const tracked=(await owner.query(`INSERT INTO invoices
    (shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,customer_id,
     customer_name,customer_phone,discount_minor,discount_mode,discount_rate_bps,
     tracked_order,handover_method,delivery_stage)
    VALUES($1,5,$2,9000,9000,$3,'Coupon Buyer','+8801712345678',
      1000,'FIXED',0,TRUE,'PICKUP_LATER','PENDING') RETURNING id`,
    [shop,user,customer])).rows[0].id;
  await owner.query(`INSERT INTO invoice_lines
    (shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor)
    VALUES($1,$2,1,'Synthetic tracked item',1,10000,10000)`,[shop,tracked]);
  const partClaim=await scoped(writer,tx=>repository.recordG11CouponRedemptionTx(tx,
    actor,{shopId:shop,customerId:customer,code:partialRule.code,
      idempotencyKey:'g11_partial_claim_001'},partialDraft.id,tracked,'1000'));
  const makePartial=async(credit,terminal=false,probe=false)=>
    scoped(writer,async tx=>{
      const p=await tx.query(`INSERT INTO invoice_order_partial_returns
        (shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason)
        VALUES($1,$2,$3,$4,$4,'Synthetic inspected partial return')
        RETURNING id`,[shop,tracked,user,credit]);
      await tx.query(`INSERT INTO refund_records
        (shop_id,invoice_id,actor_user_id,original_cashier_user_id,
         partial_return_id,amount_minor,method,reason)
        VALUES($1,$2,$3,$3,$4,$5,'CASH','Synthetic partial return refund')`,
        [shop,tracked,user,p.rows[0].id,credit]);
      if(terminal)await tx.query(
        "UPDATE invoices SET status='REFUNDED' WHERE shop_id=$1 AND id=$2",
        [shop,tracked]);
      if(probe)await expectedReject(tx,`INSERT INTO g11_coupon_reversals
        (shop_id,redemption_id,invoice_id,reversal_event_id,reversal_type,credited_minor)
        VALUES($1,$2,$3,$4,'PARTIAL_RETURN',500)`,
        [shop,partClaim,tracked,p.rows[0].id],'23514',true);
      const result=await repository.recordG11CouponReversalTx(tx,actor,{
        redemptionId:partClaim,invoiceId:tracked,
        reversalEventId:p.rows[0].id,kind:'PARTIAL_RETURN'
      });
      return {id:p.rows[0].id,result};
    });
  // Direct app-role partial return without coupon compensation must fail at
  // deferred COMMIT and leave original tracked invoice history untouched.
  let rawPartialCode='';
  try{
    await scoped(app,tx=>tx.query(`INSERT INTO invoice_order_partial_returns
      (shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason)
      VALUES($1,$2,$3,3000,0,'Forged missing coupon reversal')`,
      [shop,tracked,user]));
  }catch(e){rawPartialCode=e?.code??'';}
  assert.equal(rawPartialCode,'23514',
    'partial return without coupon reversal must rollback at commit');
  const countAfterDenied=await owner.query(`SELECT COUNT(*)::int AS n
    FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2`,
    [shop,tracked]);
  assert.equal(countAfterDenied.rows[0].n,0);
  const {id:part1,result:partial1}=await makePartial(3000,false,true);
  assert.equal(partial1.creditMinor,'333');
  assert.equal(partial1.plan?.restoredUsage,false);
  const {id:part2,result:partial2}=await makePartial(6000,true);
  assert.equal(partial2.creditMinor,'667');
  assert.equal(partial2.plan?.restoredUsage,true);
  const recoveredInvoice=await makeInvoice(customer,6);
  const recycled=await scoped(writer,tx=>repository.recordG11CouponRedemptionTx(
    tx,actor,{shopId:shop,customerId:customer,code:partialRule.code,
      idempotencyKey:'g11_partial_restored_002'},partialDraft.id,recoveredInvoice,'1000'));
  assert.match(recycled,/^[a-f0-9-]{36}$/i);
  stage='ONE_POOL_ATOMIC_INVOICE_AND_COUPON_ROLLBACK';
  process.env.G11_COUPON_CHECKOUT_DATABASE_URL=writerUrl;
  process.env.DATABASE_URL=appUrl;
  process.env.DATABASE_OWNER_URL=ownerUrl;
  process.env.G11_COUPON065_LOCAL_ONLY='YES';
  const {scopedG11CouponCheckoutTx,closeG11CouponPoolForLocalQa}=
    await import('../src/g11-coupon-checkout-db.js');
  closeCouponPool=closeG11CouponPoolForLocalQa;
  const atomicRule={...rule,code:'G11ATOMIC',campaignUseLimit:'1',
    customerUseLimit:'1'};
  const atomicDraft=await scoped(writer,tx=>
    repository.issueG11CouponOfferTx(tx,actor,atomicRule));
  await scoped(writer,tx=>repository.activateG11CouponOfferTx(tx,actor,atomicDraft.id));
  const atomicPost=async(forceRollback)=>{
    return scopedG11CouponCheckoutTx(shop,async tx=>{
      const quote=await repository.quoteG11CouponInCheckoutTx(tx,actor,{
        code:atomicRule.code,customerId:customer,
        authoritativeSubtotalMinor:'10000',
        authoritativeEligibleSubtotalMinor:'10000',
        existingManualDiscountMinor:'0'});
      assert.equal(quote.quote.discountMinor,'1000');
      const newInvoice=await tx.query(`INSERT INTO invoices
        (shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,
         customer_id,discount_minor,discount_mode)
        VALUES($1,7,$2,9000,9000,$3,1000,'FIXED') RETURNING id`,
        [shop,user,customer]);
      const invoiceId=newInvoice.rows[0].id;
      const receiptId=await repository.recordG11CouponRedemptionTx(tx,
        actor,{shopId:shop,customerId:customer,code:atomicRule.code,
          idempotencyKey:'g11_atomic_checkout_001'},atomicDraft.id,invoiceId,'1000');
      assert.match(receiptId,/^[a-f0-9-]{36}$/i);
      if(forceRollback)throw Error('G11_SYNTHETIC_ROLLBACK_AFTER_RECEIPT');
      return {invoiceId,receiptId};
    });
  };
  await assert.rejects(()=>atomicPost(true),/G11_SYNTHETIC_ROLLBACK_AFTER_RECEIPT/);
  assert.equal((await owner.query(`SELECT COUNT(*)::int AS n FROM invoices
    WHERE shop_id=$1 AND invoice_no=7`,[shop])).rows[0].n,0);
  assert.equal((await owner.query(`SELECT COUNT(*)::int AS n FROM g11_coupon_redemptions
    WHERE shop_id=$1 AND offer_id=$2`,[shop,atomicDraft.id])).rows[0].n,0);
  const committed=await atomicPost(false);
  assert.ok(committed.invoiceId&&committed.receiptId);
  assert.equal((await owner.query(`SELECT COUNT(*)::int AS n FROM invoices
    WHERE shop_id=$1 AND invoice_no=7`,[shop])).rows[0].n,1);
  assert.equal((await owner.query(`SELECT COUNT(*)::int AS n FROM g11_coupon_redemptions
    WHERE shop_id=$1 AND offer_id=$2`,[shop,atomicDraft.id])).rows[0].n,1);
  stage='PG18_CANDIDATE_DB_DUMP_RESTORE';
  const restoreName='ozzyl_g11_coupon_restore_'+id;
  await owner.query('CREATE DATABASE "'+restoreName+'"');
  const dumped=spawnSync('docker',['exec',container,
    'pg_dump','-U','ozzyl_owner','-Fc','--no-acl',dbName],
    {encoding:null,maxBuffer:12*1024*1024,timeout:30000});
  assert.equal(dumped.status,0,'candidate PostgreSQL dump failed');
  assert.ok(dumped.stdout?.length>200);
  const restored=spawnSync('docker',['exec','-i',container,
    'pg_restore','-U','ozzyl_owner','--no-owner','--no-acl',
    '-d',restoreName],
    {input:dumped.stdout,encoding:'utf8',maxBuffer:512*1024,timeout:45000});
  assert.equal(restored.status,0,'candidate PostgreSQL restore failed');
  const restoredOwnerUrl='postgres://ozzyl_owner:'+ownerPass+
    '@127.0.0.1:'+port+'/'+restoreName;
  const restoredDb=new pg.Client({connectionString:restoredOwnerUrl});
  try{
    await restoredDb.connect();
    const baseline=await restoredDb.query(
      'SELECT COUNT(*)::int AS n FROM schema_migrations');
    assert.equal(baseline.rows[0].n,sourceProof.manifestCount);
    const restoredCounts=await restoredDb.query(`SELECT
      (SELECT COUNT(*)::int FROM g11_coupon_offers) AS offers,
      (SELECT COUNT(*)::int FROM g11_coupon_redemptions) AS claims,
      (SELECT COUNT(*)::int FROM g11_coupon_reversals) AS reversals,
      (SELECT COUNT(*)::int FROM pg_class
       WHERE relname IN ('g11_coupon_offers','g11_coupon_redemptions','g11_coupon_reversals')
         AND relrowsecurity AND relforcerowsecurity) AS forced`);
    const sourceCounts=await owner.query(`SELECT
      (SELECT COUNT(*)::int FROM g11_coupon_offers) AS offers,
      (SELECT COUNT(*)::int FROM g11_coupon_redemptions) AS claims,
      (SELECT COUNT(*)::int FROM g11_coupon_reversals) AS reversals,
      (SELECT COUNT(*)::int FROM pg_class
       WHERE relname IN ('g11_coupon_offers','g11_coupon_redemptions','g11_coupon_reversals')
         AND relrowsecurity AND relforcerowsecurity) AS forced`);
    assert.deepEqual(restoredCounts.rows[0],sourceCounts.rows[0]);
    assert.equal(restoredCounts.rows[0].forced,3);
    report.candidateDumpRestorePass=true;
    report.restoredCouponEvidenceCounts=restoredCounts.rows[0];
  }finally{await restoredDb.end().catch(()=>undefined);}

  stage='FASTIFY_HTTP_COUPON_BILL_REFUND_VOID';
  // Exercise production HTTP topology: only the setup migrator ever needs
  // DATABASE_OWNER_URL. A running Fastify application must NOT receive it.
  delete process.env.DATABASE_OWNER_URL;
  assert.equal(process.env.DATABASE_OWNER_URL,undefined);
  report.ownerDbCredentialAbsentFromHttpRuntime=true;
  // Earlier synthetic repository tests hand-insert invoice numbers 1..7.
  // Align the QA-only canonical sequence before exercising the REAL route.
  await owner.query(`INSERT INTO invoice_sequences(shop_id,last_number)
    VALUES($1,7) ON CONFLICT(shop_id) DO UPDATE SET
    last_number=GREATEST(invoice_sequences.last_number,EXCLUDED.last_number)`,
    [shop]);
  process.env.G11_COUPON_LEDGER_PRESENT='true';
  process.env.G11_COUPON_POSTING_ENABLED='true';
  process.env.G11_COUPON_MANAGEMENT_ENABLED='true';
  const sessionToken=randomBytes(32).toString('base64url');
  await owner.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
    VALUES($1,$2,now()+interval '1 day')`,
    [createHash('sha256').update(sessionToken).digest('hex'),user]);
  const {buildApp}=await import('../src/app.js');
  const {pool:genericPool}=await import('../src/db.js');
  closeGenericPool=()=>genericPool.end();
  httpApp=await buildApp();
  const url='/api/shops/'+shop+'/bills';
  const headers={'x-ozzyl-client':'1','content-type':'application/json',
    cookie:'ozzyl_session='+sessionToken};
  const body={customer:{id:customer,name:'Coupon Buyer',phone:'+8801712345678'},
    lines:[{description:'Synthetic item',quantity:'1',unitPriceMinor:10000}],
    payments:[{method:'MANUAL_BANK',amountMinor:9000}],couponCode:'G11HTTP'};
  const httpRule={...rule,code:'G11HTTP',campaignUseLimit:'1',customerUseLimit:'1'};
  const httpDraft=await scoped(writer,tx=>
    repository.issueG11CouponOfferTx(tx,actor,httpRule));
  await scoped(writer,tx=>repository.activateG11CouponOfferTx(tx,actor,httpDraft.id));
  const request=async(method,path,payload,key=null)=>{
    const reply=await httpApp.inject({method,url:path,payload,
      headers:{...headers,...(key?{'idempotency-key':key}:{})}});
    return reply;
  };
  stage='OWNER_COUPON_MANAGEMENT_HTTP_AND_CASHIER_PREVIEW';
  const couponsUrl='/api/shops/'+shop+'/g11/coupons';
  const newRule={...rule,code:'G11OWNERAPI',campaignUseLimit:'3',
    customerUseLimit:'2'};
  const createdOffer=await request('POST',couponsUrl,newRule);
  assert.equal(createdOffer.statusCode,201,
    'owner coupon draft create: '+createdOffer.body.slice(0,450));
  const ownerDraft=createdOffer.json().offer;
  assert.equal(ownerDraft.active,false);
  const foreignOwnerView=await request('GET',
    '/api/shops/'+foreignShop+'/g11/coupons');
  assert.equal(foreignOwnerView.statusCode,403,'other shop owner list denied');
  const allOffers=await request('GET',couponsUrl);
  assert.equal(allOffers.statusCode,200);
  assert.equal(allOffers.json().available,true);
  assert.ok(allOffers.json().offers.some(x=>x.code==='G11OWNERAPI'));
  const ownerActivation=await request('POST',
    couponsUrl+'/'+ownerDraft.id+'/activate',{});
  assert.equal(ownerActivation.statusCode,200,
    'owner activation: '+ownerActivation.body.slice(0,450));
  assert.equal(ownerActivation.json().offer.active,true);
  const draftQuote=await request('POST',couponsUrl+'/quote',{
    customerId:customer,couponCode:'G11OWNERAPI',
    lines:[{description:'Synthetic item',quantity:'1',unitPriceMinor:10000}]
  });
  assert.equal(draftQuote.statusCode,200,
    'cashier quote: '+draftQuote.body.slice(0,450));
  assert.equal(draftQuote.json().discountMinor,'1000');
  assert.equal(draftQuote.json().subtotalMinor,10000);
  assert.equal(draftQuote.json().notFinal,true);
  const closeOffer=await request('POST',couponsUrl+'/'+ownerDraft.id+'/close',{});
  assert.equal(closeOffer.statusCode,200);
  const reopenOffer=await request('POST',
    couponsUrl+'/'+ownerDraft.id+'/activate',{});
  assert.equal(reopenOffer.statusCode,409,'closed coupon cannot reopen');
  const cashierId=randomUUID();
  const cashierToken=randomBytes(32).toString('base64url');
  await owner.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
    VALUES($1,$2,'Coupon QA Cashier','synthetic',now())`,
    [cashierId,'cashier-'+id+'@example.invalid']);
  await owner.query(`INSERT INTO memberships(shop_id,user_id,role,active)
    VALUES($1,$2,'CASHIER',true)`,[shop,cashierId]);
  await owner.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
    VALUES($1,$2,now()+interval '1 day')`,
    [createHash('sha256').update(cashierToken).digest('hex'),cashierId]);
  const cashierHeaders={...headers,cookie:'ozzyl_session='+cashierToken};
  const cashierDenied=await httpApp.inject({method:'POST',
    url:couponsUrl,payload:newRule,headers:cashierHeaders});
  assert.equal(cashierDenied.statusCode,403,'cashier cannot issue Owner offer');
  const cashierList=await httpApp.inject({method:'GET',
    url:couponsUrl,headers:cashierHeaders});
  assert.equal(cashierList.statusCode,403,'cashier cannot see Owner offer list');
  const cashierQuote=await httpApp.inject({method:'POST',
    url:couponsUrl+'/quote',headers:cashierHeaders,payload:{
      customerId:customer,couponCode:'G11HTTP',
      lines:[{description:'Synthetic item',quantity:'1',unitPriceMinor:10000}]
    }});
  assert.equal(cashierQuote.statusCode,200,
    'authorized cashier quote: '+cashierQuote.body.slice(0,450));
  const missingId=await request('POST',couponsUrl+'/quote',{
    customerId:foreignCustomer,couponCode:'G11HTTP',
    lines:[{description:'Synthetic item',quantity:'1',unitPriceMinor:10000}]
  });
  assert.equal(missingId.statusCode,409,'cross-shop buyer quote denied');
  report.ownerCouponCreateActivateListCloseHttpPass=true;
  report.cashierOwnerMutationDenied=true;
  report.cashierScopedQuotePass=true;

  const bill1=await request('POST',url,body,'g11_http_sale_once_001');
  assert.equal(bill1.statusCode,201,'coupon bill: '+bill1.body.slice(0,450));
  const invoiceA=bill1.json().id;
  assert.equal(bill1.json().totalMinor,9000);
  const httpReplay=await request('POST',url,body,'g11_http_sale_once_001');
  assert.equal(httpReplay.statusCode,200,'coupon replay: '+httpReplay.body.slice(0,450));
  assert.equal(httpReplay.json().id,invoiceA);
  const mismatch=await request('POST',url,
    {...body,payments:[{method:'MANUAL_MOBILE',amountMinor:9000}]},
    'g11_http_sale_once_001');
  assert.equal(mismatch.statusCode,409,'idempotency drift');
  const firstReceipt=await owner.query(`SELECT count(*)::int AS n
    FROM g11_coupon_redemptions WHERE shop_id=$1 AND invoice_id=$2`,[shop,invoiceA]);
  assert.equal(firstReceipt.rows[0].n,1);
  const activeReceipt=await request('GET',url+'/'+invoiceA+'/receipt');
  assert.equal(activeReceipt.statusCode,200);
  assert.equal(activeReceipt.json().coupon?.code,'G11HTTP');
  assert.equal(activeReceipt.json().coupon?.appliedMinor,1000);
  assert.equal(activeReceipt.json().coupon?.creditedMinor,0);
  const httpRefund=await request('POST',url+'/'+invoiceA+'/refund',
    {confirmed:true,reason:'Synthetic full refund coupon',method:'MANUAL_BANK',
      expectedAmountMinor:9000},randomUUID());
  assert.equal(httpRefund.statusCode,201,'coupon refund: '+httpRefund.body.slice(0,450));
  const refunded=await owner.query(`SELECT count(*)::int AS n FROM
    g11_coupon_reversals v JOIN g11_coupon_redemptions r ON
      r.shop_id=v.shop_id AND r.id=v.redemption_id
    WHERE r.shop_id=$1 AND r.invoice_id=$2 AND v.credited_minor=1000`,
    [shop,invoiceA]);
  assert.equal(refunded.rows[0].n,1,'full refund must compensate coupon');
  const refundedReceipt=await request('GET',url+'/'+invoiceA+'/receipt');
  assert.equal(refundedReceipt.statusCode,200);
  assert.equal(refundedReceipt.json().coupon?.creditedMinor,1000);
  assert.equal(refundedReceipt.json().coupon?.remainingMinor,0);
  report.receiptCouponReadbackAndRefundPass=true;
  const bill2=await request('POST',url,body,'g11_http_sale_again_002');
  assert.equal(bill2.statusCode,201,'post-refund coupon: '+bill2.body.slice(0,450));
  const invoiceB=bill2.json().id;
  const voided=await request('POST',url+'/'+invoiceB+'/void',
    {reason:'Synthetic Owner coupon void'});
  assert.equal(voided.statusCode,200,'coupon owner void: '+voided.body.slice(0,450));
  const voidProof=await owner.query(`SELECT count(*)::int AS n FROM
    g11_coupon_reversals v JOIN g11_coupon_redemptions r ON
      r.shop_id=v.shop_id AND r.id=v.redemption_id
    WHERE r.shop_id=$1 AND r.invoice_id=$2 AND v.reversal_type='VOID'`,
    [shop,invoiceB]);
  assert.equal(voidProof.rows[0].n,1);
  process.env.G11_COUPON_POSTING_ENABLED='false';
  const rejected=await request('POST',url,body,'g11_http_disabled_003');
  assert.equal(rejected.statusCode,409,'coupon posting must fail closed');
  const statusDisabled=await request('GET',couponsUrl+'/status');
  assert.equal(statusDisabled.statusCode,200);
  assert.equal(statusDisabled.json().postingEnabled,false);
  assert.equal(statusDisabled.json().managementEnabled,true);
  const disabledQuote=await request('POST',couponsUrl+'/quote',{
    customerId:customer,couponCode:'G11HTTP',
    lines:[{description:'Synthetic item',quantity:'1',unitPriceMinor:10000}]
  });
  assert.equal(disabledQuote.statusCode,409,'quote must be disabled with posting');
  process.env.G11_COUPON_MANAGEMENT_ENABLED='false';
  const disabledManager=await request('GET',couponsUrl);
  assert.equal(disabledManager.statusCode,200);
  assert.deepEqual(disabledManager.json(),{available:false,offers:[]});
  const disabledIssue=await request('POST',couponsUrl,newRule);
  assert.equal(disabledIssue.statusCode,409,'Owner issuance must be disabled');
  const oldReceiptStillReadable=await request('GET',url+'/'+invoiceA+'/receipt');
  assert.equal(oldReceiptStillReadable.statusCode,200);
  assert.equal(oldReceiptStillReadable.json().coupon?.code,'G11HTTP');
  report.disabledManagementAndPostingFailClosed=true;
  const ordinary=await request('POST',url,
    {...body,couponCode:undefined,
      payments:[{method:'MANUAL_BANK',amountMinor:10000}]},
    'g11_http_normal_bill_004');
  assert.equal(ordinary.statusCode,201,
    'ordinary checkout regression: '+ordinary.body.slice(0,450));
  const ordinaryRefund=await request('POST',url+'/'+ordinary.json().id+'/refund',
    {confirmed:true,reason:'Ordinary refund regression',
      method:'MANUAL_BANK',expectedAmountMinor:10000},randomUUID());
  assert.equal(ordinaryRefund.statusCode,201,
    'ordinary refund regression: '+ordinaryRefund.body.slice(0,450));
  stage='SQL_FAIL_CLOSED_WITHOUT_COUPON_REVERSAL';
  // An operator disabling the runtime coupon-ledger flag must not permit
  // a generic SQL role to close an earlier coupon invoice without a matching
  // immutable reversal. A deferred constraint checks at COMMIT.
  let unbackedVoidCode='';
  try{
    await scoped(app,tx=>tx.query(
      "UPDATE invoices SET status='VOIDED' WHERE shop_id=$1 AND id=$2",
      [shop,recoveredInvoice]));
  }catch(e){unbackedVoidCode=e?.code??'';}
  assert.equal(unbackedVoidCode,'23514',
    'database must reject coupon invoice closure without reversal');
  const stillPosted=await owner.query(
    'SELECT status FROM invoices WHERE shop_id=$1 AND id=$2',[shop,recoveredInvoice]);
  assert.equal(stillPosted.rows[0].status,'POSTED');
  report.sqlCouponClosedWithoutReversalDenied=true;
  stage='TRACKED_RETURN_HTTP_COUPON_COMPENSATION';
  const today=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
  const tomorrow=new Date(Date.now()+30*3600_000).toISOString().slice(0,10);
  const newTracked=await request('POST','/api/shops/'+shop+'/orders',{
    customer:{id:customer,name:'Coupon Buyer',phone:'+8801712345678'},
    lines:[{description:'Synthetic unhanded tracked goods',
      quantity:'3',unitPriceMinor:3000,requiresDelivery:true}],
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:tomorrow,
    discount:{mode:'FIXED',amountMinor:1000},
    initialPayments:[{amountMinor:8000,method:'MANUAL_BANK',receivedOn:today}]
  },'g11_tracked_create_001');
  assert.equal(newTracked.statusCode,201,
    'tracked creation: '+newTracked.body.slice(0,500));
  const trackedId=newTracked.json().order?.invoiceId;
  assert.ok(trackedId);
  const trackedLine=(await owner.query(
    'SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',
    [shop,trackedId])).rows[0]?.id;
  assert.ok(trackedLine,'tracked invoice line missing');
  const trackedRule={...rule,code:'G11TRACKEDQA',campaignUseLimit:'1',
    customerUseLimit:'1'};
  const trackedDraft=await scoped(writer,tx=>repository.issueG11CouponOfferTx(
    tx,actor,trackedRule));
  await scoped(writer,tx=>repository.activateG11CouponOfferTx(tx,actor,trackedDraft.id));
  const trackedClaim=await scoped(writer,tx=>repository.recordG11CouponRedemptionTx(
    tx,actor,{shopId:shop,customerId:customer,code:trackedRule.code,
      idempotencyKey:'g11_tracked_synthetic_claim_001'},
    trackedDraft.id,trackedId,'1000'));
  assert.ok(trackedClaim);
  const trackedReturnUrl='/api/shops/'+shop+'/orders/'+trackedId+'/returns';
  const firstPayload={
    scope:'PARTIAL_ITEMS',confirmed:true,reason:'Synthetic 1 of 3 returned',
    expectedCreditMinor:2666,expectedCreditBeforeMinor:0,
    refundAmountMinor:2666,method:'MANUAL_BANK',
    items:[{invoiceLineId:trackedLine,quantity:'1',receivedQuantity:'0',
      restockable:false}]
  };
  // Simulate a badly configured release instance that temporarily thinks
  // the ledger is absent. The deferred DB guard must reject return+money
  // changes before COMMIT. The canonical event may then be safely retried.
  process.env.G11_COUPON_LEDGER_PRESENT='false';
  const misconfigured=await request('POST',trackedReturnUrl,
    firstPayload,'g11_tracked_partial_misconfigured_000');
  assert.equal(misconfigured.statusCode,422,
    'coupon-backed partial return must fail closed if ledger flag is lost');
  const untouched=await owner.query(`SELECT
    (SELECT COUNT(*)::int FROM invoice_order_partial_returns
      WHERE shop_id=$1 AND invoice_id=$2) AS returns,
    (SELECT status FROM invoices WHERE shop_id=$1 AND id=$2) AS invoice_status`,
    [shop,trackedId]);
  assert.equal(untouched.rows[0].returns,0);
  assert.equal(untouched.rows[0].invoice_status,'POSTED');
  process.env.G11_COUPON_LEDGER_PRESENT='true';

  const firstPartial=await request('POST',trackedReturnUrl,{
    scope:'PARTIAL_ITEMS',confirmed:true,reason:'Synthetic 1 of 3 returned',
    expectedCreditMinor:2666,expectedCreditBeforeMinor:0,
    refundAmountMinor:2666,method:'MANUAL_BANK',
    items:[{invoiceLineId:trackedLine,quantity:'1',receivedQuantity:'0',
      restockable:false}]
  },'g11_tracked_partial_001');
  assert.equal(firstPartial.statusCode,201,
    'partial 1 HTTP: '+firstPartial.body.slice(0,500));
  assert.equal(firstPartial.json().status,'POSTED');
  const claimPartial1=await owner.query(`SELECT credited_minor::text AS amount
    FROM g11_coupon_reversals WHERE shop_id=$1 AND
      redemption_id=$2 AND reversal_event_id=$3`,
    [shop,trackedClaim,firstPartial.json().returnId]);
  assert.equal(claimPartial1.rows[0]?.amount,'333');

  const secondPartial=await request('POST',trackedReturnUrl,{
    scope:'PARTIAL_ITEMS',confirmed:true,reason:'Synthetic remaining 2 returned',
    expectedCreditMinor:5334,expectedCreditBeforeMinor:2666,
    refundAmountMinor:5334,method:'MANUAL_BANK',
    items:[{invoiceLineId:trackedLine,quantity:'2',receivedQuantity:'0',
      restockable:false}]
  },'g11_tracked_partial_002');
  assert.equal(secondPartial.statusCode,201,
    'partial 2 HTTP: '+secondPartial.body.slice(0,500));
  assert.equal(secondPartial.json().status,'REFUNDED');
  const claimPartial2=await owner.query(`SELECT credited_minor::text AS amount
    FROM g11_coupon_reversals WHERE shop_id=$1 AND
      redemption_id=$2 AND reversal_event_id=$3`,
    [shop,trackedClaim,secondPartial.json().returnId]);
  assert.equal(claimPartial2.rows[0]?.amount,'667');
  const trackedReplay=await request('POST',trackedReturnUrl,{
    scope:'PARTIAL_ITEMS',confirmed:true,reason:'Synthetic remaining 2 returned',
    expectedCreditMinor:5334,expectedCreditBeforeMinor:2666,
    refundAmountMinor:5334,method:'MANUAL_BANK',
    items:[{invoiceLineId:trackedLine,quantity:'2',receivedQuantity:'0',
      restockable:false}]
  },'g11_tracked_partial_002');
  assert.equal(trackedReplay.statusCode,200);
  const claimTotal=await owner.query(`SELECT COUNT(*)::int AS entries,
    COALESCE(SUM(credited_minor),0)::text AS amount
    FROM g11_coupon_reversals WHERE shop_id=$1 AND redemption_id=$2`,
    [shop,trackedClaim]);
  assert.equal(claimTotal.rows[0].entries,2);
  assert.equal(claimTotal.rows[0].amount,'1000');
  stage='TRACKED_NO_COUPON_RETURN_REGRESSION';
  const ordinaryTracked=await request('POST','/api/shops/'+shop+'/orders',{
    customer:{id:customer,name:'Coupon Buyer',phone:'+8801712345678'},
    lines:[{description:'Ordinary unhanded tracked goods',
      quantity:'2',unitPriceMinor:3000,requiresDelivery:true}],
    handoverMethod:'PICKUP_LATER',expectedDeliveryOn:tomorrow,
    initialPayments:[{amountMinor:6000,method:'MANUAL_BANK',receivedOn:today}]
  },'g11_ordinary_tracked_create_001');
  assert.equal(ordinaryTracked.statusCode,201,
    'ordinary tracked create: '+ordinaryTracked.body.slice(0,450));
  const ordinaryTrackedId=ordinaryTracked.json().order?.invoiceId;
  assert.ok(ordinaryTrackedId);
  const ordinaryTrackedRefund=await request('POST',
    '/api/shops/'+shop+'/orders/'+ordinaryTrackedId+'/returns',{
      scope:'FULL_UNDELIVERED',confirmed:true,
      reason:'Ordinary untouched tracked return',
      expectedCreditMinor:6000,refundAmountMinor:6000,method:'MANUAL_BANK'
    },'g11_ordinary_tracked_return_001');
  assert.equal(ordinaryTrackedRefund.statusCode,201,
    'ordinary tracked refund: '+ordinaryTrackedRefund.body.slice(0,450));
  assert.equal(ordinaryTrackedRefund.json().status,'REFUNDED');
  stage='SUB_POISHA_COUPON_PARTIAL_RETURN_ZERO_CREDIT';
  // A 1-poisha coupon on a 9,000-poisha net tracked invoice cannot allocate
  // any coupon credit to a 1-poisha first return (integer-floor rounding).
  // The first canonical return MUST commit with zero coupon reversal rows;
  // the terminal return must credit exactly 1 and restore usage once.
  const pennyRule={...rule,code:'G11PENNYQA',discountValue:'1',
    campaignUseLimit:'1',customerUseLimit:'1'};
  const pennyDraft=await scoped(writer,tx=>
    repository.issueG11CouponOfferTx(tx,actor,pennyRule));
  await scoped(writer,tx=>
    repository.activateG11CouponOfferTx(tx,actor,pennyDraft.id));
  const pennyInvoice=(await owner.query(`INSERT INTO invoices
    (shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,customer_id,
     customer_name,customer_phone,discount_minor,discount_mode,
     discount_rate_bps,tracked_order,handover_method,delivery_stage)
    VALUES($1,9001,$2,9000,9000,$3,'Coupon Buyer','+8801712345678',
      1,'FIXED',0,TRUE,'PICKUP_LATER','PENDING')
    RETURNING id`,[shop,user,customer])).rows[0].id;
  await owner.query(`INSERT INTO invoice_lines
    (shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor)
    VALUES($1,$2,1,'One-poisha coupon rounding fixture',1,9001,9001)`,
    [shop,pennyInvoice]);
  const pennyReceipt=await scoped(writer,tx=>
    repository.recordG11CouponRedemptionTx(tx,actor,{
      shopId:shop,customerId:customer,code:pennyRule.code,
      idempotencyKey:'g11_penny_coupon_claim_001'
    },pennyDraft.id,pennyInvoice,'1'));
  const {g11CompensateCouponTrackedReturnTx}=await import(
    '../src/g11-coupon-aware-financial-tx.js');
  const pennyReturn=async(credit,terminal)=>scoped(writer,async tx=>{
    const item=await tx.query(`INSERT INTO invoice_order_partial_returns
      (shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason)
      VALUES($1,$2,$3,$4,$4,'Synthetic sub-poisha coupon allocation')
      RETURNING id`,[shop,pennyInvoice,user,credit]);
    const refund=await tx.query(`INSERT INTO refund_records
      (shop_id,invoice_id,actor_user_id,original_cashier_user_id,
       partial_return_id,amount_minor,method,reason)
      VALUES($1,$2,$3,$3,$4,$5,'CASH','Synthetic sub-poisha return')
      RETURNING id`,[shop,pennyInvoice,user,item.rows[0].id,credit]);
    if(terminal)await tx.query(
      "UPDATE invoices SET status='REFUNDED' WHERE shop_id=$1 AND id=$2",
      [shop,pennyInvoice]);
    return g11CompensateCouponTrackedReturnTx(tx,{
      id:user,shopId:shop,role:'OWNER'
    },pennyInvoice,{
      scope:'PARTIAL_ITEMS',returnId:item.rows[0].id,refundId:refund.rows[0].id,
      status:terminal?'REFUNDED':'POSTED'
    });
  });
  const tiny=await pennyReturn(1,false);
  assert.equal(tiny.hasCoupon,true);
  assert.equal(tiny.creditedMinor,'0');
  const beforeLast=(await owner.query(`SELECT COUNT(*)::int AS n
    FROM g11_coupon_reversals WHERE shop_id=$1 AND redemption_id=$2`,
    [shop,pennyReceipt])).rows[0].n;
  assert.equal(beforeLast,0,'rounded zero must not write a forged reversal');
  const last=await pennyReturn(8999,true);
  assert.equal(last.creditedMinor,'1');
  const afterLast=await owner.query(`SELECT COUNT(*)::int AS entries,
    COALESCE(SUM(credited_minor),0)::text AS total
    FROM g11_coupon_reversals WHERE shop_id=$1 AND redemption_id=$2`,
    [shop,pennyReceipt]);
  assert.equal(afterLast.rows[0].entries,1);
  assert.equal(afterLast.rows[0].total,'1');
  report.zeroPoishaPartialCouponReversalPass=true;
  report.terminalPennyCouponRestorePass=true;

  stage='DEDICATED_COUPON_LOGIN_EXACT_ROLE_REVOCATION';
  // This is an isolated PG18-only break-glass attack simulation.
  // A login inheriting any third role, or allowed SET ROLE, must fail BEFORE
  // reading/writing coupon evidence. A correct two-role login must recover.
  process.env.G11_COUPON_POSTING_ENABLED='true';
  process.env.G11_COUPON_MANAGEMENT_ENABLED='true';
  const goodRoleList=await request('GET',couponsUrl);
  assert.equal(goodRoleList.statusCode,200,'expected genuine coupon login accepted');
  await owner.query('GRANT ozzyl_auth_control_writer TO '+writerRole+
    ' WITH INHERIT TRUE, SET FALSE');
  const extraRoleDenied=await request('GET',couponsUrl);
  assert.equal(extraRoleDenied.statusCode,503,
    'extra inherited privileged DB group must block coupon reader');
  assert.equal(extraRoleDenied.json().code,'G11_COUPON_CHECKOUT_WRITER_NOT_READY');
  await owner.query('REVOKE ozzyl_auth_control_writer FROM '+writerRole);
  const roleRestored=await request('GET',couponsUrl);
  assert.equal(roleRestored.statusCode,200,
    'genuine exact-role credential must recover after revocation');
  await owner.query('GRANT ozzyl_coupon_writer TO '+writerRole+
    ' WITH INHERIT TRUE, SET TRUE');
  const setRoleDenied=await request('GET',couponsUrl);
  assert.equal(setRoleDenied.statusCode,503,
    'SET ROLE=true must block coupon access');
  await owner.query('GRANT ozzyl_coupon_writer TO '+writerRole+
    ' WITH INHERIT TRUE, SET FALSE');
  const noSetRoleRecovered=await request('GET',couponsUrl);
  assert.equal(noSetRoleRecovered.statusCode,200);
  await owner.query('GRANT ozzyl_app TO '+writerRole+
    ' WITH INHERIT TRUE, SET FALSE, ADMIN TRUE');
  const roleAdminDenied=await request('GET',couponsUrl);
  assert.equal(roleAdminDenied.statusCode,503,'role ADMIN=true must be denied');
  await owner.query('GRANT ozzyl_app TO '+writerRole+
    ' WITH INHERIT TRUE, SET FALSE, ADMIN FALSE');
  assert.equal((await request('GET',couponsUrl)).statusCode,200);
  report.dedicatedTwoGroupStrictAclAndRecoveryPass=true;
  report.couponRoleMisconfigurationReturns503=true;
  // Preserve the existing global feature OFF contract at script completion.
  process.env.G11_COUPON_POSTING_ENABLED='false';
  process.env.G11_COUPON_MANAGEMENT_ENABLED='false';

  report.httpOrdinaryTrackedReturnUnchanged=true;
  report.httpLedgerFlagMisconfigurationPartialDenied=true;

  report.httpTrackedCouponPartialCredits=['333','667'];
  report.httpTrackedCouponFinalRefundAndReplayPass=true;

  report.httpCouponBillReplayRefundVoidPass=true;
  report.httpDisabledCouponRejected=true;
  report.httpOrdinaryCheckoutRefundUnchanged=true;
  report.status='G11_COUPON065_PG18_PASS';
  Object.assign(report,{canonicalApplied:sourceProof.manifestCount,canonicalReplay:sourceProof.manifestCount,
    sourceCandidateRegistered:registered,
    candidateAppliedToDisposableDb:true,forcedRlsTables:3,
    appForgeDenied:true,writerOnly:true,crossShopDenied:true,
    appendOnlyReceipts:true,concurrentOneUseSerialized:true,
    forgedRefundEvidenceRejected:true,verifiedRefundRestoredUsage:true,
    newRedemptionsAfterRefund:1,
    realRepoDraftFirst:true,oneTimeActivation:true,
    realRepoLockedQuote:true,realRepoImmutableReceipt:true,
    reopeningClosedOfferDenied:true,
    partialReturnCanonicalProof:true,
    partialReturnForgedCreditDenied:true,
    directPartialReturnWithoutCouponEvidenceDenied:true,
    proportionalCouponCredits:['333','667'],
    partialReturnFullRefundRestoresUsage:true,
    dedicatedCouponCheckoutCredentialVerified:true,
    sameConnectionInvoiceAndCouponRollback:true,
    sameConnectionInvoiceAndCouponCommit:true});
}catch(error){
  report.stage=stage;
  report.failureCode=error?.code??null;
  report.error=String(error?.message??error).slice(0,350);
  process.exitCode=1;
}finally{
  await httpApp?.close().catch(()=>undefined);
  await closeGenericPool?.().catch(()=>undefined);
  await closeCouponPool?.().catch(()=>undefined);
  for(const client of [other,writer,app,owner])
    await client?.end().catch(()=>undefined);
  if(started){
    const result=exec('docker',['rm','-f',container],process.env,15000);
    report.disposableDockerRemoved=result.code===0;
    if(result.code!==0)process.exitCode=1;
  }
  console.log(JSON.stringify(report));
}
