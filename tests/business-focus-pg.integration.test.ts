import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';

test('V11-04 business focus PG18: owner-only, CAS, audit, rollback and tenant isolation',{
  skip:process.env.OZZYL_BUSINESS_FOCUS_QA!=='YES'
},async()=>{
  const {config}=await import('../src/config.js');
  const owner=new URL(config.ownerUrl),appUrl=new URL(config.databaseUrl);
  assert.equal(config.production,false);
  for(const url of [owner,appUrl]){
    assert.equal(url.hostname,'127.0.0.1');
    assert.equal(url.port,'55998');
    assert.match(url.pathname,/^\/ozzyl_billing_storefront_[a-f0-9]{24}$/);
  }
  assert.equal(owner.pathname,appUrl.pathname);
  assert.equal(owner.username,'ozzyl_owner');
  assert.equal(appUrl.username,'ozzyl_app');

  const {sessionTokenHash,cookieName}=await import('../src/auth.js');
  const {buildApp}=await import('../src/app.js');
  const db=new pg.Client({connectionString:owner.toString()});
  await db.connect();
  const fastify=await buildApp();await fastify.ready();
  const nonce=randomUUID().replaceAll('-','').slice(0,12);
  try{
    async function makeUser(label:string){
      const id=randomUUID(),token=randomUUID()+randomUUID();
      await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'TEST',now())",
        [id,'focus-'+nonce+'-'+label+'@example.invalid',label]);
      await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
        [sessionTokenHash(token),id]);
      return {id,cookie:cookieName+'='+token};
    }
    async function makeShop(label:string,ownerId:string){
      const id=randomUUID();
      await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
        [id,'focus-'+nonce+'-'+label,label,ownerId]);
      await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[id,ownerId]);
      return id;
    }
    const a=await makeUser('owner-a'),b=await makeUser('owner-b'),cashier=await makeUser('cashier');
    const shopA=await makeShop('a',a.id),shopB=await makeShop('b',b.id);
    await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shopA,cashier.id]);
    const uri=(shop:string)=>'/api/shops/'+shop+'/onboarding/business-focus';
    const get=(u:{cookie:string},shop:string)=>fastify.inject({
      method:'GET',url:uri(shop),headers:{cookie:u.cookie}});
    const put=(u:{cookie:string},shop:string,focus:unknown,expectedVersion:unknown)=>
      fastify.inject({method:'PUT',url:uri(shop),
        headers:{cookie:u.cookie,'x-ozzyl-client':'1'},
        payload:{focus,expectedVersion}});

    const initial=await get(a,shopA);
    assert.equal(initial.statusCode,200,initial.body);
    assert.deepEqual(initial.json(),{focus:'GENERAL',version:0,advisoryOnly:true});
    assert.equal((await get(b,shopB)).json().focus,'GENERAL');
    assert.equal((await get(a,shopB)).statusCode,403);
    assert.equal((await get(cashier,shopA)).statusCode,403);
    assert.equal((await fastify.inject({method:'GET',url:uri(shopA)})).statusCode,401);
    assert.equal((await get(a,'bad-uuid')).statusCode,422);
    assert.equal((await put(cashier,shopA,'PHARMACY',0)).statusCode,403);
    assert.equal((await put(a,shopB,'PHARMACY',0)).statusCode,403);
    assert.equal((await put(a,shopA,'WEAPONS',0)).statusCode,422);
    assert.equal((await put(a,shopA,'PHARMACY','zero')).statusCode,422);
    assert.equal((await put(a,shopA,'PHARMACY',-1)).statusCode,422);
    assert.equal((await get(a,shopA)).json().focus,'GENERAL');

    const saved=await put(a,shopA,'PHARMACY',0);
    assert.equal(saved.statusCode,200,saved.body);
    assert.deepEqual(saved.json(),{focus:'PHARMACY',version:1,changed:true,advisoryOnly:true});
    assert.equal((await get(a,shopA)).json().version,1);
    assert.equal((await get(b,shopB)).json().focus,'GENERAL');
    const unchanged=await put(a,shopA,'PHARMACY',1);
    assert.equal(unchanged.statusCode,200,unchanged.body);
    assert.equal(unchanged.json().changed,false);
    assert.equal(unchanged.json().version,1);
    assert.equal((await put(a,shopA,'WHOLESALE',0)).statusCode,409);
    const mixed=await Promise.all([
      put(a,shopA,'ELECTRONICS',1),
      put(a,shopA,'ONLINE',1)
    ]);
    assert.deepEqual(mixed.map(r=>r.statusCode).sort(),[200,409]);
    const updated=await get(a,shopA);
    assert.equal(updated.statusCode,200);
    assert.equal(updated.json().version,2);
    assert.ok(['ELECTRONICS','ONLINE'].includes(updated.json().focus));

    const events=await db.query(
      "SELECT action,detail FROM audit_events WHERE shop_id=$1 AND action='SHOP_BUSINESS_FOCUS_CHANGED' ORDER BY created_at,id",
      [shopA]);
    assert.equal(events.rowCount,2);
    assert.equal(events.rows[0].detail.previousFocus,'GENERAL');
    assert.equal(events.rows[0].detail.focus,'PHARMACY');
    assert.equal(events.rows[1].detail.version,2);
    assert.equal((await db.query("SELECT count(*)::int AS count FROM audit_events WHERE shop_id=$1 AND action='SHOP_BUSINESS_FOCUS_CHANGED'",[shopB])).rows[0].count,0);
    const grants=await db.query("SELECT has_column_privilege('ozzyl_app','shops','business_focus','UPDATE') AS focus,has_column_privilege('ozzyl_app','shops','business_focus_version','UPDATE') AS version");
    assert.equal(grants.rows[0].focus,true);assert.equal(grants.rows[0].version,true);

    // Revocation after earlier reads must never authorize a later write.
    await db.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[shopA,a.id]);
    assert.equal((await put(a,shopA,'GROCERY',2)).statusCode,403);
    assert.equal((await get(a,shopA)).statusCode,403);
    const unaffected=await put(b,shopB,'GROCERY',0);
    assert.equal(unaffected.statusCode,200,unaffected.body);
    assert.equal(unaffected.json().focus,'GROCERY');
    const finalA=await db.query('SELECT business_focus,business_focus_version FROM shops WHERE id=$1',[shopA]);
    assert.equal(finalA.rows[0].business_focus_version,2);
    const writes=await db.query("SELECT count(*)::int AS count FROM audit_events WHERE shop_id IN ($1,$2) AND action='SHOP_BUSINESS_FOCUS_CHANGED'",[shopA,shopB]);
    assert.equal(writes.rows[0].count,3);
    const invoices=await db.query('SELECT count(*)::int AS count FROM invoices WHERE shop_id IN ($1,$2)',[shopA,shopB]);
    assert.equal(invoices.rows[0].count,0);
    console.log('V11_04_BUSINESS_FOCUS_PG18_PASS');
  }finally{
    await fastify.close();
    await db.end();
  }
});
