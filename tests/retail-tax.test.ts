import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {
  TaxError,calculateExclusiveTax,quoteTax,confirmTaxQuote,readTaxPolicy,updateTaxPolicy,
  persistInvoiceTaxSnapshot,readInvoiceTaxSnapshot,prepareTaxCheckout,taxQaActivationAvailable,exactHistoricalTaxMinor
} from '../src/retail/tax-service.js';
import {TaxPolicyInput,TaxConfirmationSchema} from '../src/retail/tax-schema.js';

const previous=process.env.OZZYL_TAX_QA_ENABLED;
process.env.OZZYL_TAX_QA_ENABLED='true';
test.after(()=>{
  if(previous===undefined)delete process.env.OZZYL_TAX_QA_ENABLED;
  else process.env.OZZYL_TAX_QA_ENABLED=previous;
});
const quote=(sub:number,bps:number,version='3')=>quoteTax(sub,{enabled:true,rateBps:bps,version});
const confirmation=(x:ReturnType<typeof quote>)=>({
  policyVersion:x.policyVersion,subtotalMinor:x.subtotalMinor,
  rateBps:x.rateBps,taxMinor:x.taxMinor,totalMinor:x.totalMinor
});
function mockTx(handler:(sql:string,args:unknown[])=>{rowCount:number;rows:Record<string,unknown>[]}) {
  const calls:{sql:string;args:unknown[]}[]=[];
  const tx={query:async(sql:string,args:unknown[]=[])=>{
    calls.push({sql,args});
    return handler(sql,args);
  }} as unknown as PoolClient;
  return {tx,calls};
}
test('F7: historical tax snapshots refuse unsafe integer conversion',async()=>{
  assert.equal(exactHistoricalTaxMinor('9007199254740991'),Number.MAX_SAFE_INTEGER);
  for(const x of ['9007199254740992','9007199254740993','-1','0.5','abc',null,undefined]){
    assert.throws(()=>exactHistoricalTaxMinor(x),
      (e:TaxError)=>e.code==='TAX_SNAPSHOT_OVERFLOW'||e.code==='INVALID_TAX_SNAPSHOT');
  }
  const id=randomUUID();
  const {tx}=mockTx((sql,args)=>{
    assert.match(sql,/invoice_tax_snapshots/);
    assert.equal(args[0],id);
    return {rowCount:1,rows:[{
      subtotal_minor:'9007199254740993',tax_minor:'0',total_minor:'9007199254740993',
      rate_bps:0,policy_version:'1',calculation_mode:'EXCLUSIVE'
    }]};
  });
  await assert.rejects(readInvoiceTaxSnapshot(tx,id,randomUUID()),
    (e:TaxError)=>e.code==='TAX_SNAPSHOT_OVERFLOW');
});
test('disabled tax and zero rate keep original subtotal exactly',()=>{
  assert.deepEqual(calculateExclusiveTax(0,0),{taxMinor:0,totalMinor:0});
  assert.deepEqual(calculateExclusiveTax(12345,0),{taxMinor:0,totalMinor:12345});
  const q=quoteTax(12345,{enabled:false,rateBps:1500,version:'2'});
  assert.equal(q.taxMinor,0);assert.equal(q.totalMinor,12345);assert.equal(q.requiresConfirmation,false);
  confirmTaxQuote(q);
  assert.throws(()=>confirmTaxQuote(q,confirmation(q)),(e:TaxError)=>e.code==='TAX_QUOTE_STALE');
});
test('integer basis points, maximum rate, fractional-poisha half-up and overflow',()=>{
  assert.deepEqual(calculateExclusiveTax(10001,1500),{taxMinor:1500,totalMinor:11501});
  assert.deepEqual(calculateExclusiveTax(1,5000),{taxMinor:1,totalMinor:2});
  assert.deepEqual(calculateExclusiveTax(1,4999),{taxMinor:0,totalMinor:1});
  assert.deepEqual(calculateExclusiveTax(99,10000),{taxMinor:99,totalMinor:198});
  assert.throws(()=>calculateExclusiveTax(Number.MAX_SAFE_INTEGER,10000),
    (e:TaxError)=>e.code==='AMOUNT_OVERFLOW');
  for(const rate of [-1,10001,0.25,NaN]){
    assert.throws(()=>calculateExclusiveTax(1000,rate),(e:TaxError)=>e.code==='INVALID_TAX_RATE');
  }
  for(const subtotal of [-1,0.5,Infinity,Number.MAX_SAFE_INTEGER+1]){
    assert.throws(()=>calculateExclusiveTax(subtotal,100),(e:TaxError)=>e.code==='INVALID_AMOUNT');
  }
});
test('quote confirmation cannot be missing, stale or client-inflated',()=>{
  const q=quote(10001,1500);
  assert.equal(q.totalMinor,11501);
  assert.throws(()=>confirmTaxQuote(q),(e:TaxError)=>e.code==='TAX_CONFIRMATION_REQUIRED');
  assert.throws(()=>confirmTaxQuote(q,{...confirmation(q),policyVersion:'2'}),
    (e:TaxError)=>e.code==='TAX_QUOTE_STALE');
  assert.throws(()=>confirmTaxQuote(q,{...confirmation(q),taxMinor:9999}),
    (e:TaxError)=>e.code==='TAX_QUOTE_STALE');
  assert.throws(()=>confirmTaxQuote(q,{...confirmation(q),subtotalMinor:10002}),
    (e:TaxError)=>e.code==='TAX_QUOTE_STALE');
  confirmTaxQuote(q,confirmation(q));
  assert.equal(TaxConfirmationSchema.safeParse({...confirmation(q),totalMinor:0.25}).success,false);
});
test('owner policy schema bounded and activation gate is QA-only',async()=>{
  assert.equal(TaxPolicyInput.safeParse({enabled:false,rateBps:0}).success,true);
  assert.equal(TaxPolicyInput.safeParse({enabled:true,rateBps:10000}).success,true);
  assert.equal(TaxPolicyInput.safeParse({enabled:true,rateBps:10001}).success,false);
  assert.equal(TaxPolicyInput.safeParse({enabled:true,rateBps:20.6}).success,false);
  const {config}=await import('../src/config.js');
  const oldProduction=config.production;
  try{
    config.production=true;
    assert.equal(taxQaActivationAvailable(),false);
    config.production=false;
    const oldFlag=process.env.OZZYL_TAX_QA_ENABLED;
    process.env.OZZYL_TAX_QA_ENABLED='false';
    assert.equal(taxQaActivationAvailable(),false);
    await assert.rejects(()=>updateTaxPolicy(mockTx(()=>{throw Error('should not write');}).tx,
      randomUUID(),randomUUID(),{enabled:true,rateBps:100}),
      (e:TaxError)=>e.code==='TAX_ACTIVATION_BLOCKED');
    process.env.OZZYL_TAX_QA_ENABLED=oldFlag;
    assert.equal(taxQaActivationAvailable(),true);
  }finally{config.production=oldProduction;process.env.OZZYL_TAX_QA_ENABLED='true';}
});
test('shop isolation: policy and quote read use exact shop ID; no tenant fallback',async()=>{
  const shopA=randomUUID(),shopB=randomUUID();
  const {tx,calls}=mockTx((sql,args)=>{
    if(!sql.includes('SELECT enabled'))throw Error('Unexpected query');
    return args[0]===shopA?{rowCount:1,rows:[{enabled:true,rate_bps:1750,version:'5'}]}:
      {rowCount:0,rows:[]};
  });
  const a=await readTaxPolicy(tx,shopA),b=await readTaxPolicy(tx,shopB);
  assert.deepEqual(a,{enabled:true,rateBps:1750,version:'5'});
  assert.deepEqual(b,{enabled:false,rateBps:0,version:'0'});
  assert.equal(quoteTax(10000,a).taxMinor,1750);
  assert.equal(quoteTax(10000,b).taxMinor,0);
  assert.deepEqual(calls.map(c=>c.args[0]),[shopA,shopB]);
  assert.ok(calls.every(c=>c.sql.includes('WHERE shop_id=$1')));
});
test('checkout locks a default policy before new invoice; concurrent changes must serialize',async()=>{
  const shop=randomUUID();
  const {tx,calls}=mockTx((sql)=>{
    if(sql.startsWith('INSERT INTO shop_tax_policies'))return {rowCount:1,rows:[]};
    if(sql.startsWith('SELECT enabled'))return {rowCount:1,rows:[{enabled:true,rate_bps:1250,version:'7'}]};
    throw Error('Unexpected SQL '+sql);
  });
  const preview=quote(123,1250,'7');
  const result=await prepareTaxCheckout(tx,shop,123,confirmation(preview));
  assert.equal(result.taxMinor,15);
  assert.match(calls[1].sql,/FOR SHARE/);
  assert.equal(calls[0].args[0],shop);
  await assert.rejects(()=>prepareTaxCheckout(tx,shop,123,{...confirmation(preview),policyVersion:'6'}),
    (e:TaxError)=>e.code==='TAX_QUOTE_STALE');
});
test('policy owner writes create audit and bump revision atomically',async()=>{
  const shop=randomUUID(),user=randomUUID();
  const {tx,calls}=mockTx((sql)=>{
    if(sql.includes('RETURNING enabled'))return {rowCount:1,rows:[{enabled:true,rate_bps:1100,version:'8'}]};
    if(sql.includes('INSERT INTO audit_events'))return {rowCount:1,rows:[]};
    throw Error('Unexpected '+sql);
  });
  const result=await updateTaxPolicy(tx,shop,user,{enabled:true,rateBps:1100});
  assert.deepEqual(result,{enabled:true,rateBps:1100,version:'8'});
  assert.equal(calls[0].args[0],shop);assert.equal(calls[0].args[3],user);
  assert.ok(calls[1].sql.includes('TAX_POLICY_CHANGED'));
  assert.deepEqual(JSON.parse(String(calls[1].args[2])).version,'8');
});
test('historical receipt, void and refund evidence are immutable original snapshots',async()=>{
  const shop=randomUUID(),invoice=randomUUID();
  const item=quote(999,1550,'11');
  const {tx,calls}=mockTx((sql,args)=>{
    if(sql.startsWith('INSERT INTO invoice_tax_snapshots'))return {rowCount:1,rows:[{invoice_id:invoice}]};
    if(sql.startsWith('SELECT subtotal_minor'))return {rowCount:1,rows:[{
      subtotal_minor:'999',tax_minor:String(item.taxMinor),total_minor:String(item.totalMinor),
      rate_bps:1550,policy_version:'11',calculation_mode:'EXCLUSIVE'
    }]};
    throw Error('Unexpected SQL '+sql);
  });
  await persistInvoiceTaxSnapshot(tx,shop,invoice,item);
  const historical=await readInvoiceTaxSnapshot(tx,shop,invoice);
  assert.deepEqual(historical,{
    subtotalMinor:999,taxMinor:item.taxMinor,totalMinor:item.totalMinor,
    rateBps:1550,policyVersion:'11',calculationMode:'EXCLUSIVE'
  });
  assert.equal(calls[0].args[0],shop);assert.equal(calls[0].args[1],invoice);
  assert.ok(calls.every(x=>!x.sql.startsWith('UPDATE invoices')&&!x.sql.startsWith('DELETE')));
  assert.equal(historical?.taxMinor,155);
  assert.equal(historical?.totalMinor,1154);
  const noSnapshot=mockTx(()=>({rowCount:0,rows:[]}));
  assert.equal(await readInvoiceTaxSnapshot(noSnapshot.tx,shop,randomUUID()),null);
});
test('persisted snapshot cannot be silently overwritten by replay',async()=>{
  const m=mockTx(()=>({rowCount:0,rows:[]}));
  await assert.rejects(()=>persistInvoiceTaxSnapshot(m.tx,randomUUID(),randomUUID(),quote(10000,100)),
    (e:TaxError)=>e.code==='TAX_SNAPSHOT_EXISTS');
});

