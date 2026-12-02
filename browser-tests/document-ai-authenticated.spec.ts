import {test,expect,request} from '@playwright/test';
import pg from 'pg';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {PNG} from 'pngjs';
import {config} from '../src/config.js';

const APP='http://127.0.0.1:15866';
const API='http://127.0.0.1:18868';
const SHOP_A=randomUUID(),SHOP_B=randomUUID();
const OWNER_A=randomUUID(),CASHIER_A=randomUUID(),OWNER_B=randomUUID();
const TOKENS=[randomBytes(32).toString('base64url'),
 randomBytes(32).toString('base64url'),randomBytes(32).toString('base64url')];
const tokenHash=(value:string)=>createHash('sha256').update(value).digest('hex');
let client:pg.Client;
function syntheticPhoto(){
 const png=new PNG({width:400,height:200});png.data.fill(255);
 return PNG.sync.write(png);
}

test.beforeAll(async()=>{
 const appDB=new URL(config.databaseUrl),ownerDB=new URL(config.ownerUrl);
 const disposableDb=/^\/ozzyl_r08_qa_[a-f0-9]{16}$/;
 if(process.env.NODE_ENV!=='test'||process.env.OZZYL_OCR_AUTH_QA!=='isolated-pg18'||config.production
   ||appDB.hostname!=='127.0.0.1'||ownerDB.hostname!=='127.0.0.1'
   ||appDB.port!=='55492'||ownerDB.port!=='55492'
   ||appDB.username!=='ozzyl_app'||ownerDB.username!=='ozzyl_owner'
   ||!disposableDb.test(appDB.pathname)||ownerDB.pathname!==appDB.pathname)
   throw Error('REFUSE_AUTH_BROWSER_OUTSIDE_DISPOSABLE_PG18');
 client=new pg.Client({connectionString:config.ownerUrl});
 await client.connect();
 await client.query('BEGIN');
 try{
  for(const [i,id] of [OWNER_A,CASHIER_A,OWNER_B].entries()){
   await client.query('INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,$4,now())',
    [id,'ocr-auth-qa-'+i+'-'+id.slice(0,8)+'@example.invalid','OCR Auth QA '+i,'test-only-unusable-password']);
  }
  for(const [i,shop,owner] of [[0,SHOP_A,OWNER_A],[1,SHOP_B,OWNER_B]] as const){
   await client.query(
    `INSERT INTO shops(id,slug,name,owner_user_id,active_until,subscription_mode)
       VALUES($1,$2,$3,$4,now()+interval '5 days','ONGOING')`,
    [shop,'ocr-auth-qa-'+i+'-'+shop.slice(0,8),'OCR Synthetic Shop '+i,owner]);
  }
  for(const [shop,user,role] of [
   [SHOP_A,OWNER_A,'OWNER'],[SHOP_A,CASHIER_A,'CASHIER'],[SHOP_B,OWNER_B,'OWNER']
  ]){
   await client.query('INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,$3)',[shop,user,role]);
  }
  for(const [i,user] of [OWNER_A,CASHIER_A,OWNER_B].entries())
   await client.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'3 hours\')',
    [tokenHash(TOKENS[i]),user]);
  await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK');throw e;}
});
test.afterAll(async()=>{await client?.end();});

test('original Fastify + PostgreSQL18 session, actual billing page and OCR review-only',async({page})=>{
 const errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.context().addCookies([{name:'ozzyl_session',value:TOKENS[0],url:APP}]);
 await page.goto('/app/billing');
 await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible({timeout:30000});
 const scan=page.getByRole('button',{name:/ছবি স্ক্যান করে ফর্ম পূরণ/});
 await expect(scan).toBeVisible();
 await expect(page.getByLabel('পণ্যের নাম',{exact:true}).first()).toHaveValue('');
 await scan.click();
 await page.getByLabel('OCR document photo').setInputFiles({
  name:'qa.png',mimeType:'image/png',buffer:syntheticPhoto()
 });
 await expect(page.getByRole('button',{name:'ছবি থেকে তথ্য পড়ুন'})).toBeEnabled();
 await expect(page.getByLabel('পণ্যের নাম',{exact:true}).first()).toHaveValue('');
 await page.getByRole('button',{name:'ছবি থেকে তথ্য পড়ুন'}).click();
 await expect(page.getByLabel('OCR ফাঁকা আইটেম লাইনে পণ্যের নাম')).toHaveValue('Browser QA Item',{timeout:30000});
 await expect(page.getByLabel('OCR প্রতি ইউনিট মূল্য (BDT)')).toHaveValue('49.00');
 await expect(page.getByLabel('পণ্যের নাম',{exact:true}).first()).toHaveValue('');
 await page.getByRole('button',{name:'যাচাই করা তথ্য ফর্মে বসান'}).click();
 await expect(page.getByLabel('পণ্যের নাম',{exact:true}).first()).toHaveValue('Browser QA Item');
 await expect(page.getByLabel('দাম').first()).toHaveValue('49.00');
 await expect(page.getByLabel('পরিমাণ',{exact:true}).first()).toHaveValue('2');
 const counts=await client.query(
  'SELECT (SELECT count(*)::int FROM invoices WHERE shop_id=$1) AS invoices, (SELECT count(*)::int FROM expenses WHERE shop_id=$1) AS expenses',[SHOP_A]);
 expect(counts.rows[0]).toEqual({invoices:0,expenses:0});
 expect(errors).toEqual([]);
});

