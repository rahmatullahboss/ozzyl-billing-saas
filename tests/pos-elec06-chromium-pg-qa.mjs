/**
 * POS-ELEC-06 independent local Chromium + real PG18 acceptance smoke.
 * Never touches existing databases; chooses its own randomly named localhost DB.
 * No real provider, SMS or merchant data. No source/production changes.
 */
import 'dotenv/config';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createServer as netServer} from 'node:net';
import pg from 'pg';
import {chromium,expect} from '@playwright/test';
import {createServer as createViteServer} from 'vite';
const originalOwner=process.env.DATABASE_OWNER_URL??'postgres://ozzyl_owner:ozzyl_local_owner_pw@127.0.0.1:55492/ozzyl_billing';
const originalApp=process.env.DATABASE_URL??'postgres://ozzyl_app:ozzyl_local_app_pw@127.0.0.1:55492/ozzyl_billing';
const ownerBase=new URL(originalOwner),appBase=new URL(originalApp);
assert.ok(process.env.NODE_ENV!=='production'&&ownerBase.hostname==='127.0.0.1'&&appBase.hostname==='127.0.0.1'&&ownerBase.port==='55492'&&appBase.port==='55492'&&ownerBase.pathname==='/ozzyl_billing'&&appBase.pathname==='/ozzyl_billing'&&ownerBase.username==='ozzyl_owner'&&appBase.username==='ozzyl_app','QA only: approved localhost PostgreSQL target');
const name='ozzyl_elec06_browser_'+randomBytes(7).toString('hex');
const ownerDb=new URL(ownerBase),appDb=new URL(appBase),adminDb=new URL(ownerBase);
ownerDb.pathname='/'+name;appDb.pathname='/'+name;adminDb.pathname='/postgres';
const admin=new pg.Client({connectionString:adminDb.toString()});
let owner=null,app=null,vite=null,browser=null,pool=null,created=false;
const results=[];
const metrics={postgres:'18 required',browser:'Google Chrome channel',sha:'A00 candidate, see caller log'};
function key(){return randomUUID().replaceAll('-','');}
function todayDhaka(){return new Date(Date.now()+6*3600000).toISOString().slice(0,10);}
async function freePort(){
 return new Promise((resolve,reject)=>{const s=netServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const a=s.address();s.close(()=>resolve(a.port));});});
}
async function check(label,action){
 const start=performance.now();
 try{const extra=await action();const ms=Math.round(performance.now()-start);results.push({label,status:'PASS',ms,details:extra??null});console.log('ELEC06_PASS '+label+' '+ms+'ms');}
 catch(error){const ms=Math.round(performance.now()-start);results.push({label,status:'FAIL',ms,error:String(error?.stack??error).slice(0,1300)});console.error('ELEC06_FAIL '+label+' '+String(error).slice(0,400));}
}
async function seedActor(label,role,shop){
 const id=randomUUID(),token=key()+key(),hash=createHash('sha256').update(token).digest('hex');
 await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'QA_ONLY',now())",[id,'elec06-'+label+'@example.invalid',label]);
 const shopId=shop??randomUUID();
 if(!shop)await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",[shopId,'elec06-'+label,label+' electronics',id]);
 await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,$3,true)",[shopId,id,role]);
 await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[hash,id]);
 return{id,shopId,token};
}
function send(actor,method,url,payload,idem){
 return app.inject({method,url,payload,headers:{'x-ozzyl-client':'1',...(actor?{cookie:cookieName+'='+actor.token}:{}),...(idem?{'idempotency-key':idem}:{})}});
}
async function cookieContext(actor,viewport,origin){
 const context=await browser.newContext({viewport,acceptDownloads:true});
 if(actor)await context.addCookies([{name:cookieName,value:actor.token,url:origin,httpOnly:true,sameSite:'Lax'}]);
 return context;
}
let cookieName='ozzyl_session';
try{
 await admin.connect();
 const pv=await admin.query('SHOW server_version_num');
 assert.equal(Math.floor(Number(pv.rows[0].server_version_num)/10000),18,'PostgreSQL 18 required');
 metrics.postgres=(await admin.query('SHOW server_version')).rows[0].server_version;
 await admin.query('CREATE DATABASE "'+name+'"');created=true;
 process.env.NODE_ENV='test';
 process.env.DATABASE_OWNER_URL=ownerDb.toString();
 process.env.DATABASE_URL=appDb.toString();
 process.env.OZZYL_SHOWROOM_EMI_ENABLED='true';
 process.env.OZZYL_CUSTOMER_INVOICE_ENABLED='true';
 process.env.VITE_SHOWROOM_EMI_ENABLED='true';
 process.env.OZZYL_ELECTRONICS_SERIAL_ENABLED='false';
 process.env.POS_SMS_LIVE_ENABLED='false';
 const migr=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],{cwd:process.cwd(),env:process.env,encoding:'utf8',timeout:90000});
 assert.equal(migr.status,0,'Migration failed: '+String(migr.stderr||migr.error).slice(-1200));
 assert.match(migr.stdout,/"MIGRATION_PASS"/);
 owner=new pg.Client({connectionString:ownerDb.toString()});await owner.connect();
 const actors={a:await seedActor('ownerA','OWNER'),b:await seedActor('ownerB','OWNER')};
 actors.cashier=await seedActor('cashierA','CASHIER',actors.a.shopId);
  await owner.query('BEGIN');
  try{
    await owner.query("SELECT set_config('app.shop_id',$1,true)",[actors.a.shopId]);
    for(const cap of ['INSTALLMENTS','DIGITAL_INVOICE']){
      const reason='Synthetic optional commerce QA enrollment';
      await owner.query(`INSERT INTO commerce_shop_capabilities
        (shop_id,capability,enabled,version,changed_by,change_reason)
        VALUES($1,$2,true,1,$3,$4)`,
        [actors.a.shopId,cap,actors.a.id,reason]);
      await owner.query(`INSERT INTO commerce_capability_events
        (shop_id,capability,version,enabled,actor_id,reason)
        VALUES($1,$2,1,true,$3,$4)`,
        [actors.a.shopId,cap,actors.a.id,reason]);
    }
    await owner.query('COMMIT');
  }catch(error){await owner.query('ROLLBACK');throw error;}
 const apiPort=await freePort(),webPort=await freePort();
 process.env.API_PORT=String(apiPort);process.env.WEB_PORT=String(webPort);
 const origin='http://127.0.0.1:'+webPort;
 process.env.APP_ORIGIN=origin;
 const {buildApp}=await import('../src/app.js');
 const auth=await import('../src/auth.js');cookieName=auth.cookieName;
 const db=await import('../src/db.js');pool=db.pool;
 app=await buildApp();await app.listen({host:'127.0.0.1',port:apiPort});
 vite=await createViteServer({configFile:'vite.config.ts',server:{host:'127.0.0.1',port:webPort,strictPort:true}});await vite.listen();
 browser=await chromium.launch({channel:'chrome',headless:true});
 console.log('ELEC06_ENV '+JSON.stringify({db:name,pg:metrics.postgres,apiPort,webPort,chrome:browser.version()}));
 const base='/api/shops/'+actors.a.shopId;
 const date=todayDhaka();
 const firstDue=new Date(Date.now()+15*86400000).toISOString().slice(0,10);
 const purchase=await send(actors.a,'POST',base+'/orders',{
   customer:{name:'Synthetic Electronics Buyer',phone:'01712345678'},
   lines:[{description:'Synth QA television',quantity:'1',unitPriceMinor:500000,requiresDelivery:false}],
   handoverMethod:'TAKE_NOW',initialPayments:[{amountMinor:100000,method:'CASH',receivedOn:date}]
 },key());
 assert.equal(purchase.statusCode,201,'Fixture checkout: '+purchase.body);
 const invoiceId=purchase.json().order.invoiceId;
 const plan=await send(actors.a,'POST',base+'/invoices/'+invoiceId+'/showroom-emi',
  {frequency:'MONTHLY',firstDueOn:firstDue,installmentCount:4},key());
 assert.equal(plan.statusCode,201,'Fixture plan '+plan.body);
 const planId=plan.json().planId;
 await check('PG18_advance_and_monthly_ledger',async()=>{
   const row=await owner.query('SELECT total_minor::text,paid_minor::text FROM invoices WHERE id=$1',[invoiceId]);
   assert.equal(Number(row.rows[0].total_minor),500000);
   assert.equal(Number(row.rows[0].paid_minor),100000);
   const detail=await send(actors.a,'GET',base+'/showroom-emi/'+planId);
   assert.equal(detail.statusCode,200);assert.equal(detail.json().installments.length,4);assert.equal(detail.json().remainingMinor,400000);
 });
 const fullSale=await send(actors.a,'POST',base+'/orders',{
   customer:{name:'Synthetic Full Buyer',phone:'01712345679'},
   lines:[{description:'Fully paid accessory',quantity:'1',unitPriceMinor:125000,requiresDelivery:false}],
   handoverMethod:'TAKE_NOW',initialPayments:[{amountMinor:125000,method:'CASH',receivedOn:date}]
 },key());
 await check('PG18_full_payment_without_EMI',async()=>{
   assert.equal(fullSale.statusCode,201,fullSale.body);
   const record=await owner.query('SELECT total_minor,paid_minor FROM invoices WHERE id=$1',[fullSale.json().order.invoiceId]);
   assert.equal(Number(record.rows[0].paid_minor),125000);
   assert.equal(Number(record.rows[0].total_minor),125000);
 });
 const share=await send(actors.a,'POST',base+'/bills/'+invoiceId+'/customer-link',{ttlDays:1});
 assert.equal(share.statusCode,201,share.body);
 const url=share.json().url;
 const desktop=await cookieContext(actors.a,{width:1280,height:800},origin);
 await check('CHROMIUM_desktop_full_payment_checkout_receipt',async()=>{
   const posPage=await desktop.newPage();
   try{
     await posPage.goto(origin+'/app/billing');
     await expect(posPage.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible({timeout:18000});
     await posPage.getByLabel('পণ্যের নাম').first().fill('Synthetic GUI accessory');
     await posPage.getByLabel('দাম').first().fill('1250');
     await posPage.getByLabel('গ্রাহকের নাম').fill('Synthetic GUI Buyer');
     await posPage.getByLabel('গ্রাহকের মোবাইল নম্বর').fill('01712345670');
     await posPage.getByRole('button',{name:'বিল কনফার্ম করুন'}).click();
     await expect(posPage.getByRole('dialog',{name:'রসিদ'})).toBeVisible({timeout:15000});
     const image=posPage.locator('.receipt-preview img.thermal-raster-preview');
     await expect(image).toBeVisible({timeout:15000});
     await expect.poll(()=>image.evaluate(node=>node.complete&&node.naturalWidth>0)).toBe(true);
     const cash=await owner.query("SELECT total_minor::text AS total,paid_minor::text AS paid FROM invoices WHERE shop_id=$1 AND customer_name='Synthetic GUI Buyer' ORDER BY created_at DESC LIMIT 1",[actors.a.shopId]);
     assert.equal(Number(cash.rows[0]?.total),125000);
     assert.equal(Number(cash.rows[0]?.paid),125000);
   }finally{await posPage.close();}
 });
 const desktopPage=await desktop.newPage();
 await check('CHROMIUM_desktop_owner_EMI_dashboard',async()=>{
   const start=performance.now();
   await desktopPage.goto(origin+'/app/emi');
   await expect(desktopPage.getByRole('heading',{name:/কিস্তি ব্যবস্থাপনা|Installment management/i})).toBeVisible({timeout:20000});
   await expect(desktopPage.locator('.emi-list-item').first()).toBeVisible();
   await desktopPage.locator('.emi-list-item').first().click();
   await expect(desktopPage.locator('[data-testid="emi-active-schedule"] tbody tr')).toHaveCount(4);
   metrics.desktopNavMs=Math.round(performance.now()-start);
 });
 await check('CHROMIUM_desktop_collection_and_authoritative_balance',async()=>{
   await desktopPage.locator('.emi-collect input[type=number]').fill('250.00');
   await desktopPage.locator('.emi-collect button[type=submit]').click();
   await expect.poll(async()=>{
     const x=await send(actors.a,'GET',base+'/showroom-emi/'+planId);
     return x.statusCode===200?x.json().finances.netPaidMinor:0;
   },{timeout:20000}).toBe(125000);
   const x=await send(actors.a,'GET',base+'/showroom-emi/'+planId);
   assert.equal(x.json().finances.remainingDueMinor,375000);
 });
 const mobile=await cookieContext(actors.a,{width:390,height:844},origin);
 const mobilePage=await mobile.newPage();
 await check('CHROMIUM_mobile_390_EMI_dashboard_and_plan',async()=>{
   await mobilePage.goto(origin+'/app/emi');
   await expect(mobilePage.getByRole('heading',{name:/কিস্তি ব্যবস্থাপনা|Installment management/i})).toBeVisible({timeout:20000});
   await expect(mobilePage.locator('.emi-list-item').first()).toBeVisible();
   await mobilePage.locator('.emi-list-item').first().click();
   await expect(mobilePage.locator('[data-testid="emi-active-schedule"] tbody tr')).toHaveCount(4);
   const dims=await mobilePage.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));
   assert.ok(dims.scroll<=dims.width+2,'390px horizontal document overflow '+JSON.stringify(dims));
 });
 const publicCtx=await cookieContext(null,{width:390,height:844},origin);
 const publicPage=await publicCtx.newPage();
 await check('CHROMIUM_public_invoice_unauthed_390_and_EMI',async()=>{
   await publicPage.goto(url);
   await expect(publicPage.getByRole('heading',{name:/ডিজিটাল ইনভয়েস|Digital invoice/i})).toBeVisible({timeout:20000});
   await expect(publicPage.locator('.customer-public-invoice .customer-invoice-status table')).toHaveCount(2);
   await expect(publicPage.locator('.customer-public-invoice')).toContainText('Synthetic Electronics Buyer');
   // Vite dev HTML responds no-cache; the production Fastify SPA fallback independently sets no-store.
   // Verify the actual unauthenticated public API in this browser's network context.
   const verified=await publicPage.request.post(origin+'/api/public/customer-invoices/'+actors.a.shopId+'/view',{
     data:{token:new URL(url).hash.slice(1)},headers:{'x-ozzyl-client':'1'}
   });
   assert.equal(verified.status(),200);
   assert.match(verified.headers()['cache-control']||'',/no-store/i);
 });
 await check('CHROMIUM_public_invoice_revocation',async()=>{
   const revoked=await send(actors.a,'POST',base+'/bills/'+invoiceId+'/customer-link/revoke',{});
   assert.equal(revoked.statusCode,200);
   await publicPage.reload();
   await expect(publicPage.getByRole('alert')).toBeVisible({timeout:15000});
 });
 const cashierCtx=await cookieContext(actors.cashier,{width:1280,height:800},origin);
 const cashierPage=await cashierCtx.newPage();
 await check('CHROMIUM_cashier_denied_EMI_route',async()=>{
   await cashierPage.goto(origin+'/app/emi');
   await expect(cashierPage.getByRole('heading',{name:/কিস্তি ব্যবস্থাপনা|Installment management/i})).toHaveCount(0,{timeout:12000});
   const r=await send(actors.cashier,'GET',base+'/showroom-emi');
   assert.equal(r.statusCode,403);
 });
 await check('PG18_1000PLUS_EMI_FULL_SHOP_AGGREGATION',async()=>{
   const totalSeed=1001;
   await owner.query('BEGIN');
   try{
     await owner.query("SELECT set_config('app.shop_id',$1,true)",[actors.a.shopId]);
     const seeded=await owner.query(
       "WITH seeds AS (SELECT generate_series(1,$3::int) AS n), "+
       "invoices_new AS (INSERT INTO invoices (id,shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,tracked_order,delivery_stage,customer_name,customer_phone,handover_method) "+
       "SELECT gen_random_uuid(),$1,200000+n,$2,'POSTED',10000,0,true,'PENDING','Synthetic bulk QA','01712345678','PICKUP_LATER' FROM seeds RETURNING id), "+
       "plans_new AS (INSERT INTO showroom_emi_plans (shop_id,invoice_id,original_total_minor,original_paid_minor,original_principal_minor,original_frequency,original_first_due_on,original_installment_count,created_by) "+
       "SELECT $1,id,10000,0,10000,'MONTHLY',(current_date+10),1,$2 FROM invoices_new RETURNING id), "+
       "revisions_new AS (INSERT INTO showroom_emi_revisions (shop_id,plan_id,revision_no,frequency,first_due_on,installment_count,principal_minor,paid_baseline_minor,created_by,reason) "+
       "SELECT $1,id,1,'MONTHLY',current_date+10,1,10000,0,$2,'Synthetic QA initial terms' FROM plans_new RETURNING plan_id) "+
       "INSERT INTO showroom_emi_installments (shop_id,plan_id,revision_no,installment_no,due_on,due_minor) "+
       "SELECT $1,plan_id,1,1,current_date+10,10000 FROM revisions_new RETURNING plan_id",
       [actors.a.shopId,actors.a.id,totalSeed]
     );
     assert.equal(seeded.rowCount,totalSeed);
     await owner.query('COMMIT');
   }catch(e){await owner.query('ROLLBACK');throw e;}
   const started=performance.now();
   const response=await send(actors.a,'GET',base+'/showroom-emi/report?asOf='+date);
   metrics.reportLatencyMs=Math.round(performance.now()-started);
   assert.equal(response.statusCode,200,response.body.slice(0,1100));
   const report=response.json();
   metrics.reportPlans=report.totalPlans;
   metrics.reportCount=report.planCount;
   metrics.reportPartial=report.partial;
   metrics.reportScope=report.scope;
   // Acceptance requires the entire shop, not an explicitly labeled partial page.
   assert.equal(report.totalPlans,totalSeed+1);
   assert.equal(report.partial,false,'Report is FIRST_100 rather than all 1000+ plans');
   assert.equal(report.scope,'ALL_PLANS');
   assert.equal(report.receivableMinor,totalSeed*10000+375000);
 });
 await check('PG18_cross_shop_EMI_report_denied',async()=>{
   const response=await send(actors.b,'GET',base+'/showroom-emi/report');
   assert.equal(response.statusCode,403,response.body);
 });
 await cashierCtx.close();await publicCtx.close();await mobile.close();await desktop.close();
} catch(e){
 console.error('ELEC06_SETUP_FAIL '+String(e?.stack??e).slice(0,4000));
 results.push({label:'SETUP',status:'FAIL',error:String(e)});
}finally{
 if(browser)await browser.close().catch(()=>{});
 if(vite)await vite.close().catch(()=>{});
 if(app)await app.close().catch(()=>{});
 if(pool)await pool.end().catch(()=>{});
 if(owner)await owner.end().catch(()=>{});
 if(created){await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)').catch(e=>console.error('DROP_FAIL '+String(e)));}
 await admin.end().catch(()=>{});
}
console.log('ELEC06_SUMMARY '+JSON.stringify({metrics,results}));
if(results.some(r=>r.status==='FAIL'))process.exitCode=1;
