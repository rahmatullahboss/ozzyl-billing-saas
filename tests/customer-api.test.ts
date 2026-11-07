import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {buildApp} from '../src/app.js';
import {config} from '../src/config.js';
import {pool,scopedTx} from '../src/db.js';
import {sessionTokenHash} from '../src/auth.js';

test('Customer Management API: required fields, RLS, CRUD, invoice links, due and archive',async t=>{
  assert.ok(['127.0.0.1','localhost'].includes(new URL(config.ownerUrl).hostname),'Local QA DB only');
  const owner=new pg.Client({connectionString:config.ownerUrl});
  await owner.connect();
  const app=await buildApp();
  const shops:string[]=[],users:string[]=[],sessionHashes:string[]=[];
  const tag=randomUUID().replaceAll('-','').slice(0,14);
  t.after(async()=>{
    await app.close();
    for(const table of ['invoice_payments','invoice_handover_lines','invoice_handovers','invoice_lines','invoices',
      'invoice_sequences','customers','audit_events','idempotency_keys','shop_tax_policies']){
      await owner.query('DELETE FROM '+table+' WHERE shop_id=ANY($1::uuid[])',[shops]);
    }
    await owner.query('DELETE FROM memberships WHERE shop_id=ANY($1::uuid[])',[shops]);
    await owner.query('DELETE FROM shops WHERE id=ANY($1::uuid[])',[shops]);
    await owner.query('DELETE FROM sessions WHERE token_hash=ANY($1::text[])',[sessionHashes]);
    await owner.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[users]);
    await owner.end();await pool.end();
  });
  async function makeUser(label:string){
    const id=randomUUID();users.push(id);
    await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'QA',now())",
      [id,label+'-'+tag+'@example.invalid',label]);
    const token=randomUUID()+randomUUID(),hash=sessionTokenHash(token);
    sessionHashes.push(hash);
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",[hash,id]);
    return {id,cookie:'ozzyl_session='+token};
  }
  async function makeShop(label:string,actor:string){
    const id=randomUUID();shops.push(id);
    await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '14 days')",
      [id,'customer-'+tag+'-'+label,label,actor]);
    await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[id,actor]);
    return id;
  }
  const A=await makeUser('Owner A'),B=await makeUser('Owner B'),C=await makeUser('Cashier');
  const shopA=await makeShop('shop-a',A.id),shopB=await makeShop('shop-b',B.id);
  await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shopA,C.id]);
  const endpoint=(id:string)=>'/api/shops/'+id;
  const api=(method:'GET'|'POST'|'PATCH',path:string,actor=A,body?:unknown,key?:string)=>app.inject({
    method,url:path,payload:body as object|undefined,headers:{
      cookie:actor.cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})
    }
  });
  const phone=['017','23654891'].join('');
  const created=await api('POST',endpoint(shopA)+'/customers',C,{name:'  Test Buyer  ',phone,address:'South Road'});
  assert.equal(created.statusCode,201,created.body);
  const customer=created.json().customer;
  assert.equal(customer.name,'Test Buyer');
  assert.equal(customer.phone,'+88'+phone);
  assert.equal(customer.address,'South Road');
  assert.equal((await api('POST',endpoint(shopA)+'/customers',C,{name:'Another Buyer',phone})).statusCode,409);
  assert.equal((await api('POST',endpoint(shopA)+'/customers',C,{name:'Invalid',phone:'abc'})).statusCode,422);
  assert.equal((await api('POST',endpoint(shopA)+'/customers',C,{name:'',phone})).statusCode,422);
  const search=await api('GET',endpoint(shopA)+'/customers?q='+phone.slice(3),C);
  assert.equal(search.statusCode,200,search.body);
  assert.ok(search.json().customers.some((x:{id:string})=>x.id===customer.id));
  assert.equal((await api('GET',endpoint(shopA)+'/customers',B)).statusCode,403);
  assert.equal((await api('GET',endpoint(shopA)+'/customers/'+customer.id,C)).statusCode,403);
  assert.equal((await api('GET',endpoint(shopB)+'/customers/'+customer.id,B)).statusCode,404);
  assert.equal((await scopedTx(shopB,tx=>tx.query('SELECT id FROM customers WHERE id=$1',[customer.id]))).rowCount,0);
  const bill={customer:{id:customer.id,name:'Test Buyer',phone,address:'South Road'},
    lines:[{description:'QA Pen',quantity:'1',unitPriceMinor:12500}],payments:[{method:'CASH',amountMinor:12500}]};
  const posted=await api('POST',endpoint(shopA)+'/bills',C,bill,randomUUID());
  assert.equal(posted.statusCode,201,posted.body);
  const receipt=await api('GET',endpoint(shopA)+'/bills/'+posted.json().id+'/receipt',C);
  assert.equal(receipt.statusCode,200,receipt.body);
  assert.equal(receipt.json().customerId,customer.id);
  assert.equal(receipt.json().customerName,'Test Buyer');
  assert.equal(receipt.json().customerAddress,'South Road');
  const autoReused=await api('POST',endpoint(shopA)+'/bills',C,
    {...bill,customer:{name:'Different Typing',phone}},randomUUID());
  assert.equal(autoReused.statusCode,201,autoReused.body);
  const list=await api('GET',endpoint(shopA)+'/customers?q='+phone,C);
  assert.equal(list.json().total,1);
  const statement=await api('GET',endpoint(shopA)+'/customers/'+customer.id,A);
  assert.equal(statement.statusCode,200,statement.body);
  assert.equal(statement.json().summary.invoiceCount,2);
  assert.equal(statement.json().summary.totalMinor,25000);
  assert.equal(statement.json().summary.paidMinor,25000);
  assert.equal(statement.json().summary.dueMinor,0);
  const tracked=await api('POST',endpoint(shopA)+'/orders',C,{
    customer:{id:customer.id,name:'Test Buyer',phone},
    lines:[{description:'QA Customer Credit',quantity:'1',unitPriceMinor:5000,requiresDelivery:false}],
    handoverMethod:'TAKE_NOW',initialPayments:[]
  },randomUUID());
  assert.equal(tracked.statusCode,201,tracked.body);
  const trackedInvoiceId=tracked.json().order.invoiceId;
  const withCredit=await api('GET',endpoint(shopA)+'/customers/'+customer.id,A);
  assert.equal(withCredit.statusCode,200,withCredit.body);
  assert.equal(withCredit.json().summary.invoiceCount,3);
  assert.equal(withCredit.json().summary.totalMinor,30000);
  assert.equal(withCredit.json().summary.paidMinor,25000);
  assert.equal(withCredit.json().summary.dueMinor,5000);
  assert.ok(withCredit.json().invoices.some((item:{id:string;trackedOrder:boolean})=>
    item.id===trackedInvoiceId&&item.trackedOrder===true),
    'Customer history must identify optional credit/delivery invoices');
  const updated=await api('PATCH',endpoint(shopA)+'/customers/'+customer.id,A,
    {name:'Updated Buyer',address:'Updated Address'});
  assert.equal(updated.statusCode,200,updated.body);
  assert.equal(updated.json().customer.name,'Updated Buyer');
  const originalReceipt=await api('GET',endpoint(shopA)+'/bills/'+posted.json().id+'/receipt',C);
  assert.equal(originalReceipt.json().customerName,'Test Buyer','Posted invoice snapshot is immutable');
  assert.equal(originalReceipt.json().customerAddress,'South Road');
  assert.equal((await api('PATCH',endpoint(shopA)+'/customers/'+customer.id,C,{name:'Forbidden'})).statusCode,403);
  assert.equal((await api('POST',endpoint(shopB)+'/bills',B,bill,randomUUID())).statusCode,422);
  const archived=await api('PATCH',endpoint(shopA)+'/customers/'+customer.id,A,{active:false});
  assert.equal(archived.statusCode,200,archived.body);
  assert.equal((await api('POST',endpoint(shopA)+'/bills',C,bill,randomUUID())).statusCode,422);
  assert.equal((await api('POST',endpoint(shopA)+'/bills',C,
    {...bill,customer:{name:'Try archived',phone}},randomUUID())).statusCode,409);
  const cashierList=await api('GET',endpoint(shopA)+'/customers?q='+phone,C);
  assert.equal(cashierList.json().total,0);
  const restored=await api('PATCH',endpoint(shopA)+'/customers/'+customer.id,A,{active:true});
  assert.equal(restored.statusCode,200,restored.body);
  assert.equal((await api('GET',endpoint(shopA)+'/customers?q='+phone,C)).json().total,1);
  assert.equal((await pool.query('SELECT id FROM customers WHERE shop_id=$1',[shopA])).rowCount,0,
    'No customer PII read without app.shop_id RLS context');
});
