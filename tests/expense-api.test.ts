import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import {ZodError} from 'zod';
import pg from 'pg';
import {pool,scopedTx} from '../src/db.js';
import {config} from '../src/config.js';
import {HttpError} from '../src/app.js';
import {actorFromRequest,shopActor,activeSubscription,sessionTokenHash,type ShopActor} from '../src/auth.js';
import {registerExpenseRoutes} from '../src/expense-routes.js';

test('Expense V1: actual local PostgreSQL, API, concurrency, RLS, audit',async t=>{
  // This test is deliberately destructive to its own synthetic rows, never production.
  if(process.env.NODE_ENV==='production'||!/^postgres(?:ql)?:\/\/[^@]+@(?:127\.0\.0\.1|localhost):/.test(config.ownerUrl)||
    !/^postgres(?:ql)?:\/\/[^@]+@(?:127\.0\.0\.1|localhost):/.test(config.databaseUrl))
    throw Error('Expense DB tests require loopback PostgreSQL test credentials');
  const admin=new pg.Client({connectionString:config.ownerUrl});
  await admin.connect();
  const migration=await readFile(new URL('../sql/010_expense_management.sql',import.meta.url),'utf8');
  // Additive/idempotent: twice on the synthetic QA database, not on production.
  await admin.query(migration);
  await admin.query(migration);
  const users:string[]=[],shops:string[]=[],cookies:string[]=[],tokens:string[]=[];
  const label=randomUUID().replaceAll('-','').slice(0,16);
  const app=Fastify();
  await app.register(cookie);
  app.setErrorHandler((error,req,reply)=>{
    if(error instanceof ZodError)return reply.code(422).send({code:'VALIDATION_ERROR',message:'ফর্মের তথ্য সঠিক নয়'});
    if(error instanceof HttpError)return reply.code(error.statusCode).send({code:error.code,message:error.message});
    if(error && typeof error==='object' && 'statusCode' in error && typeof error.statusCode==='number' && error.statusCode<500)
      return reply.code(error.statusCode).send({code:'INVALID_REQUEST',message:'অনুরোধ সঠিক নয়'});
    req.log.error(error);
    return reply.code(500).send({code:'INTERNAL_ERROR',message:'সার্ভারে সমস্যা হয়েছে'});
  });
  registerExpenseRoutes(app,{
    requireShop:async(req,shopId,ownerOnly=false):Promise<ShopActor>=>{
      const session=await actorFromRequest(req);
      if(!session)throw new HttpError(401,'NOT_AUTHENTICATED','লগইন করুন');
      const member=await shopActor(req,shopId);
      if(!member||(ownerOnly&&member.role!=='OWNER'))throw new HttpError(403,'FORBIDDEN','অনুমতি নেই');
      return member;
    },
    requireActive:(actor)=>{
      if(!activeSubscription(actor))throw new HttpError(403,'SUBSCRIPTION_EXPIRED','মেয়াদ শেষ হয়েছে');
    }
  });
  await app.ready();
  t.after(async()=>{
    await app.close();
    // Run in FK-safe order; delete only this test run's synthetic tenant data.
    if(shops.length){
      for(const table of ['expense_payments','expenses','expense_categories','audit_events','idempotency_keys']){
        await admin.query('DELETE FROM '+table+' WHERE shop_id=ANY($1::uuid[])',[shops]);
      }
      await admin.query('DELETE FROM memberships WHERE shop_id=ANY($1::uuid[])',[shops]);
      await admin.query('DELETE FROM shops WHERE id=ANY($1::uuid[])',[shops]);
    }
    if(tokens.length)await admin.query('DELETE FROM sessions WHERE token_hash=ANY($1::text[])',[tokens]);
    if(users.length)await admin.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[users]);
    await admin.end();
    await pool.end();
  });
  async function makeUser(name:string){
    const id=randomUUID();
    users.push(id);
    await admin.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!TEST!',now())",
      [id,name+'-'+label+'@example.invalid',name]);
    const session=randomUUID()+randomUUID(),token=sessionTokenHash(session);
    tokens.push(token);
    await admin.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[token,id]);
    cookies.push('ozzyl_session='+session);
    return {id,cookie:'ozzyl_session='+session};
  }
  async function makeShop(name:string,userId:string){
    const id=randomUUID();shops.push(id);
    await admin.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '10 days')",
      [id,'exp-'+label+'-'+name,name,userId]);
    await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[id,userId]);
    return id;
  }
  const A=await makeUser('Expense A'),B=await makeUser('Expense B'),cashier=await makeUser('Expense Cashier');
  const a=await makeShop('a',A.id),b=await makeShop('b',B.id);
  await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[a,cashier.id]);
  const root=(shop:string)=>'/api/shops/'+shop;
  const newKey=()=>randomUUID().replaceAll('-','')+randomUUID().slice(0,10);
  async function request(method:'GET'|'POST'|'PATCH',url:string,user=A,payload?:unknown,key?:string){
    return app.inject({method,url,headers:{cookie:user.cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})},payload:payload as object|undefined});
  }
  const initialize=newKey(),seed=await request('POST',root(a)+'/expense-categories/initialize',A,{},initialize);
  assert.equal(seed.statusCode,200,seed.body);
  assert.ok(seed.json().categories.length>=8);
  const repeat=await request('POST',root(a)+'/expense-categories/initialize',A,{},initialize);
  assert.equal(repeat.statusCode,200);assert.equal(repeat.json().replayed,true);
  const newCatKey=newKey();
  const cat=await request('POST',root(a)+'/expense-categories',A,{name:'Rent'},newCatKey);
  assert.equal(cat.statusCode,201,cat.body);
  const categoryId=cat.json().category.id;
  const replayCategory=await request('POST',root(a)+'/expense-categories',A,{name:'Rent'},newCatKey);
  assert.equal(replayCategory.json().replayed,true);
  const duplicate=await request('POST',root(a)+'/expense-categories',A,{name:' rEnt '},newKey());
  assert.equal(duplicate.statusCode,409);
  const bcat=await request('POST',root(b)+'/expense-categories',B,{name:'Rent'},newKey());
  assert.equal(bcat.statusCode,201,bcat.body);
  const foreignCategory=await request('POST',root(a)+'/expenses',A,
    {categoryId:bcat.json().category.id,title:'Foreign',amountMinor:100,spentOn:'2026-11-06'},newKey());
  assert.equal(foreignCategory.statusCode,422);
  const initial={categoryId,title:'Office rent',paidTo:'Owner',note:'November',amountMinor:100000,spentOn:'2026-11-06',
    initialPayment:{amountMinor:30000,method:'CASH',paidOn:'2026-11-06'}};
  const createKey=newKey(),created=await request('POST',root(a)+'/expenses',A,initial,createKey);
  assert.equal(created.statusCode,201,created.body);
  const id=created.json().expense.id;
  assert.equal(created.json().expense.paymentStatus,'PARTIAL');
  assert.equal(created.json().expense.dueMinor,70000);
  assert.equal(created.json().payments.length,1);
  const replay=await request('POST',root(a)+'/expenses',A,initial,createKey);
  assert.equal(replay.statusCode,200);assert.equal(replay.json().replayed,true);
  assert.equal(replay.json().expense.id,id);
  const changed=await request('POST',root(a)+'/expenses',A,{...initial,title:'Changed'},createKey);
  assert.equal(changed.statusCode,409);
  const paidKey=newKey(),payment={amountMinor:20000,method:'MANUAL_BANK',paidOn:'2026-11-07',reference:'synthetic'};
  const paid=await request('POST',root(a)+'/expenses/'+id+'/payments',A,payment,paidKey);
  assert.equal(paid.statusCode,200,paid.body);
  assert.equal(paid.json().expense.dueMinor,50000);
  const paidReplay=await request('POST',root(a)+'/expenses/'+id+'/payments',A,payment,paidKey);
  assert.equal(paidReplay.json().replayed,true);
  assert.equal(paidReplay.json().payments.length,2);
  const reuseKeyDifferentAction=await request('POST',root(a)+'/expenses',A,initial,paidKey);
  assert.equal(reuseKeyDifferentAction.statusCode,409);
  const update=await request('PATCH',root(a)+'/expenses/'+id,A,
    {categoryId,title:'Corrected rent',paidTo:'Property owner',note:'Corrected only metadata',reason:'Correct spelling'},newKey());
  assert.equal(update.statusCode,200,update.body);
  assert.equal(update.json().expense.amountMinor,100000);
  assert.equal(update.json().expense.spentOn,'2026-11-06');
  assert.equal(update.json().payments.length,2);
  const expenseList=await request('GET',root(a)+'/expenses?page=1&limit=1&paymentStatus=PARTIAL',A);
  assert.equal(expenseList.statusCode,200,expenseList.body);
  assert.equal(expenseList.json().items.length,1);
  assert.equal(expenseList.json().items[0].id,id);
  const searchNote=await request('GET',root(a)+'/expenses?q=Corrected%20only%20metadata',A);
  assert.equal(searchNote.statusCode,200,searchNote.body);
  assert.equal(searchNote.json().total,1);
  assert.equal(searchNote.json().items[0].id,id);
  const inc=await request('GET',root(a)+'/expense-reports?from=2026-11-06&to=2026-11-06',A);
  assert.equal(inc.statusCode,200,inc.body);
  assert.equal(inc.json().incurredMinor,100000);
  assert.equal(inc.json().paidMinor,30000);
  const otherDay=await request('GET',root(a)+'/expense-reports?from=2026-11-07&to=2026-11-07',A);
  assert.equal(otherDay.statusCode,200,otherDay.body);
  assert.equal(otherDay.json().incurredMinor,0);
  assert.equal(otherDay.json().paidMinor,20000);
  assert.equal(otherDay.json().outstandingAllTimeMinor,50000);
  const badMoney=await request('POST',root(a)+'/expenses',A,{...initial,amountMinor:1.25,initialPayment:null},newKey());
  assert.equal(badMoney.statusCode,422);
  const invalidDate=await request('POST',root(a)+'/expenses',A,{...initial,spentOn:'2026-02-30',initialPayment:null},newKey());
  assert.equal(invalidDate.statusCode,422);
  const range=await request('GET',root(a)+'/expense-reports?from=2025-01-01&to=2026-11-06',A);
  assert.equal(range.statusCode,422);
  const dueTooMuch=await request('POST',root(a)+'/expenses/'+id+'/payments',A,
    {amountMinor:50001,method:'CASH',paidOn:'2026-11-07'},newKey());
  assert.equal(dueTooMuch.statusCode,409);
  const voidPartial=await request('POST',root(a)+'/expenses/'+id+'/void',A,{reason:'Incorrect expense'},newKey());
  assert.equal(voidPartial.statusCode,409);
  const finish=await request('POST',root(a)+'/expenses/'+id+'/payments',A,{amountMinor:50000,method:'CASH',paidOn:'2026-11-07'},newKey());
  assert.equal(finish.statusCode,200,finish.body);
  assert.equal(finish.json().expense.paymentStatus,'PAID');
  assert.equal(finish.json().expense.dueMinor,0);
  const unpaid=await request('POST',root(a)+'/expenses',A,{categoryId,title:'Unused',amountMinor:1000,spentOn:'2026-11-06'},newKey());
  assert.equal(unpaid.statusCode,201,unpaid.body);
  const voidKey=newKey(),voided=await request('POST',root(a)+'/expenses/'+unpaid.json().expense.id+'/void',A,{reason:'Created in error'},voidKey);
  assert.equal(voided.statusCode,200,voided.body);
  assert.equal(voided.json().expense.status,'VOIDED');
  assert.ok(voided.json().audit.some((x:{action:string})=>x.action==='EXPENSE_VOIDED'));
  const voidReplay=await request('POST',root(a)+'/expenses/'+unpaid.json().expense.id+'/void',A,{reason:'Created in error'},voidKey);
  assert.equal(voidReplay.json().replayed,true);
  const archive=await request('PATCH',root(a)+'/expense-categories/'+categoryId,A,{active:false},newKey());
  assert.equal(archive.statusCode,200,archive.body);
  const disabledCategory=await request('POST',root(a)+'/expenses',A,{categoryId,title:'Cannot use',amountMinor:1200,spentOn:'2026-11-06'},newKey());
  assert.equal(disabledCategory.statusCode,422);
  const malicious=await request('POST',root(a)+'/expenses',A,{categoryId:seed.json().categories[0].id,title:'=HYPERLINK("evil")',amountMinor:100,spentOn:'2026-11-06'},newKey());
  assert.equal(malicious.statusCode,201,malicious.body);
  const csv=await request('GET',root(a)+'/expense-reports/export.csv?from=2026-11-06&to=2026-11-06',A);
  assert.equal(csv.statusCode,200,csv.body);
  assert.match(csv.body,/'\u003dHYPERLINK/);
  const direct=await pool.query('SELECT id FROM expenses WHERE shop_id=$1',[a]);
  assert.equal(direct.rowCount,0,'RLS must deny unscoped app reads');
  const directPayments=await pool.query('SELECT id FROM expense_payments WHERE shop_id=$1',[a]);
  assert.equal(directPayments.rowCount,0);
  await assert.rejects(
    scopedTx(a,async tx=>tx.query('INSERT INTO expenses(shop_id,category_id,title,amount_minor,spent_on,created_by) VALUES($1,$2,$3,$4,$5,$6)',[a,bcat.json().category.id,'Cross shop',300,'2026-11-06',A.id])),
    (error:{code?:string})=>error.code==='23503');
  // The app database role cannot delete the append-only ledger.
  await assert.rejects(scopedTx(a,async tx=>tx.query('DELETE FROM expense_payments WHERE shop_id=$1',[a])),
    (error:{code?:string})=>error.code==='42501');
  const strangers=[
    request('GET',root(a)+'/expenses',B),
    request('POST',root(a)+'/expenses',B,initial,newKey()),
    request('GET',root(a)+'/expense-reports?from=2026-11-06&to=2026-11-06',B),
    request('GET',root(a)+'/expense-reports/export.csv?from=2026-11-06&to=2026-11-06',B),
    request('GET',root(a)+'/expenses',cashier),
    request('POST',root(a)+'/expenses',cashier,initial,newKey()),
    request('GET',root(a)+'/expense-reports/export.csv?from=2026-11-06&to=2026-11-06',cashier)
  ];
  for(const result of await Promise.all(strangers))assert.equal(result.statusCode,403,result.body);
  const unauth=await app.inject({method:'GET',url:root(a)+'/expenses'});
  assert.equal(unauth.statusCode,401);
  await admin.query("UPDATE shops SET active_until=now()-interval '1 day' WHERE id=$1",[a]);
  assert.equal((await request('GET',root(a)+'/expenses',A)).statusCode,200);
  assert.equal((await request('POST',root(a)+'/expenses',A,initial,newKey())).statusCode,403);
  await admin.query("UPDATE shops SET active_until=now()+interval '10 days' WHERE id=$1",[a]);
  // Force a race for one remaining due: concurrent requests must not both succeed.
  const race=await request('POST',root(a)+'/expenses',A,{categoryId:seed.json().categories[0].id,title:'Concurrent',amountMinor:1000,spentOn:'2026-11-06'},newKey());
  assert.equal(race.statusCode,201,race.body);
  const raceUrl=root(a)+'/expenses/'+race.json().expense.id+'/payments';
  const raceInput={amountMinor:700,method:'CASH',paidOn:'2026-11-06'};
  const results=await Promise.all([request('POST',raceUrl,A,raceInput,newKey()),request('POST',raceUrl,A,raceInput,newKey())]);
  assert.deepEqual(results.map(x=>x.statusCode).sort(),[200,409],results.map(x=>x.body).join(' '));
  const after=await request('GET',root(a)+'/expenses/'+race.json().expense.id,A);
  assert.equal(after.json().expense.paidMinor,700);
  assert.equal(after.json().payments.length,1);
  assert.equal(after.json().expense.dueMinor,300);
  const db=await scopedTx(a,tx=>tx.query("SELECT e.amount_minor::text,e.paid_minor::text,(SELECT COALESCE(SUM(amount_minor),0)::text FROM expense_payments WHERE shop_id=$1 AND expense_id=e.id) AS sum_paid FROM expenses e WHERE e.shop_id=$1 AND e.id=$2",[a,race.json().expense.id]));
  assert.equal(db.rows[0].paid_minor,db.rows[0].sum_paid);
  assert.ok(BigInt(db.rows[0].paid_minor)<=BigInt(db.rows[0].amount_minor));
  const foreignDetail=await request('GET',root(a)+'/expenses/'+randomUUID(),A);
  assert.equal(foreignDetail.statusCode,404);
  const sameKey=newKey(),sameBody={categoryId:seed.json().categories[0].id,title:'Duplicate network request',amountMinor:300,spentOn:'2026-11-06'};
  const duplicateResults=await Promise.all([
    request('POST',root(a)+'/expenses',A,sameBody,sameKey),
    request('POST',root(a)+'/expenses',A,sameBody,sameKey)
  ]);
  assert.deepEqual(duplicateResults.map(x=>x.statusCode).sort(),[200,201]);
  assert.equal(duplicateResults[0].json().expense.id,duplicateResults[1].json().expense.id);
  // Stable, bounded pagination with more than 2,000 records, same date and timestamp ties.
  await scopedTx(a,tx=>tx.query(
    "INSERT INTO expenses(shop_id,category_id,title,amount_minor,spent_on,created_by) SELECT $1,$2,'Page '||g::text,100,DATE '2026-11-06',$3 FROM generate_series(1,2000) g",
    [a,seed.json().categories[0].id,A.id]
  ));
  const allIds=new Set<string>();
  let page=1,total=0;
  while(true){
    const paged=await request('GET',root(a)+'/expenses?limit=100&page='+page,A);
    assert.equal(paged.statusCode,200,paged.body);
    const body=paged.json();
    total=body.total;
    for(const item of body.items as {id:string}[]){
      assert.equal(allIds.has(item.id),false,'Pages overlap on '+item.id);
      allIds.add(item.id);
    }
    if(!body.hasNext)break;
    assert.ok(++page<50,'Pagination must terminate');
  }
  assert.equal(allIds.size,total);
  assert.ok(total>=2000);
});
