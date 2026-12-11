import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='sup-stmt-api-'+randomBytes(4).toString('hex'),db='supstmtqa';
const password=randomBytes(24).toString('hex'),appPassword=randomBytes(24).toString('hex');
const d=args=>execFileSync('docker',args,{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim();
let started=false,client;
try{
 d(['run','--rm','-d','--pull=never','--name',tag,'--publish','127.0.0.1::5432',
  '-e','POSTGRES_DB='+db,'-e','POSTGRES_PASSWORD='+password,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(d(['port',tag,'5432/tcp']))?.[1];assert.ok(port);
 const ownerUrl='postgres://postgres:'+password+'@127.0.0.1:'+port+'/'+db;
 for(let i=0;i<90;i++){const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1000});try{await c.connect();client=c;break;}catch{await c.end().catch(()=>{});await sleep(200);}}
 assert.ok(client);
 await client.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
  DATABASE_URL:'postgres://ozzyl_app:'+appPassword+'@127.0.0.1:'+port+'/'+db,
  DATABASE_APP_PASSWORD:appPassword,DATABASE_APP_POOL_MAX:'2'});
 const {migrate}=await import('../src/migrate.ts');
 await migrate();
 const {pool}=await import('../src/db.ts');
 const {buildApp}=await import('../src/app.ts');
 const app=await buildApp();
 const shop='44444444-4444-4444-8444-444444444444', supplier='55555555-5555-4555-8555-555555555555';
 const owner='11111111-1111-4111-8111-111111111111';
 const product='66666666-6666-4666-8666-666666666666';
 const order='77777777-7777-4777-8777-777777777777';
 const receipt='88888888-8888-4888-8888-888888888888';
 const payable='99999999-9999-4999-8999-999999999999';
 const pol='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const prl='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 const ownerTok='a'.repeat(64);
 const hashTok=s=>createHash('sha256').update(s).digest('hex');
 await client.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,'o@example.com','O','x',now())`,[owner]);
 await client.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,'s1','S1',$2,now()+interval '30 days')`,[shop,owner]);
 await client.query(`INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)`,[shop,owner]);
 await client.query(`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')`,[hashTok(ownerTok),owner]);
 await client.query(`INSERT INTO catalog_products(id,shop_id,name,unit_price_minor,active) VALUES($1,$2,'Rice',5000,true)`,[product,shop]);
 await client.query(`INSERT INTO retail_suppliers(id,shop_id,name,active,created_by) VALUES($1,$2,'Supplier A',true,$3)`,[supplier,shop,owner]);
 await client.query(`INSERT INTO purchase_orders(id,shop_id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at,created_at) VALUES($1,$2,$3,'RECEIVED',10000,$4,$4,now()-interval '40 days',now()-interval '40 days')`,[order,shop,supplier,owner]);
 await client.query(`INSERT INTO purchase_order_lines(id,shop_id,purchase_order_id,product_id,line_no,product_name,sale_unit_code,package_label,base_units_per_pack,pack_quantity,ordered_base_units,unit_cost_minor,line_total_minor) VALUES($1,$2,$3,$4,1,'Rice','PCS','bag',1,1,1,10000,10000)`,[pol,shop,order,product]);
 await client.query(`INSERT INTO purchase_receipts(id,shop_id,order_id,received_by,total_minor,created_at) VALUES($1,$2,$3,$4,10000,now()-interval '40 days')`,[receipt,shop,order,owner]);
 await client.query(`INSERT INTO purchase_receipt_lines(id,shop_id,receipt_id,order_id,purchase_order_line_id,product_id,received_pack_quantity,received_base_units,received_cost_minor,stock_before,stock_after) VALUES($1,$2,$3,$4,$5,$6,1,1,10000,0,1)`,[prl,shop,receipt,order,pol,product]);
 await client.query(`INSERT INTO purchase_payables(id,shop_id,receipt_id,order_id,supplier_id,original_amount_minor,created_at) VALUES($1,$2,$3,$4,$5,10000,now()-interval '40 days')`,[payable,shop,receipt,order,supplier]);
 await client.query(`INSERT INTO purchase_supplier_payments(id,shop_id,payable_id,recorded_by,amount_minor,method,reference) VALUES(gen_random_uuid(),$1,$2,$3,3000,'CASH','ref1')`,[shop,payable,owner]);

 const noAuth=await app.inject({method:'GET',url:`/api/shops/${shop}/suppliers/${supplier}/statement`});
 assert.equal(noAuth.statusCode,401);
 const res=await app.inject({method:'GET',url:`/api/shops/${shop}/suppliers/${supplier}/statement?asOfDate=${new Date().toISOString().slice(0,10)}`,headers:{cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'}});
 assert.equal(res.statusCode,200);
 const body=res.json();
 assert.equal(body.supplierId, supplier);
 assert.equal(body.openingDueMinor, 0);
 assert.equal(body.totalChargeMinor, 10000);
 assert.equal(body.totalPaymentMinor, 3000);
 assert.equal(body.totalApOffsetMinor, 0);
 assert.equal(body.closingDueMinor, 7000);
 assert.equal(body.lineCount, 2);
 assert.equal(body.lines[0].kind, 'PAYABLE_CHARGE');
 assert.equal(body.lines[0].runningDueMinor, 10000);
 assert.equal(body.lines[1].kind, 'SUPPLIER_PAYMENT');
 assert.equal(body.lines[1].runningDueMinor, 7000);
 console.log('SUPPLIER_STATEMENT_API_PG18_PASS', JSON.stringify({lines:body.lineCount,closing:body.closingDueMinor}));
 await app.close();
 await pool.end();
} finally {
 if(client) await client.end().catch(()=>{});
 if(started) try{execFileSync('docker',['rm','-f',tag],{stdio:'ignore'});}catch{}
}
