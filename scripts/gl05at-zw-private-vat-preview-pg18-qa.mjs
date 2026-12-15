/** GL05AT-ZW: disposable --network none PostgreSQL 18 source-only VAT preview.
 * Never connect to external DB, install the candidate in Production, post GL,
 * mutate a merchant tax snapshot, authorize VAT credit or certify settlement.
 */
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {assessPrivateOriginalTaxProof} from '../src/retail/gl-partial-original-tax-proof.js';
import {previewG16VatReturnAllocation} from '../src/retail/gl-partial-vat-allocation-preview.js';

if(process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES||
 process.env.NODE_ENV==='production')throw Error('ZW_PCARE_LOCAL_QA_ONLY');
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT',
 'PGDATABASE','BILLING_DATABASE_URL','BILLING_BACKUP_KEY_B64'])
 if(process.env[key])throw Error('EXTERNAL_TARGET_FORBIDDEN_'+key);
const name='gl05at-zw-'+randomBytes(5).toString('hex'),token=randomBytes(22).toString('hex');
const shop='44444444-4444-4444-8444-444444444444',
 other='66666666-6666-4666-8666-666666666666',
 invoice='55555555-5555-4555-8555-555555555555',
 secondary='77777777-7777-4777-8777-777777777777',
 line1='11111111-1111-4111-8111-111111111111',
 line2='22222222-2222-4222-8222-222222222222',
 line3='99999999-9999-4999-8999-999999999999',
 doc1='33333333-3333-4333-8333-333333333333',
 doc2='88888888-8888-4888-8888-888888888888',
 doc3='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const proposal=[
 {documentId:doc1,lines:[{invoiceLineId:line1,quantity:'1'},
                       {invoiceLineId:line2,quantity:'1'}]},
 {documentId:doc2,lines:[{invoiceLineId:line1,quantity:'1'},
                       {invoiceLineId:line2,quantity:'1'}]}
];
let started=false;
function docker(args,input='',timeout=35000){
 const q=spawnSync('docker',args,{encoding:'utf8',input,timeout,maxBuffer:6e6});
 if(q.error)throw q.error;return q;
}
function query(statement,role='postgres',shouldFail=false){
 const source=role==='postgres'?statement:'SET ROLE '+role+'; '+statement;
 const q=docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
  '-U','postgres','-d','postgres'],source);
 if(shouldFail){assert.notEqual(q.status,0,'EXPECTED_SQL_DENIAL');return q.stderr;}
 assert.equal(q.status,0,(q.stderr||'SQL_FAILED').slice(-2800));
 return q.stdout.trim();
}
const qJson=x=>JSON.stringify(x).replaceAll("'","''");
const settings=(scopedShop=shop,bearer=token)=>`SET LOCAL app.shop_id='${scopedShop}';
 SET LOCAL app.g17_bearer_token='${bearer}';`;
