import {test,expect} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {config} from '../src/config.js';
import {cookieName,sessionTokenHash} from '../src/auth.js';

test('G13 Chrome: owner imported statement is not provider verified; cashier denied, fake verified denied',async({page,context})=>{
  test.skip(process.env.OZZYL_G13_EVIDENCE_ENABLED!=='1'||process.env.VITE_G13_RECONCILIATION_ENABLED!=='1',
    'G13 is default-OFF; run only through scripts/verify-g13-isolated-qa.ts with its disposable PG18 schema');
  const ownerUrl=new URL(config.ownerUrl);
  test.skip(config.production||ownerUrl.hostname!=='127.0.0.1'||
    ownerUrl.port!=='55492'||!/^\/ozzyl_r08_qa_[a-f0-9]{16}$/.test(ownerUrl.pathname),
    'Disposable PG18 localhost only');
  const db=new pg.Client({connectionString:config.ownerUrl});
  await db.connect();
  const tag=randomUUID().slice(0,12);
  const userId=randomUUID(),shopId=randomUUID(),token=randomUUID()+randomUUID();
  try{
    await db.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
      VALUES($1,$2,'G13 Chrome Owner','TEST',now())`,[userId,'g13-chrome-'+tag+'@example.invalid']);
    await db.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
      VALUES($1,$2,'G13 Chrome Shop',$3,now()+interval '30 days')`,
      [shopId,'g13-chrome-'+tag,userId]);
    await db.query(`INSERT INTO memberships(shop_id,user_id,role,active)
      VALUES($1,$2,'OWNER',true)`,[shopId,userId]);
    await db.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
      VALUES($1,$2,now()+interval '1 hour')`,[sessionTokenHash(token),userId]);
    const origin='http://127.0.0.1:'+(process.env.WEB_PORT??'5175');
    await context.addCookies([{name:cookieName,value:token,url:origin,httpOnly:true,sameSite:'Lax'}]);
    await page.goto('/');
    await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
    const me=await page.request.get('/api/me');
    expect(me.status()).toBe(200);
    expect((await me.json()).shops[0].id).toBe(shopId);
    const api='/api/shops/'+shopId+'/reconciliation';
    const body={
      providerCode:'QA_BANK',rail:'BANK',accountLabel:'Chrome reconciliation sample',
      periodStart:'2026-11-01',periodEnd:'2026-11-30',
      lines:[{reference:'CHROME-TEST-'+tag,direction:'IN',entryKind:'POSTED',
        reversesReference:null,amountMinor:'12301',settledOn:'2026-11-11'}]
    };
    const sourceInvoice=await db.query(`INSERT INTO invoices(
      shop_id,invoice_no,cashier_user_id,total_minor,paid_minor)
      VALUES($1,1,$2,12301,12301) RETURNING id`,[shopId,userId]);
    const sourcePayment=await db.query(`INSERT INTO invoice_payments(
      shop_id,invoice_id,method,amount_minor,reference,received_on)
      VALUES($1,$2,'MANUAL_BANK',12301,$3,'2026-11-10') RETURNING id`,
      [shopId,sourceInvoice.rows[0].id,body.lines[0].reference]);
    const key=randomUUID();
    const imported=await page.request.post(api+'/statements',{
      headers:{'x-ozzyl-client':'1','idempotency-key':key},data:body});
    expect(imported.status(),await imported.text()).toBe(201);
    const result=await imported.json();
    expect(result.providerVerified).toBe(false);
    expect(result.paymentPosted).toBe(false);
    const replay=await page.request.post(api+'/statements',{
      headers:{'x-ozzyl-client':'1','idempotency-key':key},data:body});
    expect(replay.status()).toBe(200);
    expect((await replay.json()).importId).toBe(result.importId);
    const detail=await page.request.get(api+'/statements/'+result.importId);
    expect(detail.status()).toBe(200);
    expect((await detail.json()).lines[0].activeManualMatch).toBe(false);
    const queue=await page.request.get(api+'/exceptions?limit=1');
    expect(queue.status()).toBe(200);
    const exceptions=await queue.json();
    expect(exceptions.providerVerified).toBe(false);
    expect(exceptions.settlementConfirmed).toBe(false);
    expect(exceptions.exceptions).toHaveLength(1);
    expect(exceptions.exceptions[0].reference).toBe(body.lines[0].reference);
    expect(exceptions.exceptions[0].reconciliationStatus).toBe('UNMATCHED');
    expect(exceptions.exceptions[0].amountMinor).toBe('12301');
    expect((await page.request.get(api+'/exceptions?limit=500')).status()).toBe(422);
    const forged=await page.request.post(api+'/statements',{
      headers:{'x-ozzyl-client':'1','idempotency-key':randomUUID()},
      data:{...body,providerVerified:true}});
    expect(forged.status()).toBe(422);
    const list=await page.request.get(api+'/statements');
    expect(list.status()).toBe(200);
    expect((await list.json()).providerVerified).toBe(false);
    // Render the real shared React app Owner Reports review panel, not just an API client.
    // Full-screen POS billing hides sidebar navigation. Use canonical Owner URL.
    await page.goto('/app/reports');
    await expect(page.getByRole('heading',{name:'দোকানের সম্পূর্ণ হিসাব'})).toBeVisible();
    await page.getByRole('button',{name:'ব্যাংক / মোবাইল Reconciliation Review'}).click();
    const panel=page.locator('.owner-reconciliation');
    await expect(panel.getByRole('heading',{name:'ব্যাংক / মোবাইল Reconciliation Review'})).toBeVisible();
    await expect(panel.getByRole('note')).toContainText('Provider verification: OFF');
    await expect(panel.getByRole('list',{name:'Reconciliation exceptions'})
      .getByText(body.lines[0].reference)).toBeVisible();
    await panel.getByRole('button',{name:'ম্যানুয়াল statement যোগ করুন'}).click();
    await expect(panel.getByRole('form',{name:'Manual statement import'})).toBeVisible();
    for(const width of [390,320]){
      await page.setViewportSize({width,height:800});
      await expect(panel).toBeVisible();
      const bounds=await panel.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.width).toBeLessThanOrEqual(width+1);
    }
    await page.setViewportSize({width:1366,height:900});
    const form=panel.getByRole('form',{name:'Manual statement import'});
    await form.getByLabel('Provider label').fill('QA_UI_BANK');
    await form.getByLabel('অ্যাকাউন্টের নাম').fill('Browser operator account');
    await form.getByLabel('সময়ের শুরু').fill('2026-11-01');
    await form.getByLabel('সময়ের শেষ').fill('2026-11-30');
    await form.getByLabel('Reference').fill('UI-IMPORTED-'+tag);
    await form.getByLabel('পরিমাণ ৳').fill('10.02');
    await form.getByLabel('স্টেটমেন্টের তারিখ').fill('2026-11-11');
    await form.getByRole('button',{name:'অযাচাইকৃত স্টেটমেন্ট সংরক্ষণ'}).click();
    await expect(panel.getByRole('list',{name:'Imported statements'})
      .getByText('QA_UI_BANK · Browser operator account')).toBeVisible();
    await expect(panel.getByRole('list',{name:'Reconciliation exceptions'})
      .getByText('UI-IMPORTED-'+tag)).toBeVisible();
    await panel.getByRole('list',{name:'Reconciliation exceptions'})
      .getByRole('button',{name:new RegExp('CHROME-TEST-'+tag)}).click();
    await expect(panel.getByRole('heading',{name:'ম্যানুয়াল সোর্স রিভিউ'})).toBeVisible();
    await panel.getByLabel('Source record UUID (বর্তমান ledger-এ থাকা ID)')
      .fill(sourcePayment.rows[0].id);
    await panel.getByLabel('Review reason (৮–৩০০ অক্ষর)')
      .fill('Chrome Owner checked the original finance evidence');
    await panel.getByRole('button',{name:'সামঞ্জস্য যাচাই (Preview)'}).click();
    await expect(panel.getByRole('status')).toContainText('ম্যানুয়ালি মিলে গেছে');
    await panel.getByRole('checkbox',
      {name:'এটি শুধুই manual review; ব্যাংক/মোবাইল provider verified নয়'}).check();
    await panel.getByRole('button',{name:'ম্যানুয়াল ম্যাচ নিশ্চিত করুন (অযাচাইকৃত)'}).click();
    await expect.poll(async()=>{
      const afterReview=await page.request.get(api+'/statements/'+result.importId);
      return (await afterReview.json()).lines[0].reconciliationStatus;
    }).toBe('MANUAL_MATCH_UNVERIFIED');
    await panel.getByLabel('Manual match reversal-এর কারণ')
      .fill('Chrome Owner disputed the manual reference evidence');
    await panel.getByRole('button',{name:'Reversal review সংরক্ষণ'}).click();
    await expect.poll(async()=>{
      const afterReviewReversal=await page.request.get(api+'/statements/'+result.importId);
      return (await afterReviewReversal.json()).lines[0].reconciliationStatus;
    }).toBe('MATCH_REVERSED');
    const ledger=await db.query(`SELECT count(*)::int AS count,sum(amount_minor)::text AS amount
      FROM invoice_payments WHERE shop_id=$1`,[shopId]);
    expect(ledger.rows[0].count).toBe(1);
    expect(ledger.rows[0].amount).toBe('12301');
    // Shared LanguageProvider must translate the same Owner panel to English
    // without editing financial amounts, IDs, refs or canonical server status.
    await page.locator('.topbar').getByRole('combobox',{name:'ভাষা'}).selectOption('en');
    await expect(panel.getByRole('heading',{name:'Bank / Mobile Reconciliation Review'})).toBeVisible();
    await expect(panel.getByRole('heading',{name:/Exception queue/})).toBeVisible();
    await expect(panel.locator('.g13-line-list')).toContainText('Manual match reversed');
    await panel.getByRole('button',{name:'Add manual statement'}).click();
    await expect(panel.getByRole('heading',{name:'Manual normalized statement import'})).toBeVisible();
    await expect(panel.getByLabel('Account label')).toBeVisible();
    await expect(panel.getByLabel('Period start')).toBeVisible();
    await page.locator('.topbar').getByRole('combobox',{name:'Language'}).selectOption('bn');
    await expect(panel.getByRole('heading',{name:'ব্যাংক / মোবাইল Reconciliation Review'})).toBeVisible();
    // Revoke owner membership and keep same signed-in browser session; API fails closed.
    await db.query(`UPDATE memberships SET role='CASHIER' WHERE shop_id=$1 AND user_id=$2`,
      [shopId,userId]);
    const denied=await page.request.get(api+'/statements');
    expect(denied.status()).toBe(403);
    expect((await denied.json()).code).toBe('OWNER_ONLY');
    const deniedExceptions=await page.request.get(api+'/exceptions');
    expect(deniedExceptions.status()).toBe(403);
    await page.reload();
    await expect(page.locator('.owner-reconciliation')).toHaveCount(0);
    await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  }finally{
    await db.end();
  }
});