test('real authenticated Fastify rejects missing session, another shop, and another actor job access',async({page})=>{
 await page.context().addCookies([{name:'ozzyl_session',value:TOKENS[0],url:APP}]);
 const junk=Buffer.alloc(100);junk.write('RIFF',0,'ascii');junk.write('WEBP',8,'ascii');
 const body={imageDataUrl:'data:image/webp;base64,'+junk.toString('base64')};
 const unauth=await request.newContext({baseURL:API,extraHTTPHeaders:{'x-ozzyl-client':'1'}});
 try{
  const missing=await unauth.post('/api/shops/'+SHOP_A+'/document-ai/jobs',{data:body});
  expect(missing.status()).toBe(401);
 }finally{await unauth.dispose();}
 const crossShop=await page.request.post('/api/shops/'+SHOP_B+'/document-ai/jobs',{data:body,headers:{'x-ozzyl-client':'1'}});
 expect(crossShop.status()).toBe(403);
 const own=await page.request.post('/api/shops/'+SHOP_A+'/document-ai/jobs',{data:body,headers:{'x-ozzyl-client':'1'}});
 expect(own.status()).toBe(202);
 const job=await own.json() as {jobId:string};
 expect(job.jobId).toMatch(/^[A-Za-z0-9_-]{24,64}$/);
 const cashier=await request.newContext({baseURL:API,extraHTTPHeaders:{Cookie:'ozzyl_session='+TOKENS[1]}});
 try{
  const crossActor=await cashier.get('/api/shops/'+SHOP_A+'/document-ai/jobs/'+job.jobId);
  expect(crossActor.status()).toBe(404);
 }finally{await cashier.dispose();}
 const ownPoll=await page.request.get('/api/shops/'+SHOP_A+'/document-ai/jobs/'+job.jobId);
 expect(ownPoll.status()).toBe(200);
 const result=await ownPoll.json() as {reviewRequired:boolean;authoritative:boolean};
 expect(result.reviewRequired).toBe(true);
 expect(result.authoritative).toBe(false);
});


test('original authenticated Catalog, Supplier, Expense and Customer forms expose opt-in OCR',async({page})=>{
 await page.context().addCookies([{name:'ozzyl_session',value:TOKENS[0],url:APP}]);
 await page.setViewportSize({width:1280,height:840});
 const scan=()=>page.getByRole('button',{name:/ছবি স্ক্যান করে ফর্ম পূরণ/});
 await page.goto('/app/catalog');
 await expect(scan().first()).toBeVisible({timeout:30000});
 await page.goto('/app/purchases');
 await expect(scan().first()).toBeVisible({timeout:30000});
 await page.locator('.purchase-tabs button').nth(1).click();
 await expect(scan().first()).toBeVisible();
 await page.goto('/app/customers');
 await expect(scan().first()).toBeVisible({timeout:30000});
 await page.goto('/app/expenses');
 await page.locator('button.expense-primary').click();
 await expect(page.getByRole('dialog').getByRole('button',{name:/ছবি স্ক্যান করে ফর্ম পূরণ/})).toBeVisible({timeout:30000});
 const counts=await client.query('SELECT (SELECT count(*)::int FROM invoices WHERE shop_id=$1) invoices,(SELECT count(*)::int FROM expenses WHERE shop_id=$1) expenses',[SHOP_A]);
 expect(counts.rows[0]).toEqual({invoices:0,expenses:0});
});