function sourceRead({id=invoice,items=proposal,
 mode='REPEATABLE READ READ ONLY',scopedShop=shop,bearer=token}={}){
 return `BEGIN ISOLATION LEVEL ${mode};
 ${settings(scopedShop,bearer)}
 SELECT public.g17_private_r09_vat_return_proposal(
  '${shop}'::uuid,'${id}'::uuid,'${qJson(items)}'::jsonb)::text;
 COMMIT;`;
}
const read=(args={})=>JSON.parse(query(sourceRead(args),'ozzyl_owner'));
function tsPreview({id=invoice,gross='800',discount='10',net='790',
 tax='79',rate='1000',paid='200',quantity='2',
 originalLines=[{id:line1,gross:'401',lineNo:'1'},
  {id:line2,gross:'399',lineNo:'2'}],items=proposal}={}){
 const total=(BigInt(net)+BigInt(tax)).toString();
 const financial={invoiceTotalMinor:total,invoicePaidMinor:paid,
  invoiceDiscountMinor:discount,lineGrossMinor:gross,
  lineCount:String(originalLines.length),taxSnapshotCount:null,
  taxSubtotalMinor:null,taxMinor:null,taxTotalMinor:null,
  taxRateBps:null,taxPolicyVersion:null,taxCalculationMode:null};
 const raw={shopId:shop,invoiceId:id,...financial,taxSnapshotCount:'1',
  taxSubtotalMinor:net,taxMinor:tax,taxTotalMinor:total,
  taxRateBps:rate,taxPolicyVersion:'3',taxCalculationMode:'EXCLUSIVE'};
 const originalTax=assessPrivateOriginalTaxProof(shop,id,financial,raw);
 assert.equal(originalTax.status,'MATCHED_NOT_ALLOCATED');
 return previewG16VatReturnAllocation({shopId:shop,invoiceId:id,originalTax,
  invoiceLines:originalLines.map(l=>({shopId:shop,invoiceId:id,
   invoiceLineId:l.id,grossMinor:l.gross,lineNo:l.lineNo,quantity})),
  proposedDocuments:items});
}
try{
 const up=docker(['run','--rm','-d','--network','none','--pull','never',
  '--name',name,'-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18']);
 assert.equal(up.status,0,up.stderr);started=true;
 let initial=false;
 for(let i=0;i<80;i++){
  const ping=docker(['exec',name,'psql','-X','-qAt','-U','postgres','-d','postgres',
   '-c','SELECT 1'],'',2500);
  if(ping.status===0&&ping.stdout.trim()==='1'){initial=true;break;}
  await new Promise(r=>setTimeout(r,250));
 }
 assert.equal(initial,true,'PG18_DOCKER_INIT_NOT_READY');
 await new Promise(r=>setTimeout(r,1800));
 let stable=false;
 for(let i=0;i<60;i++){
  const ping=docker(['exec',name,'psql','-X','-qAt','-U','postgres','-d','postgres',
   '-c','SELECT 1'],'',2500);
  if(ping.status===0&&ping.stdout.trim()==='1'){stable=true;break;}
  await new Promise(r=>setTimeout(r,250));
 }
 assert.equal(stable,true,'PG18_FINAL_SERVER_NOT_READY');
 assert.match(query('SHOW server_version_num;'),/^18/);

 query(`
 CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS;
 CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS;
 CREATE TABLE public.sessions(shop_id uuid,user_id uuid,token_hash text,expires_at timestamptz);
 CREATE TABLE public.invoices(shop_id uuid,id uuid,status text,tracked_order boolean,
   voided_at timestamptz,created_at timestamptz,total_minor bigint,
   paid_minor bigint,discount_minor bigint);
 CREATE TABLE public.invoice_lines(shop_id uuid,invoice_id uuid,id uuid,
   line_no int,quantity numeric,total_minor bigint);
 CREATE TABLE public.invoice_order_partial_returns(shop_id uuid,invoice_id uuid,id uuid);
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
 CREATE POLICY original_tax_owner_scope ON public.invoice_tax_snapshots
  FOR SELECT TO ozzyl_owner
  USING(shop_id=NULLIF(current_setting('app.shop_id',true),'')::uuid);
 INSERT INTO public.sessions VALUES
 ('${shop}','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  encode(sha256(convert_to('${token}','UTF8')),'hex'),now()+interval '1 day');
 INSERT INTO public.invoices VALUES
 ('${shop}','${invoice}','POSTED',true,null,now()-interval '1 hour',869,200,10),
 ('${shop}','${secondary}','POSTED',true,null,now()-interval '1 hour',1101,0,0),
 ('${other}','${invoice}','POSTED',true,null,now()-interval '1 hour',999,0,0);
 INSERT INTO public.invoice_lines VALUES
 ('${shop}','${invoice}','${line1}',1,2,401),
 ('${shop}','${invoice}','${line2}',2,2,399),
 ('${shop}','${secondary}','${line3}',1,3,1001),
 ('${other}','${invoice}','${line1}',1,2,999);
 INSERT INTO public.invoice_payments VALUES ('${shop}','${invoice}',200,null,null);
 INSERT INTO public.invoice_tax_snapshots VALUES
 ('${shop}','${invoice}',790,79,869,1000,3,'EXCLUSIVE'),
 ('${shop}','${secondary}',1001,100,1101,999,3,'EXCLUSIVE'),
 ('${other}','${invoice}',900,99,999,1100,3,'EXCLUSIVE');
 `);
 // The second fixture needs its mathematically valid R09 rate 1000 bps:
 // 1001*1000/10000 rounded to nearest minor=100.
 query(`UPDATE public.invoice_tax_snapshots SET rate_bps=1000
  WHERE shop_id='${shop}' AND invoice_id='${secondary}'`);
 const candidate=readFileSync(new URL(
  '../sql/candidates/gl05at_zw_private_r09_vat_proposal_UNNUMBERED.sql',import.meta.url),'utf8');
 query('BEGIN; '+candidate+
  ' ALTER FUNCTION public.g17_private_r09_vat_return_proposal(uuid,uuid,jsonb) OWNER TO ozzyl_owner; COMMIT;');
 assert.equal(query(`SELECT has_function_privilege(
  'ozzyl_app','public.g17_private_r09_vat_return_proposal(uuid,uuid,jsonb)','EXECUTE')`),'f');
 assert.equal(query(`SELECT has_table_privilege(
  'ozzyl_app','public.invoice_tax_snapshots','SELECT')`),'f');
 const expected=tsPreview();
 assert.equal(expected.status,'POLICY_REVIEW_REQUIRED');
 const got=read();
 assert.deepEqual(got.suggestedDocuments,expected.suggestedDocuments,
  'POSTGRES_TS_EXACT_NET_VAT_REFUND_NEED_PARITY');
 for(const key of ['proposedRevenueReductionMinor','proposedTaxCreditMinor',
  'proposedTotalCreditMinor','remainingRecordedDueBeforeSettlementMinor'])
  assert.equal(got[key],expected[key],key);
 assert.deepEqual([got.proposedRevenueReductionMinor,got.proposedTaxCreditMinor,
   got.proposedTotalCreditMinor,got.remainingRecordedDueBeforeSettlementMinor],
  ['790','79','869','-200']);
 assert.deepEqual([got.status,got.canPostJournal,got.taxAllocationMinor,
   got.taxAllocationApproved,got.taxAdjustmentPosted,got.receivableJournalPosted,
   got.independentSettlementVerified],
  ['POLICY_REVIEW_REQUIRED',false,null,false,false,false,false]);
 const secondProposal=[
  {documentId:doc1,lines:[{invoiceLineId:line3,quantity:'1'}]},
  {documentId:doc2,lines:[{invoiceLineId:line3,quantity:'1'}]},
  {documentId:doc3,lines:[{invoiceLineId:line3,quantity:'1'}]}
 ];
 const second=read({id:secondary,items:secondProposal});
 const secondTs=tsPreview({id:secondary,gross:'1001',discount:'0',
  net:'1001',tax:'100',rate:'1000',paid:'0',quantity:'3',
  originalLines:[{id:line3,gross:'1001',lineNo:'1'}],items:secondProposal});
 assert.deepEqual(second.suggestedDocuments,secondTs.suggestedDocuments,
  'PG18_AND_TS_THIRD_UNIT_FINAL_TAX_CENT_PARITY');
 assert.deepEqual(second.suggestedDocuments.map(d=>d.proposedCombinedCreditMinor),
  ['366','367','368']);

 const denial=(name,options,pattern)=>{
  const error=query(sourceRead(options),'ozzyl_owner',true);
  assert.match(error,pattern,name);
 };
 denial('read committed', {mode:'READ COMMITTED READ ONLY'},/G17_ZW_SNAPSHOT_READ_ONLY_REQUIRED/);
 denial('read write',{mode:'REPEATABLE READ READ WRITE'},/G17_ZW_SNAPSHOT_READ_ONLY_REQUIRED/);
 denial('wrong shop',{scopedShop:other},/G17_OWNER_AUTH_REQUIRED/);
 denial('bad owner token',{bearer:'not-a-session'},/G17_OWNER_AUTH_REQUIRED/);
 assert.match(query(sourceRead(),'ozzyl_app',true),/permission denied for function/);
 denial('duplicate doc',{items:[proposal[0],proposal[0]]},/G17_ZW_DOCUMENT_ID_DUPLICATED/);
 denial('over return',{items:[{documentId:doc1,lines:[
   {invoiceLineId:line1,quantity:'3'}]}]},/G17_ZW_RETURN_QUANTITY_EXCEEDS_ORIGINAL/);
 denial('unowned line',{items:[{documentId:doc1,lines:[
   {invoiceLineId:line3,quantity:'1'}]}]},/G17_ZW_RETURN_LINE_NOT_OWNED_OR_DUPLICATE/);
 denial('fake credit provided',{items:[{...proposal[0],creditMinor:'900'},
  proposal[1]]},/G17_ZW_DOCUMENT_SHAPE_INVALID/);
 denial('duplicate line',{items:[{documentId:doc1,lines:[
   {invoiceLineId:line1,quantity:'1'},
   {invoiceLineId:line1,quantity:'1'}]}]},/G17_ZW_RETURN_LINE_NOT_OWNED_OR_DUPLICATE/);
 query(`INSERT INTO public.invoice_tax_snapshots VALUES
 ('${shop}','${invoice}',790,79,869,1000,3,'EXCLUSIVE')`);
 denial('duplicated tax source',{},/G17_ZW_TAX_SNAPSHOT_CARDINALITY_INVALID/);
 query(`DELETE FROM public.invoice_tax_snapshots WHERE ctid IN(
  SELECT ctid FROM public.invoice_tax_snapshots
  WHERE shop_id='${shop}' AND invoice_id='${invoice}' LIMIT 1)`);
 query(`INSERT INTO public.invoice_lines VALUES
 ('${shop}','${invoice}','${line1}',99,2,401)`);
 denial('duplicated original invoice line',{},/G17_ZW_ORIGINAL_LINES_INVALID/);
 query(`DELETE FROM public.invoice_lines WHERE ctid IN(
   SELECT ctid FROM public.invoice_lines WHERE shop_id='${shop}'
    AND invoice_id='${invoice}' AND line_no=99 LIMIT 1)`);
 query(`UPDATE public.invoice_tax_snapshots SET tax_minor=80
  WHERE shop_id='${shop}' AND invoice_id='${invoice}'`);
 denial('original tax tampered',{},/G17_ZW_TAX_SNAPSHOT_UNVERIFIED/);
 query(`UPDATE public.invoice_tax_snapshots SET tax_minor=79
  WHERE shop_id='${shop}' AND invoice_id='${invoice}'`);
 query(`UPDATE public.invoice_payments SET amount_minor=199
  WHERE shop_id='${shop}' AND invoice_id='${invoice}'`);
 denial('source payment tampered',{},/G17_ZW_ORIGINAL_MONEY_OR_RETURN_HISTORY_UNSAFE/);
 query(`UPDATE public.invoice_payments SET amount_minor=200
  WHERE shop_id='${shop}' AND invoice_id='${invoice}'`);
 query(`INSERT INTO public.invoice_order_partial_returns VALUES
 ('${shop}','${invoice}','${doc1}')`);
 denial('existing return not silently included',{},
  /G17_ZW_ORIGINAL_MONEY_OR_RETURN_HISTORY_UNSAFE/);
 assert.equal(query(`SELECT to_regclass('public.gl_journal_entries') IS NULL`),'t');
 console.log(JSON.stringify({status:'GL05AT_ZW_PG18_SOURCE_ONLY_PASS',
  sameSnapshotOwnerOnly:true,noAppTaxSelect:true,noAppProposalExecute:true,
  postgresVsTypeScriptAmounts:true,discountAndVatRounding:true,
  multiReturnFinalCent:true,readOnlyAndIsolationRequired:true,
  returnHistoryAndPaymentDriftDenied:true,zeroPosting:true,productionChanged:false}));
}finally{
 if(started){
  const cleaned=docker(['rm','-f',name],'',17000);
  if(cleaned.status!==0)process.stderr.write('GL05AT_ZW_ISOLATED_CLEANUP_FAILED\n');
 }
}
