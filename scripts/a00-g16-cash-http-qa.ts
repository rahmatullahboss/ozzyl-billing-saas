/** Disposable combined-candidate PG18 only. No migration writes or production targets. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg,{type PoolClient} from 'pg';
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 if(process.env[k])throw Error('EXISTING_TARGET_DENIED '+k);
if(process.env.NODE_ENV==='production'||process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
const port=process.env.G16_QA_PORT;
if(!port||!/^55[0-9]{3}$/.test(port))throw Error('DISPOSABLE_PORT_REQUIRED');
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:'postgres://postgres@'+target,DATABASE_URL:'postgres://ozzyl_app@'+target,
 G16_DATABASE_URL:'postgres://g16_writer@'+target,CASH_REFUND_DATABASE_URL:'postgres://g16_fin_refund_qa@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
const db=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:4});
const [shop,owner,cashier,foreignShop,foreignOwner,branchA,branchB]=Array.from({length:7},()=>randomUUID());
const tokens=[owner,cashier,foreignOwner].map(()=>randomUUID()+randomUUID());
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
let n=0,serial=0;
let shift='',refundId='',invoiceId='',payoutId='';
const pass=async(label:string,f:()=>Promise<void>)=>{await f();console.log('A00_CASH_HTTP_PASS',++n,label);};
async function scoped<T>(s:string,f:(tx:PoolClient)=>Promise<T>){
 const tx=await db.connect();try{await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[s]);const r=await f(tx);await tx.query('COMMIT');return r;}
 catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
}
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
try{
 await pass('PG18 combined disposable ledger, original restricted payout guard and executor',async()=>{
  const r=await db.query(`SELECT current_database() db,current_setting('server_version_num')::int v,
    (SELECT count(*)::int FROM schema_migrations) ledger,
    to_regprocedure('public.g16_fin_cash_source_guard()') IS NOT NULL guard,
    to_regprocedure('public.electronics_pack_post_original_sealed_grn(uuid,uuid,uuid,jsonb,text)') IS NOT NULL sealed,
    pg_has_role('g16_fin_refund_qa','ozzyl_cash_refund_executor','USAGE') executor,
    has_function_privilege('ozzyl_app','confirm_physical_cash_refund(uuid,uuid,uuid,uuid,bigint,text,text)','EXECUTE') app_exec`);
  assert.equal(r.rows[0].db,'g16qa');assert.equal(Math.floor(r.rows[0].v/10000),18);assert.equal(r.rows[0].ledger,87);
  assert.equal(r.rows[0].guard,true);assert.equal(r.rows[0].executor,true);assert.equal(r.rows[0].app_exec,false);
 });
 for(const [s,u,token] of [[shop,owner,tokens[0]],[foreignShop,foreignOwner,tokens[2]]]){
  await scoped(s,async tx=>{
   await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'A00 QA','synthetic',now())",[u,u+'@example.invalid']);
   await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'A00 cash QA',$3,now()+interval '30 days')",[s,'cashqa-'+s.slice(0,13),u]);
   await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[s,u]);
   await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[hash(token),u]);
  });
 }
 await scoped(shop,async tx=>{
  await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'QA Cashier','synthetic',now())",[cashier,cashier+'@example.invalid']);
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shop,cashier]);
  await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[hash(tokens[1]),cashier]);
  await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'AA','Branch A',$4),($1,$3,'BB','Branch B',$4)",[shop,branchA,branchB,owner]);
  await tx.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$3,$4)",[shop,branchA,cashier,owner]);
  // Synthetic pre-cutover refund obligation, committed before ACTIVE authority.
  const i=await tx.query("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,issue_branch_id,status) VALUES($1,999001,$2,3000,3000,$3,'REFUNDED') RETURNING id",[shop,cashier,branchA]);invoiceId=i.rows[0].id;
  await tx.query("INSERT INTO invoice_payments(shop_id,invoice_id,method,amount_minor,collected_branch_id) VALUES($1,$2,'CASH',3000,$3)",[shop,invoiceId,branchA]);
  const r=await tx.query("INSERT INTO refund_records(shop_id,invoice_id,actor_user_id,original_cashier_user_id,amount_minor,method,reason,refund_branch_id) VALUES($1,$2,$3,$4,3000,'CASH','Synthetic pre-existing refund',$5) RETURNING id",[shop,invoiceId,owner,cashier,branchA]);refundId=r.rows[0].id;

 });
 await scoped(shop,async tx=>{
  await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-empty','qa-empty')",[shop]);
 });
 const {buildApp}=await import('../src/app.js');app=await buildApp();await app.ready();
 const http=app;
 const send=(path:string,body?:object,key=randomUUID(),who=0,s=shop)=>http.inject({method:body?'POST':'GET',url:'/api/shops/'+s+path,
   remoteAddress:'10.231.0.'+(++serial),headers:{cookie:'ozzyl_session='+tokens[who],'x-ozzyl-client':'1','idempotency-key':key},...(body?{payload:body}:{})});
 const {verifyShiftMutation}=await import('../web/retail/cash-shift-operation.js');
 await pass('ACTIVE authority and foreign/cashier branch denies, real open replay',async()=>{
  const a=await send('/cash-shifts/current');assert.equal(a.statusCode,200,a.body);assert.equal(a.json().g16Active,true);
  assert.equal((await send('/cash-shifts/open',{openingFloatMinor:'10000'})).statusCode,422);
  assert.equal((await send('/cash-shifts/open',{openingFloatMinor:'10000',branchId:branchB},randomUUID(),1)).statusCode,403);
  assert.equal((await send('/cash-shifts/open',{openingFloatMinor:'10000',branchId:branchB},randomUUID(),2)).statusCode,403);
  const body={openingFloatMinor:'10000',branchId:branchB},key=randomUUID();
  const r=await send('/cash-shifts/open',body,key);assert.equal(r.statusCode,201,r.body);shift=r.json().shiftId;
  verifyShiftMutation({tag:'OPEN',body,key,path:'/open'},r.json());
  const replay=await send('/cash-shifts/open',body,key);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().shiftId,shift);
  assert.equal((await send('/cash-shifts/open',{...body,openingFloatMinor:'1'},key)).statusCode,409);
 });
 await pass('original drawer adjustment and same-key replay with one event',async()=>{
  const body={kind:'CASH_TOPUP',amountMinor:'1000',reason:'Synthetic float increase'},key=randomUUID(),path='/cash-shifts/'+shift+'/adjustments';
  const r=await send(path,body,key);assert.equal(r.statusCode,201,r.body);
  verifyShiftMutation({tag:'ADJUST',body,key,path,shiftId:shift},r.json());
  const replay=await send(path,body,key);assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().eventId,r.json().eventId);
  assert.equal((await send(path,{kind:'CASH_PAID_OUT',amountMinor:'11001',reason:'Exceeds actual drawer'})).statusCode,422);
  const detail=await send('/cash-shifts/'+shift);assert.equal(detail.json().shift.expectedCashMinor,'11000');
 });
 const path='/cash-shifts/'+shift+'/refund-payouts',body={refundRecordId:refundId,amountMinor:'3000',confirmed:true,reason:'Synthetic physical handout'},key=randomUUID();
 await pass('real HTTP payout denies foreign actor, cashier and wrong amount',async()=>{
  assert.equal((await send(path,body,randomUUID(),1)).statusCode,403);
  assert.equal((await send(path,body,randomUUID(),2)).statusCode,403);
  const bad=await send(path,{...body,amountMinor:'3001'});assert.equal(bad.statusCode,409,bad.body);
  const status=await send('/cash-refunds/physical-status');assert.equal(status.statusCode,200,status.body);
  assert.equal(status.json().refunds.find((r:any)=>r.refundRecordId===refundId).cashPhysicallyDisbursed,false);
 });
 await pass('restricted HTTP payout, concurrent same-key replay, exact evidence and separate actual branch',async()=>{
  const pair=await Promise.all([send(path,body,key),send(path,body,key)]);
  assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(' / '));
  for(const r of pair)verifyShiftMutation({tag:'PAYOUT',body,key,path,shiftId:shift},r.json());
  payoutId=pair[0].json().payoutId;assert.equal(pair[1].json().payoutId,payoutId);
  assert.equal((await send(path,body)).statusCode,409);
  const evidence=await scoped(shop,async tx=>(await tx.query(`SELECT r.refund_branch_id,s.branch_id shift_branch,d.branch_id drawer_branch,d.amount_minor::text amount,
    (SELECT count(*)::int FROM cash_refund_payouts WHERE shop_id=$1 AND refund_record_id=$2) payouts
    FROM refund_records r JOIN cash_refund_payouts p ON p.shop_id=r.shop_id AND p.refund_record_id=r.id
    JOIN cash_shifts s ON s.shop_id=p.shop_id AND s.id=p.shift_id JOIN cash_drawer_events d ON d.shop_id=p.shop_id AND d.id=p.id
    WHERE r.shop_id=$1 AND r.id=$2`,[shop,refundId])).rows[0]);
  assert.deepEqual(evidence,{refund_branch_id:branchA,shift_branch:branchB,drawer_branch:branchB,amount:'3000',payouts:1});
  const detail=await send('/cash-shifts/'+shift);assert.equal(detail.json().shift.expectedCashMinor,'8000');assert.equal(detail.json().shift.cashRefundsMinor,'3000');
 });
 await pass('real close and payout replay after closure do not affect drawer twice',async()=>{
  const closeBody={countedCashMinor:'7900',closingNote:'Synthetic count discrepancy'},closePath='/cash-shifts/'+shift+'/close',closeKey=randomUUID();
  const r=await send(closePath,closeBody,closeKey);assert.equal(r.statusCode,201,r.body);
  verifyShiftMutation({tag:'CLOSE',body:closeBody,key:closeKey,path:closePath,shiftId:shift},r.json());
  assert.equal(r.json().varianceMinor,'-100');
  const replay=await send(closePath,closeBody,closeKey);assert.equal(replay.statusCode,200,replay.body);
  const payoutReplay=await send(path,body,key);assert.equal(payoutReplay.statusCode,200,payoutReplay.body);assert.equal(payoutReplay.json().payoutId,payoutId);
  assert.equal((await send('/cash-shifts/current')).json().shift,null);
 });
 console.log('A00_CASH_HTTP_SUMMARY '+n+'/'+n+' PASS; source refund seeded, original HTTP creation NOT certified');
}finally{if(app)await app.close();await db.end();}
