/** Disposable combined-candidate PG18 only. No migration writes or production targets. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg,{type PoolClient} from 'pg';
import {readFile} from 'node:fs/promises';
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
 const installed=(await db.query("SELECT to_regclass('public.g16_cash_shift_handover_offers') IS NOT NULL installed")).rows[0].installed;
 if(!installed)await db.query(await readFile(new URL('../sql/candidates/g16_cash_shift_handover_UNNUMBERED.sql',import.meta.url),'utf8'));
 const protectedWriter=(await db.query("SELECT to_regprocedure('public.g16_open_original_cash_shift(uuid,uuid,text,text,uuid,bigint,uuid)') IS NOT NULL installed")).rows[0].installed;
 if(!protectedWriter)await db.query(await readFile(new URL('../sql/candidates/g16_original_shift_authority_UNNUMBERED.sql',import.meta.url),'utf8'));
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
  await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-empty','qa-empty')",[shop]);
 });
 const {buildApp}=await import('../src/app.js');app=await buildApp();await app.ready();
 const http=app;
 const send=(path:string,body?:object,key=randomUUID(),who=0,s=shop)=>http.inject({method:body?'POST':'GET',url:'/api/shops/'+s+path,
   remoteAddress:'10.231.0.'+(++serial),headers:{cookie:'ozzyl_session='+tokens[who],'x-ozzyl-client':'1','idempotency-key':key},...(body?{payload:body}:{})});
 const {verifyShiftMutation}=await import('../web/retail/cash-shift-operation.js');

 const ok=(r:any)=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();};
 const opening={openingFloatMinor:'1000',branchId:branchA};
 const source=ok(await send('/cash-shifts/open',opening)).shiftId;
 const closePath='/cash-shifts/'+source+'/close';
 const copied={countedCashMinor:'1000',closingNote:'Synthetic cash handover',handoverToUserId:cashier};
 const closeKey=randomUUID();
 await pass('authorized receiver list, invalid receiver rolls back close, concurrent original offer',async()=>{
  const d=ok(await send('/cash-shifts/current'));
  assert.ok(d.eligibleHandoverReceivers.some((r:any)=>r.userId===cashier));
  assert.ok(!d.eligibleHandoverReceivers.some((r:any)=>r.userId===foreignOwner));
  assert.equal((await send(closePath,{...copied,handoverToUserId:foreignOwner})).statusCode,403);
  assert.equal(ok(await send('/cash-shifts/current')).shift.status,'OPEN');
  const pair=await Promise.all([send(closePath,copied,closeKey),send(closePath,copied,closeKey)]);
  assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(' / '));
  pair.forEach(r=>verifyShiftMutation({tag:'CLOSE',path:closePath,body:copied,key:closeKey,shiftId:source},r.json()));
  const h=ok(await send('/cash-shifts/'+source));assert.equal(h.handover[0].countedMinor,'1000');assert.equal(h.handover[0].destinationShiftId,null);
 });
 await pass('revoked branch grant hides pending offers and prevents receipt',async()=>{
  const options=ok(await send('/cash-shifts/current',undefined,randomUUID(),1));
  assert.equal(options.pendingHandovers[0].sourceShiftId,source);
  await scoped(shop,tx=>tx.query("UPDATE branch_memberships SET active=false,revoked_at=now() WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",[shop,branchA,cashier]));
  assert.equal(ok(await send('/cash-shifts/current',undefined,randomUUID(),1)).pendingHandovers.length,0);
  assert.equal((await send('/cash-shifts/open',{...opening,handoverFromShiftId:source},randomUUID(),1)).statusCode,403);
  await scoped(shop,tx=>tx.query("UPDATE branch_memberships SET active=true,revoked_at=NULL WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3",[shop,branchA,cashier]));
 });
 let dest='';
 await pass('receiver verifies physical cash, exact same-source atomic opening receipt',async()=>{
  const receive={...opening,handoverFromShiftId:source};
  assert.equal((await send('/cash-shifts/open',receive,randomUUID(),0)).statusCode,403);
  assert.equal((await send('/cash-shifts/open',{...receive,openingFloatMinor:'999'},randomUUID(),1)).statusCode,409);
  assert.equal(ok(await send('/cash-shifts/current',undefined,randomUUID(),1)).shift,null);
  const key=randomUUID();
  const pair=await Promise.all([send('/cash-shifts/open',receive,key,1),send('/cash-shifts/open',receive,key,1)]);
  assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(' / '));dest=pair[0].json().shiftId;
  pair.forEach(r=>verifyShiftMutation({tag:'OPEN',path:'/cash-shifts/open',body:receive,key},r.json()));
  const d=ok(await send('/cash-shifts/current',undefined,randomUUID(),1));
  assert.equal(d.pendingHandovers.length,0);assert.equal(d.shift.expectedCashMinor,'1000');assert.equal(d.handover[0].sourceShiftId,source);assert.equal(d.handover[0].destinationShiftId,dest);
  const h=ok(await send('/cash-shifts/'+source));assert.equal(h.handover[0].destinationShiftId,dest);
  const evidence=await scoped(shop,tx=>tx.query("SELECT (SELECT count(*)::int FROM g16_cash_shift_handover_offers WHERE shop_id=$1) AS offers,(SELECT count(*)::int FROM g16_cash_shift_handover_receipts WHERE shop_id=$1) AS receipts,(SELECT count(*)::int FROM cash_drawer_events WHERE shop_id=$1) AS drawer",[shop]));
  assert.deepEqual(evidence.rows[0],{offers:1,receipts:1,drawer:0});
 });
 // New ordinary closed shift WITHOUT an offer and existing paid out drawer cannot be retroactively linked.
 const old=ok(await send('/cash-shifts/open',opening)).shiftId;
 ok(await send('/cash-shifts/'+old+'/close',{countedCashMinor:'1000',closingNote:'Independent historical close'}));
 await pass('direct historical offer/receipt, cross-tenant forgery and metadata DML denied',async()=>{
  const acl=(await db.query(`SELECT NOT rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AS protected,
   NOT pg_has_role('ozzyl_app','ozzyl_g16_shift_handover_writer','USAGE') AS separate,
   NOT has_table_privilege('ozzyl_app','g16_cash_shift_handover_offers','INSERT') AS no_offer_insert,
   NOT has_table_privilege('ozzyl_app','g16_cash_shift_handover_receipts','INSERT') AS no_receipt_insert
   FROM pg_roles WHERE rolname='ozzyl_g16_shift_handover_writer'`)).rows[0];assert.deepEqual(acl,{protected:true,separate:true,no_offer_insert:true,no_receipt_insert:true});
  const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1});
  try{const tx=await pool.connect();try{
   const denied=async(s:string,sql:string,args:unknown[],match:RegExp)=>{
    await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[s]);
    await assert.rejects(tx.query(sql,args),match);await tx.query('ROLLBACK');
   };
   await denied(shop,'SELECT public.g16_offer_cash_shift_handover($1,$2,$3,$4,$5,$6)',[shop,old,owner,hash(tokens[0]),'OWNER',cashier],/permission denied/);
   await denied(shop,'SELECT public.g16_accept_cash_shift_handover($1,$2,$3,$4,$5,$6)',[shop,source,dest,cashier,hash(tokens[1]),'CASHIER'],/permission denied/);
   await denied(foreignShop,'SELECT public.g16_offer_cash_shift_handover($1,$2,$3,$4,$5,$6)',[shop,old,owner,hash(tokens[0]),'OWNER',cashier],/permission denied/);
   await denied(shop,"INSERT INTO cash_shifts(shop_id,branch_id,cashier_user_id,opened_by,opening_float_minor) VALUES($1,$2,$3,$3,999999)",[shop,branchA,owner],/G16_SHIFT_ORIGINAL_WRITER_REQUIRED/);
   await denied(shop,"UPDATE cash_shifts SET status='CLOSED',closed_by=$3,counted_cash_minor=999999 WHERE shop_id=$1 AND id=$2",[shop,dest,cashier],/G16_SHIFT_ORIGINAL_WRITER_REQUIRED/);
   await denied(shop,"SELECT * FROM public.g16_open_original_cash_shift($1,$2,$3,'OWNER',$4,0,NULL)",[shop,owner,'invalid-token-hash-value',branchA],/G16_SESSION_REVOKED/);
   await denied(foreignShop,"SELECT * FROM public.g16_open_original_cash_shift($1,$2,$3,'OWNER',$4,0,NULL)",[shop,owner,hash(tokens[0]),branchA],/G16_SHIFT_CONTEXT_DENIED/);
   await denied(shop,'INSERT INTO g16_cash_shift_handover_offers(shop_id,source_shift_id,branch_id,offered_by,receiver_user_id,counted_minor) VALUES($1,$2,$3,$4,$5,1000)',[shop,old,branchA,owner,cashier],/permission denied/);
  }finally{tx.release();}}finally{await pool.end();}
 });
 await pass('legacy original cash shift opens and closes without G16 source',async()=>{
   const legacyOpen=ok(await send('/cash-shifts/open',{openingFloatMinor:'200'},randomUUID(),2,foreignShop));
   assert.equal(legacyOpen.branchId,null);
   const legacyClose=ok(await send('/cash-shifts/'+legacyOpen.shiftId+'/close',{countedCashMinor:'200',closingNote:'Synthetic legacy close'},randomUUID(),2,foreignShop));
   assert.equal(legacyClose.expectedCashMinor,'200');assert.equal(legacyClose.varianceMinor,'0');
 });
 console.log('A00_G16_SHIFT_HANDOVER '+n+'/'+n+' PASS');
}finally{if(app)await app.close();await db.end();}
