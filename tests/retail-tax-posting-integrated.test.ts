import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

test('integrated QA-only tax checkout: confirmation, immutable invoice snapshot, idempotency and historical safety', {timeout:120_000}, async t=>{
  const {config}=await import('../src/config.js');
  if(config.production){t.skip('Never execute QA tax checkout in production');return;}
  const ownerBase=new URL(config.ownerUrl), appBase=new URL(config.databaseUrl);
  if(ownerBase.hostname!=='127.0.0.1'||ownerBase.port!=='55492'||appBase.hostname!=='127.0.0.1'||appBase.port!=='55492'){
    t.skip('Requires approved isolated local PostgreSQL service');return;
  }
  const dbName='ozzyl_tax_integrated_'+randomUUID().replaceAll('-','').slice(0,18);
  const replaceDb=(url:URL,name:string)=>{const u=new URL(url);u.pathname='/'+name;return u.toString();};
  const originalOwner=config.ownerUrl,originalApp=config.databaseUrl;
  const oldGate=process.env.OZZYL_TAX_QA_ENABLED;
  const admin=new pg.Client({connectionString:replaceDb(ownerBase,'postgres')});
  let created=false;
  let owner:pg.Client|undefined, app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
  let db:typeof import('../src/db.js')|undefined;
  await admin.connect();
  t.after(async()=>{
    await app?.close().catch(()=>undefined);
    await db?.pool.end().catch(()=>undefined);
    await owner?.end().catch(()=>undefined);
    if(created)await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)').catch(()=>undefined);
    await admin.end();
    config.ownerUrl=originalOwner;config.databaseUrl=originalApp;
    if(oldGate===undefined)delete process.env.OZZYL_TAX_QA_ENABLED;else process.env.OZZYL_TAX_QA_ENABLED=oldGate;
  });
  await admin.query('CREATE DATABASE "'+dbName+'"');created=true;
  config.ownerUrl=replaceDb(ownerBase,dbName);config.databaseUrl=replaceDb(appBase,dbName);
  process.env.OZZYL_TAX_QA_ENABLED='true';
  await (await import('../src/migrate.js')).migrate();
  db=await import('../src/db.js');
  app=await (await import('../src/app.js')).buildApp();
  owner=new pg.Client({connectionString:config.ownerUrl});await owner.connect();
  const ownerId=randomUUID(),shopId=randomUUID(),cashierId=randomUUID(),tag=randomUUID().slice(0,8);
  const credentials={owner:randomUUID()+randomUUID(),cashier:randomUUID()+randomUUID()};
  for(const [id,name,token] of [[ownerId,'Owner',credentials.owner],[cashierId,'Cashier',credentials.cashier]]){
    await owner.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!TEST!',now())",[id,name.toLowerCase()+tag+'@example.invalid',name]);
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),id]);
  }
  await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '2 days')",[shopId,'tax-int-'+tag,'Tax QA',ownerId]);
  await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true)",[shopId,ownerId,cashierId]);
  const req=(method:'GET'|'PUT'|'POST',suffix:string,body?:unknown,who:'owner'|'cashier'='owner',key?:string)=>
    app!.inject({method,url:'/api/shops/'+shopId+suffix,payload:body as object|undefined,
      headers:{cookie:'ozzyl_session='+credentials[who],'x-ozzyl-client':'1',
        'content-type':'application/json',...(key?{'idempotency-key':key}:{})}});
  const lines=[{description:'QA item',quantity:'1',unitPriceMinor:10001}];
  const customer={name:'Tax QA Customer',phone:['017','28463519'].join('')};
  const untaxed=await req('POST','/bills',{customer,lines,payments:[{method:'CASH',amountMinor:10001}]},'cashier',randomUUID());
  assert.equal(untaxed.statusCode,201,untaxed.body);
  const policy=await req('PUT','/tax-policy',{enabled:true,rateBps:1250});
  assert.equal(policy.statusCode,200,policy.body);
  const quote=await req('POST','/tax/preview',{lines},'cashier');
  assert.equal(quote.statusCode,200,quote.body);
  const q=quote.json();
  assert.equal(q.taxMinor,1250);assert.equal(q.totalMinor,11251);
  const withoutConfirmation=await req('POST','/bills',{customer,lines,payments:[{method:'CASH',amountMinor:11251}]},'cashier',randomUUID());
  assert.equal(withoutConfirmation.statusCode,409,withoutConfirmation.body);
  const confirmation={policyVersion:q.policyVersion,subtotalMinor:q.subtotalMinor,rateBps:q.rateBps,taxMinor:q.taxMinor,totalMinor:q.totalMinor};
  const saleBody={customer,lines,payments:[{method:'CASH',amountMinor:q.totalMinor}],taxConfirmation:confirmation};
  const idKey=randomUUID();
  const sale=await req('POST','/bills',saleBody,'cashier',idKey);
  assert.equal(sale.statusCode,201,sale.body);
  const second=await req('POST','/bills',saleBody,'cashier',idKey);
  assert.equal(second.statusCode,200,second.body);
  assert.equal(second.json().id,sale.json().id);
  const receipt=await req('GET','/bills/'+sale.json().id+'/receipt',undefined,'cashier');
  assert.equal(receipt.statusCode,200,receipt.body);
  assert.equal(receipt.json().subtotalMinor,10001);
  assert.equal(receipt.json().taxMinor,1250);
  assert.equal(receipt.json().taxRateBps,1250);
  assert.equal(receipt.json().totalMinor,11251);
  const firstReceipt=await req('GET','/bills/'+untaxed.json().id+'/receipt',undefined,'cashier');
  assert.equal(firstReceipt.statusCode,200,firstReceipt.body);
  assert.equal(firstReceipt.json().totalMinor,10001);
  assert.equal(firstReceipt.json().taxMinor,undefined);
  assert.equal((await db!.scopedTx(shopId,tx=>tx.query('SELECT invoice_id FROM invoice_tax_snapshots WHERE shop_id=$1',[shopId]))).rowCount,1);
  const change=await req('PUT','/tax-policy',{enabled:true,rateBps:2000});
  assert.equal(change.statusCode,200,change.body);
  const stale=await req('POST','/bills',saleBody,'cashier',randomUUID());
  assert.equal(stale.statusCode,409,stale.body);
  const oldTaxReceipt=await req('GET','/bills/'+sale.json().id+'/receipt',undefined,'cashier');
  assert.equal(oldTaxReceipt.json().taxMinor,1250);
});
