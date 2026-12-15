/** GL05AS: ephemeral network-isolated PostgreSQL 18 proof; never a live DB. */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||
  process.env.CODESPACES)throw Error('LOCAL_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_TARGET_FORBIDDEN_'+k);
const name='gl05as-'+randomBytes(5).toString('hex');
const token=randomBytes(18).toString('hex');
const shop='44444444-4444-4444-8444-444444444444';
const other='66666666-6666-4666-8666-666666666666';
const invoice='55555555-5555-4555-8555-555555555555';
const legacy='77777777-7777-4777-8777-777777777777';
let started=false;
function docker(args,input='',timeout=30000){
 const r=spawnSync('docker',args,{input,encoding:'utf8',timeout,maxBuffer:3e6});
 if(r.error)throw r.error;
 return r;
}
function sql(text,role='postgres',failure=false){
 const input=role==='postgres'?text:'SET ROLE '+role+'; '+text;
 const r=docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
  '-U','postgres','-d','postgres'],input);
 if(failure){assert.notEqual(r.status,0,'SQL unexpectedly succeeded');return r.stderr;}
 assert.equal(r.status,0,(r.stderr||'SQL failed').slice(-1200));
 return r.stdout.trim();
}
try{
 // No published port, no network at all; only docker exec can access this fixture.
 const start=docker(['run','--rm','-d','--network','none','--pull','never',
  '--name',name,'-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18']);
 assert.equal(start.status,0,start.stderr);
 started=true;
 let ready=false;
 for(let i=0;i<80;i++){
  if(docker(['exec',name,'pg_isready','-U','postgres','-d','postgres'], '',2500).status===0){
   ready=true;break;
  }
  await new Promise(r=>setTimeout(r,200));
 }
 assert.equal(ready,true,'ISOLATED_PG18_NOT_READY');
 // The image briefly runs an initdb bootstrap server before restarting the
 // final server. Do not race that handover after pg_isready first succeeds.
 await new Promise(r=>setTimeout(r,1700));
 let persistent=false;
 for(let i=0;i<40;i++){
  const probe=docker(['exec',name,'psql','-X','-qAt','-U','postgres','-d','postgres','-c','SELECT 1'],'',2500);
  if(probe.status===0&&probe.stdout.trim()==='1'){persistent=true;break;}
  await new Promise(r=>setTimeout(r,250));
 }
 assert.equal(persistent,true,'PG18_FINAL_SERVER_NOT_READY');
 sql(`
 CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS;
 CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS;
 CREATE TABLE public.sessions(shop_id uuid,user_id uuid,token_hash text,expires_at timestamptz);
 CREATE TABLE public.invoices(shop_id uuid,id uuid,status text,tracked_order boolean,
  voided_at timestamptz,created_at timestamptz,total_minor bigint,paid_minor bigint,
  discount_minor bigint);
 CREATE TABLE public.invoice_order_partial_returns(shop_id uuid,invoice_id uuid,id uuid);
 CREATE TABLE public.invoice_order_returns(shop_id uuid,invoice_id uuid);
 CREATE TABLE public.refund_records(shop_id uuid,invoice_id uuid,partial_return_id uuid);
 CREATE TABLE public.invoice_payments(shop_id uuid,invoice_id uuid,amount_minor bigint,
  g16_correction_source_payment_id uuid,g16_correction_paired_payment_id uuid);
 CREATE TABLE public.invoice_lines(shop_id uuid,invoice_id uuid,total_minor bigint);
 CREATE TABLE public.invoice_tax_snapshots(shop_id uuid,invoice_id uuid,
  subtotal_minor bigint,tax_minor bigint,total_minor bigint,
  rate_bps integer,policy_version bigint,calculation_mode text);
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
 ('${other}','${invoice}','POSTED',true,null,now()-interval '1 hour',1100,600,0);
 INSERT INTO public.invoice_order_partial_returns VALUES
 ('${shop}','${invoice}','88888888-8888-4888-8888-888888888888'),
 ('${shop}','${legacy}','99999999-9999-4999-8999-999999999999');
 INSERT INTO public.invoice_payments(shop_id,invoice_id,amount_minor)
 VALUES ('${shop}','${invoice}',600),('${shop}','${legacy}',200);
 INSERT INTO public.invoice_lines VALUES
 ('${shop}','${invoice}',1000),('${shop}','${legacy}',1000);
 INSERT INTO public.invoice_tax_snapshots VALUES
 ('${shop}','${invoice}',1000,100,1100,1000,3,'EXCLUSIVE');
 `);
 const candidate=readFileSync(new URL('../sql/candidates/gl05as_partial_original_tax_private_UNNUMBERED.sql',import.meta.url),'utf8');
 sql('BEGIN; '+candidate+' ALTER FUNCTION public.g17_private_partial_original_tax_evidence(uuid,uuid) OWNER TO ozzyl_owner; COMMIT;');
 assert.equal(sql("SELECT has_function_privilege('ozzyl_app','public.g17_private_partial_original_tax_evidence(uuid,uuid)','EXECUTE')"),'f');
 assert.equal(sql("SELECT has_table_privilege('ozzyl_app','public.invoice_tax_snapshots','SELECT')"),'f');
 const auth=`SET app.shop_id='${shop}'; SET app.g17_bearer_token='${token}'; `;
 const invoke=(id)=>auth+`SELECT public.g17_private_partial_original_tax_evidence('${shop}','${id}')::text`;
 assert.equal(sql(auth+`SELECT public.g17_chart_owner_authorized('${shop}')::text`,'ozzyl_owner'),'true','ISOLATED_OWNER_AUTH_NOT_VISIBLE');
 const proof=JSON.parse(sql(invoke(invoice),'ozzyl_owner'));
 assert.deepEqual([proof.shopId,proof.invoiceId,proof.invoiceTotalMinor,
  proof.invoicePaidMinor,proof.taxSnapshotCount,proof.taxMinor,proof.taxRateBps],
  [shop,invoice,'1100','600','1','100','1000']);
 const legacyProof=JSON.parse(sql(invoke(legacy),'ozzyl_owner'));
 assert.equal(legacyProof.taxSnapshotCount,'0');
 assert.equal(legacyProof.taxMinor,null);
 assert.match(sql(auth+`SELECT public.g17_private_partial_original_tax_evidence('${other}','${invoice}')`,
  'ozzyl_owner',true),/G17_OWNER_AUTH_REQUIRED/);
 assert.match(sql(`SELECT public.g17_private_partial_original_tax_evidence('${shop}','${invoice}')`,
  'ozzyl_owner',true),/G17_OWNER_AUTH_REQUIRED/);
 assert.match(sql(invoke(invoice),'ozzyl_app',true),/permission denied for function/);
 sql(`UPDATE public.invoice_tax_snapshots SET tax_minor=101
 WHERE shop_id='${shop}' AND invoice_id='${invoice}'`);
 assert.match(sql(invoke(invoice),'ozzyl_owner',true),/G17_PARTIAL_ORIGINAL_TAX_INVALID/);
 sql(`UPDATE public.invoice_tax_snapshots SET tax_minor=100
 WHERE shop_id='${shop}' AND invoice_id='${invoice}'`);
 sql(`UPDATE public.invoice_payments SET amount_minor=599
 WHERE shop_id='${shop}' AND invoice_id='${invoice}'`);
 assert.match(sql(invoke(invoice),'ozzyl_owner',true),/G17_PARTIAL_ORIGINAL_PAYMENT_INVALID/);
 sql(`UPDATE public.invoice_payments SET amount_minor=600
 WHERE shop_id='${shop}' AND invoice_id='${invoice}'`);
 sql(`INSERT INTO public.invoice_tax_snapshots VALUES
 ('${shop}','${invoice}',1000,100,1100,1000,3,'EXCLUSIVE')`);
 assert.match(sql(invoke(invoice),'ozzyl_owner',true),/G17_PARTIAL_ORIGINAL_TAX_CARDINALITY_INVALID/);
 sql(`DELETE FROM public.invoice_tax_snapshots WHERE ctid IN (
 SELECT ctid FROM public.invoice_tax_snapshots
 WHERE shop_id='${shop}' AND invoice_id='${invoice}' LIMIT 1)`);
 sql(`UPDATE public.invoices SET status=NULL
 WHERE shop_id='${shop}' AND id='${invoice}'`);
 assert.match(sql(invoke(invoice),'ozzyl_owner',true),/G17_PARTIAL_ORIGINAL_INVOICE_INVALID/);
 assert.match(sql(`SET app.shop_id='${other}'; SET app.g17_bearer_token='${token}';
 SELECT public.g17_private_partial_original_tax_evidence('${shop}','${invoice}')`,
 'ozzyl_owner',true),/G17_OWNER_AUTH_REQUIRED/);
 console.log(JSON.stringify({status:'GL05AS_ISOLATED_PG18_PASS',
  taxedOriginal:true,legacyUntaxed:true,crossTenantDenied:true,
  anonymousDenied:true,appDenied:true,forgedTaxDenied:true,
  forgedPaymentDenied:true,duplicateTaxDenied:true,nullLifecycleDenied:true,
  tenantGucMismatchDenied:true,productionChanged:false}));
}finally{
 if(started)docker(['rm','-f',name],'',15000);
}
