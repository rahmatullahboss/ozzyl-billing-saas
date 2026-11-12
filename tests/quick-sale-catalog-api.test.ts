import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import pg from 'pg';

test('Quick Sale: owner saves unlisted item atomically, reuses on future bills, no duplicate/privilege leak',
  {timeout:45_000},async t=>{
    const {config}=await import('../src/config.js');
    const appUrl=new URL(config.databaseUrl),ownerUrl=new URL(config.ownerUrl);
    if(config.production||process.env.OZZYL_INTEGRATION_QA!=='1'||
      !/^ozzyl_r08_qa_[a-f0-9]{16}$/.test(appUrl.pathname.slice(1))||
      appUrl.hostname!=='127.0.0.1'||ownerUrl.hostname!=='127.0.0.1'||
      appUrl.port!=='55492'||ownerUrl.port!=='55492'){
      t.skip('Only allowed in disposable local PG18 QA database');return;
    }
    const {buildApp}=await import('../src/app.js');
    const {pool}=await import('../src/db.js');
    const app=await buildApp();
    const admin=new pg.Client({connectionString:config.ownerUrl});
    await admin.connect();
    t.after(async()=>{await app.close();await pool.end();await admin.end();});
    const tag=randomUUID().replaceAll('-','').slice(0,12);
    async function person(label:string,role:'OWNER'|'CASHIER',shopId?:string){
      const uid=randomUUID(),sid=shopId??randomUUID(),token=randomUUID()+randomUUID();
      await admin.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!LOCAL_QA!',now())",
        [uid,'quick-save-'+label+'-'+tag+'@example.invalid',label]);
      if(!shopId)await admin.query(
        "INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '7 days')",
        [sid,'quick-save-'+label+'-'+tag,label,uid]);
      await admin.query(
        'INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,$3,true)',[sid,uid,role]);
      await admin.query(
        "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
        [createHash('sha256').update(token).digest('hex'),uid]);
      return {sid,uid,cookie:'ozzyl_session='+token};
    }
    const a=await person('owner-a','OWNER'),b=await person('owner-b','OWNER');
    const cashier=await person('cashier','CASHIER',a.sid);
    async function request(sid:string,cookie:string,method:'GET'|'POST',path:string,
      payload?:object,key?:string){
      return app.inject({method,url:'/api/shops/'+sid+path,payload,
        headers:{cookie,'x-ozzyl-client':'1','content-type':'application/json',
          ...(key?{'idempotency-key':key}:{})}});
    }
    const sale=(description:string,minor:number,saveToCatalog?:boolean)=>({
      customer:{name:'Quick Sale QA',phone:'01712345678'},
      lines:[{description,quantity:'2',unitPriceMinor:minor,
        ...(saveToCatalog===undefined?{}:{saveToCatalog})}],
      payments:[{method:'CASH',amountMinor:2*minor}]
    });
    const key=randomUUID();
    const itemName='Unlisted blue box '+tag;
    const created=await request(a.sid,a.cookie,'POST','/bills',sale(itemName,1234,true),key);
    assert.equal(created.statusCode,201,created.body);
    assert.equal(created.json().catalogSavedCount,1);
    const replay=await request(a.sid,a.cookie,'POST','/bills',sale(itemName,1234,true),key);
    assert.equal(replay.statusCode,200,replay.body);
    assert.equal(replay.json().id,created.json().id);
    const products=(await request(a.sid,a.cookie,'GET','/products')).json().products;
    const found=products.filter((p:{name:string})=>p.name===itemName);
    assert.equal(found.length,1);
    assert.equal(found[0].trackStock,false);
    assert.equal(found[0].stockOnHand,0);
    assert.equal(found[0].unitPriceMinor,1234);
    const sameAgain=await request(a.sid,a.cookie,'POST','/bills',
      sale(itemName.toUpperCase(),9999,true),randomUUID());
    assert.equal(sameAgain.statusCode,201,sameAgain.body);
    assert.equal(sameAgain.json().catalogSavedCount,0);
    const after=(await request(a.sid,a.cookie,'GET','/products')).json().products
      .filter((p:{name:string})=>p.name.toLowerCase()===itemName.toLowerCase());
    assert.equal(after.length,1);
    assert.equal(after[0].unitPriceMinor,1234,'Existing catalog price cannot be overwritten by a sale');
    const foreign=(await request(b.sid,b.cookie,'GET','/products')).json().products;
    assert.equal(foreign.some((p:{name:string})=>p.name===itemName),false);
    const cashierDenied=await request(a.sid,cashier.cookie,'POST','/bills',
      sale('Cashier should not save '+tag,100,true),randomUUID());
    assert.equal(cashierDenied.statusCode,403,cashierDenied.body);
    const cashierFree=await request(a.sid,cashier.cookie,'POST','/bills',
      sale('Cashier unlisted '+tag,100),randomUUID());
    assert.equal(cashierFree.statusCode,201,cashierFree.body);
    assert.equal((await request(a.sid,a.cookie,'GET','/products')).json().products
      .some((p:{name:string})=>p.name==='Cashier unlisted '+tag),false);
    const invalid=await request(a.sid,a.cookie,'POST','/bills',
      {customer:{name:'Quick Sale QA',phone:'01712345678'},
        lines:[{description:itemName,quantity:'1',unitPriceMinor:1234,productId:found[0].id,saveToCatalog:true}],
        payments:[{method:'CASH',amountMinor:1234}]},randomUUID());
    assert.equal(invalid.statusCode,422,invalid.body);
    const mismatch=await request(a.sid,a.cookie,'POST','/bills',
      {customer:{name:'Quick Sale QA',phone:'01712345678'},
        lines:[{description:'Should roll back '+tag,quantity:'2',unitPriceMinor:100,saveToCatalog:true}],
        payments:[{method:'CASH',amountMinor:199}]},randomUUID());
    assert.equal(mismatch.statusCode,422,mismatch.body);
    const notCreated=(await request(a.sid,a.cookie,'GET','/products')).json().products;
    assert.equal(notCreated.some((p:{name:string})=>p.name==='Should roll back '+tag),false);
    const disabled=await admin.query(
      "UPDATE catalog_products SET active=false WHERE shop_id=$1 AND id=$2 RETURNING id",[a.sid,found[0].id]);
    assert.equal(disabled.rowCount,1);
    const deniedSave=await request(a.sid,a.cookie,'POST','/bills',sale(itemName,1234,true),randomUUID());
    assert.equal(deniedSave.statusCode,409,deniedSave.body);
    assert.equal(deniedSave.json().code,'CATALOG_SAVE_CONFLICT');
    const foreignSave=await request(b.sid,b.cookie,'POST','/bills',sale(itemName,1234,true),randomUUID());
    assert.equal(foreignSave.statusCode,201,foreignSave.body);
    assert.equal(foreignSave.json().catalogSavedCount,1);
  });
