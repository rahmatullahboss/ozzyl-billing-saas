/** GL05AT: ephemeral PostgreSQL 18 proof for bounded original/partial source SELECTs.
 * --network none, no exposed ports, no production credentials, no live SQL.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {
 originalPartialCreditLinesSql,
 originalPartialCreditDocumentsSql,
 originalPartialCreditReturnLinesSql
} from '../src/retail/gl-partial-return-credit-source-sql.ts';

if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||
 process.env.CODESPACES)throw Error('GL05AT_LOCAL_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE',
 'BILLING_DATABASE_URL'])if(process.env[k])throw Error('EXTERNAL_TARGET_FORBIDDEN_'+k);
const name='gl05at-'+randomBytes(5).toString('hex');
const shop='44444444-4444-4444-8444-444444444444',
 other='66666666-6666-4666-8666-666666666666',
 invoice='55555555-5555-4555-8555-555555555555',
 l1='11111111-1111-4111-8111-111111111111',
 l2='22222222-2222-4222-8222-222222222222',
 d1='33333333-3333-4333-8333-333333333333',
 d2='77777777-7777-4777-8777-777777777777';
let started=false;
function docker(args,input='',timeout=25000){
 const r=spawnSync('docker',args,{encoding:'utf8',input,timeout,maxBuffer:4e6});
 if(r.error)throw r.error;
 return r;
}
function sql(query,expectFail=false){
 const r=docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
  '-U','postgres','-d','postgres'],query);
 if(expectFail){assert.notEqual(r.status,0,'SQL unexpectedly succeeded');return r.stderr;}
 assert.equal(r.status,0,(r.stderr||'isolated SQL failure').slice(-1200));
 return r.stdout.trim();
}
try{
 const start=docker(['run','--rm','-d','--network','none','--pull','never',
  '--name',name,'-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18']);
 assert.equal(start.status,0,start.stderr);
 started=true;
 let ready=false;
 for(let i=0;i<80;i++){
  const check=docker(['exec',name,'psql','-X','-qAt','-U','postgres',
   '-d','postgres','-c','SELECT 1'],'',2200);
  if(check.status===0&&check.stdout.trim()==='1'){ready=true;break;}
  await new Promise(r=>setTimeout(r,250));
 }
 assert.equal(ready,true,'PG18_FINAL_SERVER_NOT_READY');
 sql(`
 CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS;
 CREATE TABLE public.invoice_lines(shop_id uuid,invoice_id uuid,id uuid,
  line_no integer,quantity numeric,total_minor bigint);
 CREATE TABLE public.invoice_order_partial_returns(shop_id uuid,invoice_id uuid,
  id uuid,recorded_at timestamptz,credit_minor bigint,
  refund_minor bigint,recorded_only boolean);
 CREATE TABLE public.invoice_order_partial_return_lines(shop_id uuid,invoice_id uuid,
  partial_return_id uuid,invoice_line_id uuid,quantity numeric,credit_minor bigint);
 GRANT USAGE ON SCHEMA public TO ozzyl_app;
 GRANT SELECT ON public.invoice_lines,public.invoice_order_partial_returns,
 public.invoice_order_partial_return_lines TO ozzyl_app;
 INSERT INTO public.invoice_lines VALUES
 ('${shop}','${invoice}','${l1}',1,3,1000),
 ('${shop}','${invoice}','${l2}',2,1,1),
 ('${other}','${invoice}','88888888-8888-4888-8888-888888888888',3,1,999999);
 INSERT INTO public.invoice_order_partial_returns VALUES
 ('${shop}','${invoice}','${d1}','2026-12-01T09:01:02Z',333,0,true),
 ('${shop}','${invoice}','${d2}','2026-12-02T09:01:02Z',333,0,true),
 ('${other}','${invoice}','99999999-9999-4999-8999-999999999999',
  '2026-12-03T09:01:02Z',999999,0,true);
 INSERT INTO public.invoice_order_partial_return_lines VALUES
 ('${shop}','${invoice}','${d1}','${l1}',1,333),
 ('${shop}','${invoice}','${d2}','${l1}',1,333),
 ('${other}','${invoice}','99999999-9999-4999-8999-999999999999',
  '88888888-8888-4888-8888-888888888888',1,999999),
 ('${shop}','${invoice}','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '${l1}',1,333);
 `);
 const statements=[
  ['credit_lines',originalPartialCreditLinesSql,[
   [shop,invoice,l1,'1','3','1000'].join('|'),
   [shop,invoice,l2,'2','1','1'].join('|')
  ],2],
  ['credit_documents',originalPartialCreditDocumentsSql,[
   [shop,invoice,d1,'2026-12-01T09:01:02.000000Z','333','0','t'].join('|'),
   [shop,invoice,d2,'2026-12-02T09:01:02.000000Z','333','0','t'].join('|')
  ],2],
  ['credit_return_lines',originalPartialCreditReturnLinesSql,[
   [shop,invoice,d1,l1,'1','333'].join('|'),
   [shop,invoice,d2,l1,'1','333'].join('|')
  ],2]
 ];
 for(const [name,query,expected,count] of statements){
  const text=`SET ROLE ozzyl_app;
   PREPARE ${name}(uuid,uuid) AS ${query};
   EXECUTE ${name}('${shop}','${invoice}');`;
  const rows=sql(text).split('\n').filter(Boolean);
  assert.deepEqual(rows,expected,'source row/order/tenant mismatch '+name);
  assert.equal(rows.length,count);
  assert.equal(sql(`SET ROLE ozzyl_app; PREPARE ${name}(uuid,uuid) AS ${query};
   EXECUTE ${name}('${shop}','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');`),'',
   'invoice binding leaked '+name);
 }
 console.log(JSON.stringify({status:'GL05AT_ISOLATED_PG18_SELECT_PASS',
  sourceQueries:3,exactRows:6,tenantIsolation:true,orphanLineExcluded:true,
  boundByShopAndInvoice:true,productionChanged:false}));
}finally{
 if(started)docker(['rm','-f',name],'',15000);
}
