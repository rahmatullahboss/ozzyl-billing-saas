/** GL05AT-RS — independent disposable PG18 variance/snapshot acceptance.
 * No remote database, no network, no published ports or production writes.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {returnCashShiftCloseSourceSql}
 from '../src/retail/gl-return-cash-shift-close-source.ts';
if(process.env.NODE_ENV==='production'||process.env.CI||
 process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT',
 'PGDATABASE','BILLING_DATABASE_URL','BILLING_BACKUP_KEY_B64'])
 if(process.env[k])throw Error('REMOTE_DATABASE_TARGET_FORBIDDEN_'+k);
const name='gl05at-rs-'+randomBytes(5).toString('hex');
const shop='44444444-4444-4444-8444-444444444444',
 invoice='55555555-5555-4555-8555-555555555555',
 refund='22222222-2222-4222-8222-222222222222',
 shift='33333333-3333-4333-8333-333333333333';
let started=false;
function docker(args,input='',timeout=30000){
 const r=spawnSync('docker',args,{input,encoding:'utf8',timeout,maxBuffer:2e6});
 if(r.error)throw r.error;
 return r;
}
function sql(q){
 const r=docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1',
  '-U','postgres','-d','postgres'],q);
 assert.equal(r.status,0,(r.stderr||'SQL failed').slice(-900));
 return r.stdout.trim();
}
const query=(s=shop)=>JSON.parse(sql(`SELECT row_to_json(z)::text FROM (
 SELECT ${returnCashShiftCloseSourceSql}
 FROM public.invoices i WHERE i.shop_id='${s}'
 AND i.id='${invoice}') z`)).cashShiftCloseSource;
try{
 const run=docker(['run','--rm','-d','--network','none','--pull','never',
  '--name',name,'-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18']);
 assert.equal(run.status,0,run.stderr);started=true;
 await new Promise(r=>setTimeout(r,1700));
 let ready=false;
 for(let i=0;i<65;i++){
  const ping=docker(['exec',name,'psql','-X','-qAt','-U','postgres',
   '-d','postgres','-c','SELECT 1'],'',2200);
  if(ping.status===0&&ping.stdout.trim()==='1'){ready=true;break;}
  await new Promise(r=>setTimeout(r,250));
 }
 assert.equal(ready,true,'POSTGRES_FINAL_SERVER_NOT_READY');
 sql(`
 CREATE TABLE public.invoices(shop_id uuid,id uuid);
 CREATE TABLE public.refund_records(shop_id uuid,id uuid,invoice_id uuid);
 CREATE TABLE public.cash_refund_payouts(shop_id uuid,shift_id uuid,refund_record_id uuid);
 CREATE TABLE public.cash_shifts(shop_id uuid,id uuid,status text,closed_at timestamptz,
  counted_cash_minor bigint,expected_cash_minor bigint,variance_minor bigint,
  collected_cash_minor bigint,cash_refunds_minor bigint,
  cash_paid_out_minor bigint,cash_topups_minor bigint,opening_float_minor bigint);
 CREATE TABLE public.cash_drawer_events(shop_id uuid,shift_id uuid,event_kind text,amount_minor bigint);
 INSERT INTO public.invoices VALUES
 ('${shop}','${invoice}'),
 ('66666666-6666-4666-8666-666666666666','${invoice}');
 INSERT INTO public.refund_records VALUES ('${shop}','${refund}','${invoice}');
 INSERT INTO public.cash_refund_payouts VALUES ('${shop}','${shift}','${refund}');
 INSERT INTO public.cash_drawer_events VALUES ('${shop}','${shift}','CASH_REFUND',200);
 INSERT INTO public.cash_shifts VALUES ('${shop}','${shift}','CLOSED',
  now(),800,800,0,0,200,0,0,1000);
 `);
 const matched=query();
 assert.deepEqual(matched,{
  payoutShiftCount:'1',closedMatchedShiftCount:'1',
  openShiftCount:'0',invalidShiftCount:'0'
 });
 sql(`UPDATE public.cash_shifts SET counted_cash_minor=850,
  variance_minor=50 WHERE shop_id='${shop}' AND id='${shift}'`);
 const variance=query();
 assert.deepEqual(variance,{
  payoutShiftCount:'1',closedMatchedShiftCount:'0',
  openShiftCount:'0',invalidShiftCount:'1'
 });
 sql(`UPDATE public.cash_shifts SET status='OPEN',closed_at=NULL,
  counted_cash_minor=NULL,expected_cash_minor=NULL,variance_minor=NULL
  WHERE shop_id='${shop}' AND id='${shift}'`);
 const pending=query();
 assert.deepEqual(pending,{
  payoutShiftCount:'1',closedMatchedShiftCount:'0',
  openShiftCount:'1',invalidShiftCount:'0'
 });
 sql(`UPDATE public.cash_shifts SET status='CLOSED',closed_at=now(),
  counted_cash_minor=800,expected_cash_minor=800,variance_minor=0
  WHERE shop_id='${shop}' AND id='${shift}'`);
 sql(`UPDATE public.cash_drawer_events SET amount_minor=201 WHERE shop_id='${shop}'`);
 assert.equal(query().invalidShiftCount,'1','tampered drawer should not match');
 assert.deepEqual(query('66666666-6666-4666-8666-666666666666'),{
  payoutShiftCount:'0',closedMatchedShiftCount:'0',
  openShiftCount:'0',invalidShiftCount:'0'
 });
 console.log(JSON.stringify({status:'GL05AT_RS_PG18_CASH_VARIANCE_PASS',
  matchedOnlyZeroVariance:true,nonzeroVarianceBlocked:true,
  openShiftNotClosed:true,tamperedDrawerBlocked:true,
  foreignTenantNotIncluded:true,productionTouched:false}));
}finally{
 if(started)docker(['rm','-f',name],'',15000);
}