test('isolated PostgreSQL: migration RLS, owner-only settings, cashier 403 and historical/void evidence',
  {skip:process.env.OZZYL_R09_INTEGRATION!=='1'},async t=>{
  const {config}=await import('../src/config.js');
  assert.equal(config.production,false,'Never execute R09 integration against production');
  const ownerUrl=new URL(config.ownerUrl),appUrl=new URL(config.databaseUrl);
  // Never use another agent's fixed-name database. Only the current
  // ephemeral database created by Agent00's integration QA runner is allowed.
  const currentDb=decodeURIComponent(appUrl.pathname.slice(1));
  assert.equal(process.env.OZZYL_INTEGRATION_QA,'1','Disposable DB harness required');
  assert.equal(ownerUrl.hostname,'127.0.0.1');
  assert.equal(appUrl.hostname,'127.0.0.1');
  assert.equal(ownerUrl.port,'55492');
  assert.equal(appUrl.port,'55492');
  assert.match(currentDb,/^ozzyl_r08_qa_[a-f0-9]{16}$/,'Refuse any fixed or production DB');
  assert.equal(ownerUrl.pathname,appUrl.pathname,'Owner and app must use same disposable database');
  const {scopedTx,pool}=await import('../src/db.js');
  const {registerTaxRoutes}=await import('../src/retail/tax-routes.js');
  const [{default:Fastify},{default:cookie},{default:pg},{createHash}]=await Promise.all([
    import('fastify'),import('@fastify/cookie'),import('pg'),import('node:crypto')
  ]);
  const admin=new pg.Client({connectionString:ownerUrl.toString()});
  await admin.connect();
  const api=Fastify();
  await api.register(cookie);
  await registerTaxRoutes(api);
  t.after(async()=>{await api.close();await pool.end();await admin.end();});
  const tag=randomUUID().replaceAll('-','').slice(0,16);
  async function user(kind:string){
    const r=await admin.query(
      'INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,now()) RETURNING id',
      [kind+'-'+tag+'@example.invalid','R09 '+kind,'synthetic-not-a-real-password-hash']);
    return String(r.rows[0].id);
  }
  const ownerA=await user('owner-a'),cashierA=await user('cashier-a'),ownerB=await user('owner-b');
  async function shop(kind:string,ownerId:string){
    const r=await admin.query(
      "INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES($1,$2,$3,now()+interval '3 days') RETURNING id",
      ['r09-'+kind+'-'+tag,'R09 test shop '+kind,ownerId]);
    const id=String(r.rows[0].id);
    await admin.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')",[id,ownerId]);
    return id;
  }
  const shopA=await shop('a',ownerA),shopB=await shop('b',ownerB);
  await admin.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'CASHIER')",[shopA,cashierA]);
  async function cookieFor(userId:string){
    const token=randomUUID()+randomUUID(),hash=createHash('sha256').update(token).digest('hex');
    await admin.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '3 days')",[hash,userId]);
    return 'ozzyl_session='+token;
  }
  const ownerCookie=await cookieFor(ownerA),cashierCookie=await cookieFor(cashierA),otherCookie=await cookieFor(ownerB);
  async function request(method:'GET'|'PUT'|'POST',shopId:string,suffix:string,cookieHeader:string,payload?:unknown){
    return api.inject({method,url:'/api/shops/'+shopId+suffix,headers:{
      cookie:cookieHeader,'x-ozzyl-client':'1','content-type':'application/json'
    },payload:payload as object|undefined});
  }
  const base=await request('GET',shopA,'/tax-policy',ownerCookie);
  assert.equal(base.statusCode,200,base.body);
  assert.equal(base.json().enabled,false);
  assert.equal(base.json().rateBps,0);
  const denied=await request('PUT',shopA,'/tax-policy',cashierCookie,{enabled:true,rateBps:1250});
  assert.equal(denied.statusCode,403,denied.body);
  assert.equal((await request('GET',shopA,'/tax-policy',cashierCookie)).statusCode,403);
  assert.equal((await request('PUT',shopA,'/tax-policy',otherCookie,{enabled:true,rateBps:1200})).statusCode,403);
  const set=await request('PUT',shopA,'/tax-policy',ownerCookie,{enabled:true,rateBps:1250});
  assert.equal(set.statusCode,200,set.body);
  assert.equal(set.json().enabled,true);
  const setB=await request('PUT',shopB,'/tax-policy',otherCookie,{enabled:false,rateBps:275});
  assert.equal(setB.statusCode,200,setB.body);
  const previewBody={lines:[{description:'Synthetic service',quantity:'1',unitPriceMinor:10001}]};
  const preview=await request('POST',shopA,'/tax/preview',cashierCookie,previewBody);
  assert.equal(preview.statusCode,200,preview.body);
  assert.equal(preview.json().taxMinor,1250);
  assert.equal(preview.json().totalMinor,11251);
  assert.equal((await request('POST',shopA,'/tax/preview',otherCookie,previewBody)).statusCode,403);
  const invA=await scopedTx(shopA,async tx=>{
    const subtotal=10001;
    const taxQuote=await prepareTaxCheckout(tx,shopA,subtotal,confirmation(preview.json()));
    const invoice=await tx.query('INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor) VALUES($1,$2,$3,$4,$4) RETURNING id',
      [shopA,600000+parseInt(tag.slice(0,6),16),cashierA,taxQuote.totalMinor]);
    const invoiceId=String(invoice.rows[0].id);
    await persistInvoiceTaxSnapshot(tx,shopA,invoiceId,taxQuote);
    return invoiceId;
  });
  const history=await scopedTx(shopA,tx=>readInvoiceTaxSnapshot(tx,shopA,invA));
  assert.equal(history?.taxMinor,1250);
  assert.equal(history?.rateBps,1250);
  const revised=await request('PUT',shopA,'/tax-policy',ownerCookie,{enabled:true,rateBps:2000});
  assert.equal(revised.statusCode,200,revised.body);
  assert.deepEqual(await scopedTx(shopA,tx=>readInvoiceTaxSnapshot(tx,shopA,invA)),history);
  assert.equal(await scopedTx(shopB,tx=>readInvoiceTaxSnapshot(tx,shopA,invA)),null);
  await scopedTx(shopA,tx=>tx.query("UPDATE invoices SET status='VOIDED',voided_at=now(),voided_by=$3,void_reason=$4 WHERE shop_id=$1 AND id=$2",
    [shopA,invA,ownerA,'R09 synthetic void']));
  assert.deepEqual(await scopedTx(shopA,tx=>readInvoiceTaxSnapshot(tx,shopA,invA)),history);
  const legacyInvoice=await scopedTx(shopA,async tx=>{
    const r=await tx.query('INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor) VALUES($1,$2,$3,$4,$4) RETURNING id',
      [shopA,900000+parseInt(tag.slice(0,6),16),cashierA,10101]);
    return String(r.rows[0].id);
  });
  assert.equal(await scopedTx(shopA,tx=>readInvoiceTaxSnapshot(tx,shopA,legacyInvoice)),null);
  await assert.rejects(scopedTx(shopA,tx=>tx.query('UPDATE invoice_tax_snapshots SET tax_minor=0 WHERE shop_id=$1 AND invoice_id=$2',
    [shopA,invA])),(e:{code?:string})=>e.code==='42501');
  const rls=await scopedTx(shopB,tx=>tx.query('SELECT invoice_id FROM invoice_tax_snapshots WHERE shop_id=$1',[shopA]));
  assert.equal(rls.rowCount,0);
});
