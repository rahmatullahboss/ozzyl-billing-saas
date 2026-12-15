/** GL05AT-TX: disposable, network-isolated PostgreSQL 18 / SQL privileges QA.
 * Source-only private candidate; never point this script to a live database.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||
 process.env.CODESPACES)throw Error('GL05AT_TX_LOCAL_QA_ONLY');
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT',
 'PGDATABASE','BILLING_DATABASE_URL','BILLING_BACKUP_KEY_B64'])
 if(process.env[key])throw Error('EXTERNAL_DATABASE_TARGET_FORBIDDEN_'+key);
const name='gl05at-tx-'+randomBytes(5).toString('hex');
const token=randomBytes(20).toString('hex');
const shop='44444444-4444-4444-8444-444444444444',
 invoice='55555555-5555-4555-8555-555555555555',
 legacy='77777777-7777-4777-8777-777777777777',
 other='66666666-6666-4666-8666-666666666666',
 line='11111111-1111-4111-8111-111111111111',
 doc='33333333-3333-4333-8333-333333333333';
let created=false;
const docker=(args,input='',timeout=30000)=>{
 const r=spawnSync('docker',args,{encoding:'utf8',input,timeout,maxBuffer:5e6});
 if(r.error)throw r.error;
 return r;
};
function query(script,role='postgres',fail=false){
 const q=role==='postgres'?script:'SET ROLE '+role+'; '+script;
 const r=docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
  '-U','postgres','-d','postgres'],q);
 if(fail){
  assert.notEqual(r.status,0,'Unexpected successful SQL query');
  return r.stderr;
 }
 assert.equal(r.status,0,(r.stderr||'SQL error').slice(-2000));
 return r.stdout.trim();
}
const bundle='public.g17_private_partial_credit_bundle';
function ownerRead(id=invoice,mode='REPEATABLE READ READ ONLY',identity=shop,
 proof=token){
 return `BEGIN ISOLATION LEVEL ${mode};
  SET LOCAL app.shop_id='${identity}';
  SET LOCAL app.g17_bearer_token='${proof}';
  SELECT ${bundle}('${shop}','${id}')::text;
  COMMIT;`;
}
function read(id=invoice){
 return JSON.parse(query(ownerRead(id),'ozzyl_owner'));
}
try{
 const start=docker(['run','--rm','-d','--network','none',
  '--pull','never','--name',name,'-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18']);
 assert.equal(start.status,0,start.stderr);
 created=true;
 let ready=false;
 for(let i=0;i<80;i++){
  const ping=docker(['exec',name,'psql','-X','-qAt','-U','postgres',
   '-d','postgres','-c','SELECT 1'],'',2500);
  if(ping.status===0&&ping.stdout.trim()==='1'){ready=true;break;}
  await new Promise(r=>setTimeout(r,250));
 }
 assert.equal(ready,true,'ISOLATED_PG18_NOT_READY');
 // postgres:18 briefly serves initdb bootstrap before restarting final server.
 await new Promise(r=>setTimeout(r,1700));
 let stable=false;
 for(let i=0;i<50;i++){
  const ping=docker(['exec',name,'psql','-X','-qAt','-U','postgres',
   '-d','postgres','-c','SELECT 1'],'',2500);
  if(ping.status===0&&ping.stdout.trim()==='1'){stable=true;break;}
  await new Promise(r=>setTimeout(r,250));
 }
 assert.equal(stable,true,'PG18_FINAL_SERVER_NOT_READY');

 query(`
 CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS;
 CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS;
 CREATE TABLE public.sessions(shop_id uuid,user_id uuid,token_hash text,expires_at timestamptz);
 CREATE TABLE public.invoices(shop_id uuid,id uuid,status text,tracked_order boolean,
  voided_at timestamptz,created_at timestamptz,total_minor bigint,
  paid_minor bigint,discount_minor bigint);
 CREATE TABLE public.invoice_lines(shop_id uuid,invoice_id uuid,id uuid,
  line_no int,quantity numeric,total_minor bigint);
 CREATE TABLE public.invoice_order_partial_returns(shop_id uuid,invoice_id uuid,id uuid,
  recorded_at timestamptz,credit_minor bigint,refund_minor bigint,recorded_only boolean);
 CREATE TABLE public.invoice_order_partial_return_lines(shop_id uuid,invoice_id uuid,
  partial_return_id uuid,invoice_line_id uuid,quantity numeric,credit_minor bigint);
 CREATE TABLE public.invoice_order_returns(shop_id uuid,invoice_id uuid);
 CREATE TABLE public.refund_records(shop_id uuid,invoice_id uuid,partial_return_id uuid);
 CREATE TABLE public.invoice_payments(shop_id uuid,invoice_id uuid,amount_minor bigint,
  g16_correction_source_payment_id uuid,g16_correction_paired_payment_id uuid);
 CREATE TABLE public.invoice_tax_snapshots(shop_id uuid,invoice_id uuid,
  subtotal_minor bigint,tax_minor bigint,total_minor bigint,
  rate_bps int,policy_version bigint,calculation_mode text);
 CREATE FUNCTION public.g17_chart_owner_authorized(p_shop uuid) RETURNS boolean
 LANGUAGE sql STABLE AS $auth$ SELECT EXISTS(SELECT 1 FROM public.sessions s
  WHERE s.shop_id=p_shop AND s.token_hash=encode(sha256(convert_to(
   NULLIF(current_setting('app.g17_bearer_token',true),''),'UTF8')),'hex')
   AND s.expires_at>clock_timestamp()) $auth$;
 GRANT USAGE,CREATE ON SCHEMA public TO ozzyl_owner;
 GRANT SELECT ON ALL TABLES IN SCHEMA public TO ozzyl_owner;
 GRANT EXECUTE ON FUNCTION public.g17_chart_owner_authorized(uuid) TO ozzyl_owner;
 ALTER TABLE public.invoice_tax_snapshots ENABLE ROW LEVEL SECURITY;
 ALTER TABLE public.invoice_tax_snapshots FORCE ROW LEVEL SECURITY;
 CREATE POLICY tax_owner_scope ON public.invoice_tax_snapshots FOR SELECT
  TO ozzyl_owner USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
 INSERT INTO public.sessions VALUES
 ('${shop}','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  encode(sha256(convert_to('${token}','UTF8')),'hex'),now()+interval '1 day');
 INSERT INTO public.invoices VALUES
 ('${shop}','${invoice}','POSTED',true,null,now()-interval '1 hour',1100,600,0),
 ('${shop}','${legacy}','POSTED',true,null,now()-interval '1 hour',1000,200,0),
 ('${other}','${invoice}','POSTED',true,null,now()-interval '1 hour',2000,200,0);
 INSERT INTO public.invoice_lines VALUES
 ('${shop}','${invoice}','${line}',1,10,1000),
 ('${shop}','${legacy}','88888888-8888-4888-8888-888888888888',1,10,1000),
 ('${other}','${invoice}','99999999-9999-4999-8999-999999999999',1,10,2000);
 INSERT INTO public.invoice_order_partial_returns VALUES
 ('${shop}','${invoice}','${doc}','2026-12-01T09:01:02Z',550,0,true),
 ('${shop}','${legacy}','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '2026-12-01T09:01:02Z',500,0,true),
 ('${other}','${invoice}','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  '2026-12-01T09:01:02Z',999999,0,true);
 INSERT INTO public.invoice_order_partial_return_lines VALUES
 ('${shop}','${invoice}','${doc}','${line}',5,550),
 ('${shop}','${legacy}','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  '88888888-8888-4888-8888-888888888888',5,500),
 ('${other}','${invoice}','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  '99999999-9999-4999-8999-999999999999',5,999999);
 INSERT INTO public.invoice_payments(shop_id,invoice_id,amount_minor) VALUES
 ('${shop}','${invoice}',600),('${shop}','${legacy}',200);
 INSERT INTO public.invoice_tax_snapshots VALUES
 ('${shop}','${invoice}',1000,100,1100,1000,3,'EXCLUSIVE');
 `);

 const taxCandidate=readFileSync(
  new URL('../sql/candidates/gl05as_partial_original_tax_private_UNNUMBERED.sql',
   import.meta.url),'utf8');
 const bundleCandidate=readFileSync(
  new URL('../sql/candidates/gl05at_tx_private_partial_credit_bundle_UNNUMBERED.sql',
   import.meta.url),'utf8');
 query('BEGIN; '+taxCandidate+bundleCandidate+
  ' ALTER FUNCTION public.g17_private_partial_original_tax_evidence(uuid,uuid) OWNER TO ozzyl_owner;'+
  ' ALTER FUNCTION public.g17_private_partial_credit_bundle(uuid,uuid) OWNER TO ozzyl_owner; COMMIT;');
 assert.equal(query(`SELECT has_function_privilege(
  'ozzyl_app','${bundle}(uuid,uuid)','EXECUTE')`),'f');
 assert.equal(query(`SELECT has_table_privilege(
  'ozzyl_app','public.invoice_tax_snapshots','SELECT')`),'f');
 const taxed=read();
 assert.deepEqual([taxed.mode,taxed.shopId,taxed.invoiceId,taxed.canPostJournal,
  taxed.taxAllocationMinor,taxed.refundSettlementVerified],
  ['GL05AT_PRIVATE_SNAPSHOT_BUNDLE_V1',shop,invoice,false,null,false]);
 assert.equal(taxed.originalTaxEvidence.taxMinor,'100');
 assert.deepEqual([taxed.invoiceLines.length,taxed.documents.length,taxed.partialLines.length],[1,1,1]);
 assert.deepEqual([taxed.invoiceLines[0].invoiceLineId,taxed.documents[0].creditMinor,
  taxed.partialLines[0].creditMinor],[line,'550','550']);
 assert.equal(JSON.stringify(taxed).includes('999999'),false,'cross-tenant source leaked');
 const untaxed=read(legacy);
 assert.equal(untaxed.originalTaxEvidence.taxSnapshotCount,'0');
 assert.equal(untaxed.originalTaxEvidence.taxMinor,null);
 assert.equal(untaxed.partialLines[0].creditMinor,'500');
 assert.equal(query(`SELECT count(*)::text FROM public.gl_journal_entries`, 'postgres',true)
  .includes('does not exist'),true,'QA table unexpectedly present');

 assert.match(query(ownerRead(invoice,'READ COMMITTED READ ONLY'),
  'ozzyl_owner',true),/G17_PARTIAL_SNAPSHOT_READONLY_REQUIRED/);
 assert.match(query(ownerRead(invoice,'REPEATABLE READ READ WRITE'),
  'ozzyl_owner',true),/G17_PARTIAL_SNAPSHOT_READONLY_REQUIRED/);
 assert.match(query(ownerRead(invoice,'REPEATABLE READ READ ONLY',other),
  'ozzyl_owner',true),/G17_OWNER_AUTH_REQUIRED/);
 assert.match(query(ownerRead(invoice,'REPEATABLE READ READ ONLY',shop,'not-current'),
  'ozzyl_owner',true),/G17_OWNER_AUTH_REQUIRED/);
 assert.match(query(ownerRead(invoice),'ozzyl_app',true),/permission denied for function/);
 query(`INSERT INTO public.invoice_order_partial_return_lines VALUES
 ('${shop}','${invoice}','cccccccc-cccc-4ccc-8ccc-cccccccccccc','${line}',1,1)`);
 assert.match(query(ownerRead(),'ozzyl_owner',true),/G17_PARTIAL_ORPHAN_LINE_INVALID/);
 query(`DELETE FROM public.invoice_order_partial_return_lines
  WHERE partial_return_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'`);
 query(`UPDATE public.invoice_tax_snapshots SET tax_minor=101
  WHERE shop_id='${shop}' AND invoice_id='${invoice}'`);
 assert.match(query(ownerRead(),'ozzyl_owner',true),/G17_PARTIAL_ORIGINAL_TAX_INVALID/);
 query(`UPDATE public.invoice_tax_snapshots SET tax_minor=100
  WHERE shop_id='${shop}' AND invoice_id='${invoice}'`);
 query(`UPDATE public.invoice_payments SET amount_minor=599
  WHERE shop_id='${shop}' AND invoice_id='${invoice}'`);
 assert.match(query(ownerRead(),'ozzyl_owner',true),/G17_PARTIAL_ORIGINAL_PAYMENT_INVALID/);
 query(`UPDATE public.invoice_payments SET amount_minor=600
  WHERE shop_id='${shop}' AND invoice_id='${invoice}'`);
 query(`INSERT INTO public.invoice_order_partial_returns
  SELECT '${shop}'::uuid,'${invoice}'::uuid,md5(x::text)::uuid,
  now(),1,0,true FROM generate_series(2,51) x`);
 assert.match(query(ownerRead(),'ozzyl_owner',true),/G17_PARTIAL_DOCUMENT_SCOPE_INVALID|G17_PARTIAL_DOCUMENT_CAP/);
 console.log(JSON.stringify({
  status:'GL05AT_TX_ISOLATED_PG18_PASS',
  taxedSource:true,legacyZeroTax:true,
  oneSnapshot:true,repeatableReadRequired:true,readOnlyRequired:true,
  noAppPrivilege:true,ownerAndTenantBound:true,
  orphanRejected:true,forgedTaxAndPaymentRejected:true,
  cappedDocuments:true,productionChanged:false}));
}finally{
 if(created){
  const r=docker(['rm','-f',name],'',15000);
  if(r.status!==0)process.stderr.write('GL05AT_TX_TEST_CLEANUP_FAILED\n');
 }
}
