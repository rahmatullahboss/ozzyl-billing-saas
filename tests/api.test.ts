import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {buildApp} from '../src/app.js';
import {pool,scopedTx} from '../src/db.js';
import pg from 'pg';
import {config} from '../src/config.js';

test('PostgreSQL: billing + cashier restrictions + owner reports + RLS + replay',async t=>{
  const app=await buildApp();
  const ownerDb=new pg.Client({connectionString:config.ownerUrl});
  await ownerDb.connect();
  t.after(async()=>{await app.close();await pool.end();await ownerDb.end();});
  const tag=randomUUID().slice(0,12);
  const sample=Array.from({length:16},()=> 'a').join('');
  const headers={'x-ozzyl-client':'1','content-type':'application/json'};
  async function send(method:'GET'|'POST',url:string,payload?:unknown,cookie?:string,extra?:Record<string,string>){
    return await app.inject({method,url,payload:payload as object | undefined,headers:{...headers,...(cookie?{cookie}:{}),...(extra||{})}});
  }
  async function register(n:string){
    const email=n+'-'+tag+'@example.invalid';
    const r=await send('POST','/api/auth/register',{email,password:sample,displayName:n,shopName:'Shop '+n});
    assert.equal(r.statusCode,201,r.body);
    return {id:r.json().shopId,email,cookie:String(r.headers['set-cookie']).split(';')[0]};
  }
  const A=await register('owner-a'),B=await register('owner-b');
  const mkCashier=async (name:string)=>send('POST','/api/shops/'+A.id+'/staff',{email:name+'-'+tag+'@example.invalid',password:sample,displayName:name},A.cookie);
  const staff=await mkCashier('cash1');
  const staff2=await mkCashier('cash2');
  assert.equal(staff.statusCode,201,staff.body);assert.equal(staff2.statusCode,201,staff2.body);
  async function login(n:string){
    const r=await send('POST','/api/auth/login',{email:n+'-'+tag+'@example.invalid',password:sample});
    assert.equal(r.statusCode,200,r.body);
    return String(r.headers['set-cookie']).split(';')[0];
  }
  const cashier=await login('cash1'),cashier2=await login('cash2');
  const bill={lines:[{description:'চা',quantity:'2',unitPriceMinor:1500},{description:'বিস্কুট',quantity:'1',unitPriceMinor:2000}],payments:[{method:'CASH',amountMinor:5000}]};
  const key=randomUUID();
  const first=await send('POST','/api/shops/'+A.id+'/bills',bill,cashier,{'idempotency-key':key});
  assert.equal(first.statusCode,201,first.body);
  assert.equal(first.json().totalMinor,5000);
  const id=first.json().id;
  const concurrent=await Promise.all(Array.from({length:8},()=>send('POST','/api/shops/'+A.id+'/bills',bill,cashier,{'idempotency-key':key})));
  assert.ok(concurrent.every(r=>r.statusCode===200 && r.json().id===id));
  const replay=await send('POST','/api/shops/'+A.id+'/bills',bill,cashier,{'idempotency-key':key});
  assert.equal(replay.statusCode,200,replay.body);
  assert.equal(replay.json().id,id);
  const mismatch=await send('POST','/api/shops/'+A.id+'/bills',{...bill,payments:[{method:'MANUAL_BANK',amountMinor:5000}]},cashier,{'idempotency-key':key});
  assert.equal(mismatch.statusCode,409,mismatch.body);
  const receipt=await send('GET','/api/shops/'+A.id+'/bills/'+id+'/receipt',undefined,cashier);
  assert.equal(receipt.statusCode,200,receipt.body);
  assert.equal(receipt.json().lines.length,2);
  const dateQuery='?from=2026-01-01&to=2026-12-31';
  const denied=await send('GET','/api/shops/'+A.id+'/reports'+dateQuery,undefined,cashier);
  assert.equal(denied.statusCode,403,denied.body);
  const deniedCsv=await send('GET','/api/shops/'+A.id+'/reports/export.csv'+dateQuery,undefined,cashier);
  assert.equal(deniedCsv.statusCode,403,deniedCsv.body);
  const ownToday=await send('GET','/api/shops/'+A.id+'/my/today',undefined,cashier);
  assert.equal(ownToday.statusCode,200,ownToday.body);
  assert.equal(ownToday.json().count,1);
  assert.equal(ownToday.json().totalMinor,5000);
  const otherCashier=await send('GET','/api/shops/'+A.id+'/bills/'+id,undefined,cashier2);
  assert.equal(otherCashier.statusCode,404,otherCashier.body);
  const otherToday=await send('GET','/api/shops/'+A.id+'/my/today',undefined,cashier2);
  assert.equal(otherToday.json().count,0);
  const BToA=await send('GET','/api/shops/'+A.id+'/bills/'+id,undefined,B.cookie);
  assert.equal(BToA.statusCode,403);
  const AToB=await send('GET','/api/shops/'+B.id+'/bills/'+id,undefined,A.cookie);
  assert.equal(AToB.statusCode,403);
  const report=await send('GET','/api/shops/'+A.id+'/reports'+dateQuery,undefined,A.cookie);
  assert.equal(report.statusCode,200,report.body);
  assert.equal(report.json().totalMinor,5000);
  assert.equal(report.json().count,1);
  const csv=await send('GET','/api/shops/'+A.id+'/reports/export.csv'+dateQuery,undefined,A.cookie);
  assert.equal(csv.statusCode,200,csv.body);
  assert.match(String(csv.headers['content-type']),/text\/csv/);
  assert.ok(csv.body.startsWith('\uFEFF'));
  assert.match(csv.body,/000001/);
  const crossCsv=await send('GET','/api/shops/'+A.id+'/reports/export.csv'+dateQuery,undefined,B.cookie);
  assert.equal(crossCsv.statusCode,403);
  const wrongVoid=await send('POST','/api/shops/'+A.id+'/bills/'+id+'/void',{reason:'Cashier tries'},cashier);
  assert.equal(wrongVoid.statusCode,403);
  const voided=await send('POST','/api/shops/'+A.id+'/bills/'+id+'/void',{reason:'Owner correction'},A.cookie);
  assert.equal(voided.statusCode,200,voided.body);
  const voidAgain=await send('POST','/api/shops/'+A.id+'/bills/'+id+'/void',{reason:'Owner correction'},A.cookie);
  assert.equal(voidAgain.statusCode,200,voidAgain.body);
  assert.equal(voidAgain.json().alreadyVoided,true);
  const afterVoid=await send('GET','/api/shops/'+A.id+'/reports'+dateQuery,undefined,A.cookie);
  assert.equal(afterVoid.json().totalMinor,0);
  assert.equal(afterVoid.json().voidCount,1);
  const otherRls=await scopedTx(B.id,async tx=>tx.query('SELECT id FROM invoices WHERE id=$1',[id]));
  assert.equal(otherRls.rowCount,0);
  const noShop=await pool.query('SELECT id FROM invoices WHERE id=$1',[id]);
  assert.equal(noShop.rowCount,0);
  await ownerDb.query("UPDATE shops SET active_until=now()-interval '1 day' WHERE id=$1",[A.id]);
  const expired=await send('POST','/api/shops/'+A.id+'/bills',bill,cashier,{'idempotency-key':randomUUID()});
  assert.equal(expired.statusCode,403,expired.body);
  const expiredRead=await send('GET','/api/shops/'+A.id+'/reports'+dateQuery,undefined,A.cookie);
  assert.equal(expiredRead.statusCode,200);
  await pool.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[A.id,staff.json().id]);
  const disabled=await send('GET','/api/shops/'+A.id+'/my/today',undefined,cashier);
  assert.equal(disabled.statusCode,403);
  const csrf=await app.inject({method:'POST',url:'/api/auth/logout',headers:{cookie:A.cookie}});
  assert.equal(csrf.statusCode,403);
  const logout=await send('POST','/api/auth/logout',{},A.cookie);
  assert.equal(logout.statusCode,200,logout.body);
  const afterLogout=await send('GET','/api/me',undefined,A.cookie);
  assert.equal(afterLogout.statusCode,401);
  let throttled=false;
  for(let n=0;n<12;n++){
    const attempt=await send('POST','/api/auth/login',{email:'missing-'+tag+'@example.invalid',password:sample});
    if(attempt.statusCode===429){throttled=true;break;}
  }
  assert.equal(throttled,true,'login must rate-limit repeated attempts');
});
