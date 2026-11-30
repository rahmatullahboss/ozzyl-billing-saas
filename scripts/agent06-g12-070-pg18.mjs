/**
 * G12 local QA only. Creates/destroys its own labelled localhost-only Docker PG18.
 * The provisional 070 candidate is NEVER registered as a migration, and NEVER touches production.
 * Run: node --import tsx scripts/agent06-g12-disposable-pg18.mjs --isolated-only EXACT_SHA
 */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
assert.equal(process.argv[2],'--isolated-only');
assert.match(process.argv[3]??'',/^[a-f0-9]{40}$/);
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'GitHub Actions may not start this local Docker QA');
// This supervised connector workspace may have CI=1; explicit SHA+--isolated-only
// and localhost-only disposable Docker guards remain mandatory.
const cmd=(bin,args,env=process.env,timeout=120000)=>
  spawnSync(bin,args,{encoding:'utf8',env,timeout,maxBuffer:8*1024*1024});
const must=(bin,args,env=process.env)=>{
  const r=cmd(bin,args,env);
  assert.equal(r.status,0,'QA_LOCAL_COMMAND_FAILED: '+bin+' '+args[0]+' '+String(r.stderr).slice(-450));
  return r.stdout.trim();
};
assert.equal(must('git',['rev-parse','HEAD']),process.argv[3]);
const token=randomBytes(5).toString('hex');
const container='ozzyl-a06-g12-070-'+token;
const ownerPass=randomBytes(18).toString('hex');
const appPass=randomBytes(18).toString('hex');
let started=false,owner=null,pool=null;
let stage='BOOTSTRAP',passed=0;
const check=label=>{passed++;console.log(JSON.stringify({kind:'AGENT06_G12_PG18',check:label,result:'PASS'}));};
const editor=(name='QA item')=>({
  rows:[{id:randomUUID(),description:name,quantity:'1',price:'10.00',productId:randomUUID()}],
  customer:{name:'Synthetic',phone:'01712345678',address:''},
  discountMode:'NONE',discountValue:'',method:'CASH'
});
async function fails(p,code){
  let err;
  try{await p;}catch(e){err=e;}
  assert.ok(err,'Expected '+code);
  assert.equal(err.code,code,String(err.message).slice(0,450));
}
try{
  stage='DOCKER';
  must('docker',['run','-d','--rm','--pull=never','--name',container,
    '--label','ozzyl.qa=agent06-g12','--publish','127.0.0.1::5432',
    '--tmpfs','/var/lib/postgresql:rw,size=1024m',
    '-e','POSTGRES_USER=ozzyl_owner','-e','POSTGRES_DB=ozzyl_billing',
    '-e','POSTGRES_PASSWORD='+ownerPass,'postgres:18-alpine']);
  started=true;
  assert.equal(must('docker',['inspect','--format','{{index .Config.Labels "ozzyl.qa"}}',container]),
    'agent06-g12');
  const port=/127\.0\.0\.1:(\d+)/.exec(must('docker',['port',container,'5432/tcp']))?.[1];
  assert.ok(port);
  const root='127.0.0.1:'+port+'/ozzyl_billing';
  const ownerUrl='postgres://ozzyl_owner:'+ownerPass+'@'+root;
  const appUrl='postgres://ozzyl_app:'+appPass+'@'+root;
  const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
    DATABASE_URL:appUrl,DATABASE_APP_PASSWORD:appPass,
    AUTH_SESSION_DATABASE_URL:'',AUTH_CONTROL_DATABASE_URL:'',
    CONSENT_WRITER_DATABASE_URL:'',CASH_REFUND_DATABASE_URL:'',
    DEALER_DATABASE_URL:'',DEALER_PLATFORM_ENABLED:'false'};
  stage='CONNECT';
  for(let i=0;i<90;i++){
    try{
      owner=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1400});
      await owner.connect();break;
    }catch{
      await owner?.end().catch(()=>undefined);owner=null;
      await new Promise(resolve=>setTimeout(resolve,150));
    }
  }
  assert.ok(owner);
  const version=Number((await owner.query('SHOW server_version_num')).rows[0].server_version_num);
  assert.ok(version>=180000&&version<190000);
  check('native PostgreSQL18 in disposable Docker');
  stage='MIGRATE_MAIN';
  const migration=cmd(process.execPath,['--import','tsx','src/migrate.ts'],env);
  assert.equal(migration.status,0,'migrations failed: '+String(migration.stderr).slice(-900));
  const output=migration.stdout.split('\n').map(s=>{try{return JSON.parse(s);}catch{return null;}})
    .find(x=>x?.status==='MIGRATION_PASS');
  assert.ok(output&&output.applied===output.ledgerEntries&&output.applied>=55);
  check('existing canonical migration manifest applied to synthetic empty DB');
  stage='QA_DDL_070_PROVISIONAL';
  await owner.query(readFileSync(
    new URL('../sql/candidates/070_g12_held_carts.sql',import.meta.url),'utf8'));
  const force=(await owner.query(
    "SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='commerce_held_carts'::regclass"
  )).rows[0];
  assert.deepEqual(force,{relrowsecurity:true,relforcerowsecurity:true});
  const appRole=(await owner.query(
    "SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname='ozzyl_app'"
  )).rows[0];
  assert.deepEqual(appRole,{rolsuper:false,rolbypassrls:false});
  check('disposable QA table FORCE RLS and limited app role');
  stage='SEED';
  const shopA=randomUUID(),shopB=randomUUID();
  const ownerA=randomUUID(),ownerB=randomUUID();
  const cashierA=randomUUID(),cashierB=randomUUID();
  const persons=[[ownerA,'ownera'],[ownerB,'ownerb'],[cashierA,'cashiera'],[cashierB,'cashierb']];
  for(const [id,short] of persons)
    await owner.query(
      "INSERT INTO users(id,email,display_name,password_hash,email_verified_at) "+
      "VALUES($1,$2,$3,'test-only',now())",
      [id,'a06-'+token+'-'+short+'@example.invalid',short]);
  await owner.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) "+
    "VALUES($1,$2,'A06 Shop A',$3,now()+interval '30 days'),"+
    "($4,$5,'A06 Shop B',$6,now()+interval '30 days')",
    [shopA,'a06-a-'+token,ownerA,shopB,'a06-b-'+token,ownerB]);
  for(const [shop,user,role] of [[shopA,ownerA,'OWNER'],[shopA,cashierA,'CASHIER'],
    [shopA,cashierB,'CASHIER'],[shopB,ownerB,'OWNER']])
    await owner.query('INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,$3,true)',
      [shop,user,role]);
  // Authenticated bearer is available to the app, but NOT to generic SQL.
  // The privileged owner seeds synthetic sessions; no credential is logged.
  const bearer=new Map();
  for(const id of [ownerA,ownerB,cashierA,cashierB]){
    const value=randomBytes(32).toString('base64url');
    bearer.set(id,value);
    const hash=createHash('sha256').update(value).digest('hex');
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '7 days')",
      [hash,id]);
  }
  for(const [k,v] of Object.entries(env))process.env[k]=v;
  const db=await import('../src/db.js');
  pool=db.pool;
  const repo=await import('../src/commerce/held-cart-repository.js');
  const actor=(shopId,id,role)=>({
    shopId,id,role,activeUntil:new Date('2099-01-01'),subscriptionMode:'ONGOING',
    subscriptionDisabledAt:null,shopName:'QA',name:'QA',email:'qa@example.invalid'
  });
  const cashier=actor(shopA,cashierA,'CASHIER'),otherCashier=actor(shopA,cashierB,'CASHIER');
  const shopOwner=actor(shopA,ownerA,'OWNER'),foreignOwner=actor(shopB,ownerB,'OWNER');
  const scoped=(who,fn)=>db.scopedTx(who.shopId,async tx=>{
    await tx.query("SELECT set_config('app.g12_bearer_token',$1,true)",
      [bearer.get(who.id)??'']);
    return fn(tx);
  });
  const create=(a,id,input)=>scoped(a,tx=>repo.createDurableHeldCart(tx,a,id,input));
  const read=(a,id)=>scoped(a,tx=>repo.readDurableHeldCart(tx,a,id));
  const list=a=>scoped(a,tx=>repo.listDurableHeldCarts(tx,a));
  const update=(a,id,version,input)=>
    scoped(a,tx=>repo.updateDurableHeldCart(tx,a,id,version,input));
  const discard=(a,id,version)=>scoped(a,tx=>repo.discardDurableHeldCart(tx,a,id,version));
  stage='CREATION_REPLAY';
  const draftId=randomUUID(),payload=editor();
  const first=await create(cashier,draftId,payload);
  assert.equal(first.replayed,false);
  assert.equal(first.draft.financialState,'DRAFT_ONLY');
  assert.equal(first.draft.postingAllowed,false);
  const retry=await create(cashier,draftId,payload);
  assert.equal(retry.replayed,true);
  await fails(create(cashier,draftId,editor('different')),'DRAFT_ID_COLLISION');
  check('real PG create, exact ID replay and changed-payload collision');
  stage='RESTORE_REVALIDATION';
  // Catalog is authoritative for resume; no draft snapshot can become a sale.
  await owner.query(
    "INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand) "+
    "VALUES($1,$2,'QA item',1000,true,true,5)",
    [shopA,payload.rows[0].productId]);
  const reviewed=await scoped(cashier,tx=>repo.readDurableHeldCartRestore(tx,cashier,draftId));
  assert.equal(reviewed.review.postingAllowed,false);
  assert.equal(reviewed.review.requiresFreshCheckoutQuote,true);
  assert.equal(reviewed.products[0].availableBaseUnits,5);
  assert.ok(!reviewed.review.issues.some(x=>x.code==='PRICE_CHANGED'||x.code==='STOCK_SHORTAGE'));
  await owner.query('UPDATE catalog_products SET unit_price_minor=1200 WHERE shop_id=$1 AND id=$2',
    [shopA,payload.rows[0].productId]);
  const repriced=await scoped(cashier,tx=>repo.readDurableHeldCartRestore(tx,cashier,draftId));
  assert.ok(repriced.review.issues.some(x=>x.code==='PRICE_CHANGED'));
  await owner.query('UPDATE catalog_products SET stock_on_hand=0 WHERE shop_id=$1 AND id=$2',
    [shopA,payload.rows[0].productId]);
  const outOfStock=await scoped(cashier,tx=>repo.readDurableHeldCartRestore(tx,cashier,draftId));
  assert.ok(outOfStock.review.issues.some(x=>x.code==='STOCK_SHORTAGE'));
  await owner.query('UPDATE catalog_products SET active=false WHERE shop_id=$1 AND id=$2',
    [shopA,payload.rows[0].productId]);
  const disabled=await scoped(cashier,tx=>repo.readDurableHeldCartRestore(tx,cashier,draftId));
  assert.ok(disabled.review.issues.some(x=>x.code==='PRODUCT_INACTIVE'));
  await owner.query(
    'UPDATE catalog_products SET unit_price_minor=1000,stock_on_hand=5,active=true WHERE shop_id=$1 AND id=$2',
    [shopA,payload.rows[0].productId]);
  check('real PG18 restore/reprice/stock shortage/disabled product review; no checkout');

  stage='TENANT_RLS';
  await fails(read(foreignOwner,draftId),'DRAFT_NOT_FOUND');
  await fails(read(otherCashier,draftId),'DRAFT_NOT_FOUND');
  assert.equal((await list(otherCashier)).length,0);
  assert.equal((await list(shopOwner)).length,1);
  // Symmetric same-shop confidentiality: both cashiers own independent carts.
  const privateB=randomUUID();
  await create(otherCashier,privateB,editor('Only cashier B'));
  await fails(read(cashier,privateB),'DRAFT_NOT_FOUND');
  await fails(update(cashier,privateB,1,editor('Stolen')),'DRAFT_NOT_FOUND');
  await fails(discard(cashier,privateB,1),'DRAFT_NOT_FOUND');
  assert.equal((await list(otherCashier)).length,1);
  assert.equal((await list(cashier)).length,1);
  assert.equal((await list(shopOwner)).length,2);

  const hidden=await scoped(foreignOwner,tx=>
    tx.query('SELECT id FROM commerce_held_carts WHERE id=$1',[draftId]));
  assert.equal(hidden.rowCount,0);
  let sqlState='';
  try{
    await scoped(foreignOwner,tx=>tx.query(
      "INSERT INTO commerce_held_carts(shop_id,id,owner_user_id,editor_json,expires_at) "+
      "VALUES($1,$2,$3,$4::jsonb,now()+interval '7 days')",
      [shopA,randomUUID(),cashierA,JSON.stringify(editor())]));
  }catch(error){sqlState=error.code;}
  assert.equal(sqlState,'42501');
  const own=await scoped(cashier,tx=>tx.query(
    'SELECT count(*)::int AS n FROM commerce_held_carts WHERE shop_id=$1',
    [shopA]));
  const other=await scoped(otherCashier,tx=>tx.query(
    'SELECT count(*)::int AS n FROM commerce_held_carts WHERE shop_id=$1',
    [shopA]));
  assert.equal(own.rows[0].n,1);
  assert.equal(other.rows[0].n,1);
  const noProof=await db.scopedTx(shopA,tx=>tx.query(
    'SELECT count(*)::int AS n FROM commerce_held_carts'));
  assert.equal(noProof.rows[0].n,0);
  const forgedGuc=await db.scopedTx(shopA,async tx=>{
    await tx.query("SELECT set_config('app.actor_user_id',$1,true)",[cashierA]);
    await tx.query("SELECT set_config('app.actor_role','OWNER',true)");
    return tx.query('SELECT count(*)::int AS n FROM commerce_held_carts');
  });
  assert.equal(forgedGuc.rows[0].n,0);
  const ownerBoth=await scoped(shopOwner,tx=>tx.query(
    'SELECT count(*)::int AS n FROM commerce_held_carts WHERE shop_id=$1',[shopA]));
  assert.equal(ownerBoth.rows[0].n,2);
  check('same-shop cashier A/B SQL FORCE RLS and bearer-less actor-GUC spoof DENIED');
  stage='CAS_RACE';
  const candidates=await Promise.allSettled([
    update(cashier,draftId,1,editor('Device one')),
    update(cashier,draftId,1,editor('Device two'))
  ]);
  assert.equal(candidates.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(candidates.filter(x=>x.status==='rejected').length,1);
  assert.equal(candidates.find(x=>x.status==='rejected')?.reason?.code,'DRAFT_STALE_VERSION');
  const final=await read(cashier,draftId);
  assert.equal(final.revision,2);
  assert.ok(['Device one','Device two'].includes(final.editor.rows[0].description));
  check('actual two-connection revision compare-and-swap has one winner');
  stage='DISCARD_CREATE_RACE';
  const sameId=randomUUID(),sameBody=editor('Concurrent recovery fence');
  await create(cashier,sameId,sameBody);
  const raced=await Promise.allSettled([
    discard(cashier,sameId,1),
    create(cashier,sameId,sameBody)
  ]);
  assert.equal(raced[0].status,'fulfilled','discard must succeed');
  if(raced[1].status==='rejected')
    assert.equal(raced[1].reason.code,'DRAFT_ID_DISCARDED');
  else assert.equal(raced[1].value.replayed,true);
  await fails(read(cashier,sameId),'DRAFT_NOT_FOUND');
  await fails(create(cashier,sameId,sameBody),'DRAFT_ID_DISCARDED');
  check('actual PG18 concurrent discarded-versus-same-UUID replay cannot resurrect Hold');
  stage='QUOTA_RACE';
  const more=await Promise.allSettled(Array.from({length:5},(_,i)=>
    create(cashier,randomUUID(),editor('new '+i))));
  assert.equal(more.filter(x=>x.status==='fulfilled').length,4);
  assert.equal(more.find(x=>x.status==='rejected')?.reason?.code,'DRAFT_LIMIT_REACHED');
  assert.equal((await list(cashier)).length,5);
  check('concurrent create quota serializes and preserves limit five');
  stage='MEMBER_REVOKE';
  await owner.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',
    [shopA,cashierB]);
  await fails(create(otherCashier,randomUUID(),editor()),'FORBIDDEN');
  check('revoked cashier cannot write even with a stale authenticated actor object');

  stage='HTTP_INJECT_NATIVE_PG';
  const {default:Fastify}=await import('fastify');
  const {registerHeldCartRoutes}=await import('../src/commerce/held-cart-routes.js');
  const {HeldCartError}=repo;
  const app=Fastify();
  const {default:fastifyCookie}=await import('@fastify/cookie');
  await app.register(fastifyCookie);
  const authorizedActors=new Map([['qa-owner',shopOwner],['qa-cashier',cashier],
    ['qa-foreign',foreignOwner],['qa-revoked',otherCashier]]);
  registerHeldCartRoutes(app,{
    requireShop:async(request,requestedShop)=>{
      // Only the local Fastify.inject fixture supplies this identity.
      // This deliberately does NOT certify the real HTTP session/auth middleware.
      const actor=authorizedActors.get(request.headers['x-agent06-actor']);
      if(!actor||actor.shopId!==requestedShop)throw new HeldCartError(403,'FORBIDDEN');
      return actor;
    },
    requireActive:()=>{},
    enableG15ReconnectProducts:true, // isolated G15 read-only QA only, never app default
    runShopTx:(shop,fn)=>db.scopedTx(shop,fn)
  });
  const shopUrl='/api/shops/'+shopA+'/held-carts';
  const http=(method,url,actorName,body,bearerOverride)=>app.inject({method,url,
    headers:{'x-agent06-actor':actorName,'content-type':'application/json',
      cookie:'ozzyl_session='+(bearerOverride??bearer.get(authorizedActors.get(actorName)?.id)??'')},
    ...(body===undefined?{}:{payload:body})});
  try{
    const httpId=randomUUID(),httpBody=editor('HTTP Owner Draft');
    const post=await http('POST',shopUrl,'qa-owner',{id:httpId,editor:httpBody});
    assert.equal(post.statusCode,201,post.body);
    assert.equal(post.json().draft.financialState,'DRAFT_ONLY');
    assert.equal(post.json().draft.postingAllowed,false);
    assert.match(String(post.headers['cache-control']),/no-store/);
    const reconnect=await http('GET',shopUrl+'/reconnect-products?ids='+payload.rows[0].productId,'qa-cashier');
    assert.equal(reconnect.statusCode,200,reconnect.body);
    assert.equal(reconnect.json().products.length,1);
    assert.equal(reconnect.json().products[0].shopId,shopA);
    assert.equal(reconnect.json().products[0].unitPriceMinor,1000);
    assert.equal(reconnect.json().products[0].availableBaseUnits,5);
    assert.equal(reconnect.json().postingAllowed,false);
    const wrongReconnect=await http('GET',shopUrl+'/reconnect-products?ids='+payload.rows[0].productId,'qa-foreign');
    assert.equal(wrongReconnect.statusCode,403,wrongReconnect.body);
    const wrongTenantProduct=await http('GET','/api/shops/'+shopB+'/held-carts/reconnect-products?ids='+payload.rows[0].productId,'qa-foreign');
    assert.equal(wrongTenantProduct.statusCode,200,wrongTenantProduct.body);
    assert.equal(wrongTenantProduct.json().products.length,0);
    check('real PG18 G15 exact product lookup scoped to actor/shop, read only, cross-tenant isolated');
    const detail=await http('GET',shopUrl+'/'+httpId,'qa-owner');
    assert.equal(detail.statusCode,200,detail.body);
    const cashierDenied=await http('GET',shopUrl+'/'+httpId,'qa-cashier');
    assert.equal(cashierDenied.statusCode,404,cashierDenied.body);
    const foreignDenied=await http('GET','/api/shops/'+shopB+'/held-carts/'+httpId,'qa-foreign');
    assert.equal(foreignDenied.statusCode,404,foreignDenied.body);
    const forgedSession=await http('GET',shopUrl+'/'+httpId,'qa-foreign');
    assert.equal(forgedSession.statusCode,403,forgedSession.body);
    const revoked=await http('GET',shopUrl,'qa-revoked');
    assert.equal(revoked.statusCode,403,revoked.body);
    const updateResponse=await http('PUT',shopUrl+'/'+httpId,'qa-owner',
      {expectedRevision:1,editor:editor('HTTP Revision Two')});
    assert.equal(updateResponse.statusCode,200,updateResponse.body);
    assert.equal(updateResponse.json().draft.revision,2);
    const stale=await http('PUT',shopUrl+'/'+httpId,'qa-owner',
      {expectedRevision:1,editor:editor('HTTP Stale Device')});
    assert.equal(stale.statusCode,409,stale.body);
    assert.equal(stale.json().code,'DRAFT_STALE_VERSION');
    const rejectedInput=await http('POST',shopUrl,'qa-owner',
      {id:randomUUID(),editor:{...editor(),paidMinor:100000}});
    assert.equal(rejectedInput.statusCode,422,rejectedInput.body);
    const deleted=await http('DELETE',shopUrl+'/'+httpId,'qa-owner',
      {expectedRevision:2});
    assert.equal(deleted.statusCode,200,deleted.body);
    assert.equal(deleted.json().discarded,true);
    assert.equal((await http('GET',shopUrl+'/'+httpId,'qa-owner')).statusCode,404);
    const fenced=await http('POST',shopUrl,'qa-owner',{id:httpId,editor:httpBody});
    assert.equal(fenced.statusCode,409,fenced.body);
    assert.equal(fenced.json().code,'DRAFT_ID_DISCARDED');
    check('real PG18 discard audit terminal fence, same-ID replay denied');
    // Synthetic retention removes a row but leaves its append-only CREATED audit.
    // The retired id cannot be minted again even if a device clock is wrong.
    const retiredId=randomUUID(),retiredBody=editor('retired audit');
    assert.equal((await http('POST',shopUrl,'qa-owner',
      {id:retiredId,editor:retiredBody})).statusCode,201);
    await owner.query('DELETE FROM commerce_held_carts WHERE shop_id=$1 AND id=$2',
      [shopA,retiredId]);
    const retired=await http('POST',shopUrl,'qa-owner',
      {id:retiredId,editor:retiredBody});
    assert.equal(retired.statusCode,409,retired.body);
    assert.equal(retired.json().code,'DRAFT_ID_RETIRED');
    check('real PG18 prior CREATED audit fences retained expired/deleted UUID');
    check('real PG18 Fastify.inject CRUD, fake fixture actor, owner/cashier/tenant, stale CAS');
    stage='SAME_SHOP_ROLE_FENCING';
    const wrongBearer=await http('GET',shopUrl+'/'+draftId,'qa-cashier',undefined,bearer.get(cashierB));
    assert.equal(wrongBearer.statusCode,404);
    const spoofedOwner=await http('GET',shopUrl+'/'+draftId,'qa-owner',undefined,bearer.get(cashierB));
    assert.equal(spoofedOwner.statusCode,404);
    check('HTTP spoofed actor header cannot defeat DB bearer owner/cashier proof');
  
  }finally{
    await app.close();
  }
  stage='EXPIRY';
  // Mutating the retention clock is test-only. Production identity trigger is immutable.
  await owner.query('ALTER TABLE commerce_held_carts DISABLE TRIGGER commerce_held_carts_immutable_identity');
  await owner.query(
    "UPDATE commerce_held_carts SET created_at=now()-interval '8 days',expires_at=now()-interval '1 day' WHERE shop_id=$1 AND id=$2",
    [shopA,draftId]);
  // Own expired draft is distinguishable from a foreign-shop/membership-hidden draft.
  await fails(read(cashier,draftId),'DRAFT_EXPIRED');
  await fails(update(cashier,draftId,2,editor()),'DRAFT_EXPIRED');
  await fails(discard(shopOwner,draftId,2),'DRAFT_EXPIRED');
  check('expired draft cannot be read, updated or discarded');

  stage='EXPIRED_PII_PURGE';
  const {purgeExpiredHeldCartsForShop}=await import('../src/commerce/held-cart-expiry.js');
  const foreignDraft=randomUUID();
  await create(foreignOwner,foreignDraft,editor('Foreign expired PII'));
  await owner.query(
    "UPDATE commerce_held_carts SET created_at=now()-interval '8 days',expires_at=now()-interval '1 day' WHERE shop_id=$1 AND id=$2",
    [shopB,foreignDraft]);
  const ownExtraIds=[];
  for(let i=0;i<3;i++){
    const nextId=randomUUID();
    ownExtraIds.push(nextId);
    await create(shopOwner,nextId,editor('Synthetic expired PII '+i));
  }
  await owner.query(
    "UPDATE commerce_held_carts SET created_at=now()-interval '8 days',expires_at=now()-interval '1 day' WHERE shop_id=$1 AND id=ANY($2::uuid[])",
    [shopA,ownExtraIds]);
  await owner.query('ALTER TABLE commerce_held_carts ENABLE TRIGGER commerce_held_carts_immutable_identity');
  // Even though a backend role can pass an arbitrary shopId, FORCE RLS still
  // prevents the wrong scoped transaction from purging foreign-shop records.
  const wrongScope=await scoped(shopOwner,tx=>
    purgeExpiredHeldCartsForShop(tx,shopB,10));
  assert.equal(wrongScope.deleted,0);
  const twoWorkers=await Promise.all([
    scoped(shopOwner,tx=>purgeExpiredHeldCartsForShop(tx,shopA,2)),
    scoped(shopOwner,tx=>purgeExpiredHeldCartsForShop(tx,shopA,2))
  ]);
  assert.equal(twoWorkers.reduce((sum,v)=>sum+v.deleted,0),4);
  const remainingExpired=await scoped(shopOwner,tx=>tx.query(
    'SELECT id FROM commerce_held_carts WHERE expires_at<=clock_timestamp()'));
  assert.equal(remainingExpired.rowCount,0);
  const foreignCount=await scoped(foreignOwner,tx=>tx.query(
    'SELECT count(*)::int AS n FROM commerce_held_carts WHERE id=$1',[foreignDraft]));
  assert.equal(foreignCount.rows[0].n,1);
  const foreignPurge=await scoped(foreignOwner,tx=>
    purgeExpiredHeldCartsForShop(tx,shopB,20));
  assert.equal(foreignPurge.deleted,1);
  const stillActive=await list(cashier);
  assert.equal(stillActive.length,4,'unexpired Hold rows must survive PII cleanup');
  check('real PG bounded SKIP LOCKED retention cleanup, two workers, tenant isolation');

  stage='G10_PG18_TX_ORCHESTRATION';
  // This test uses synthetic EXISTING-WRITER ports with audit stand-ins:
  // certifies transaction rollback/replay, not actual refund/cash writer posting.
  const {executeAtomicExchangeInTx}=await import('../src/commerce/exchange-atomic-workflow.js');
  const oldInvoice=randomUUID(),oldLine=randomUUID(),newProduct=randomUUID();
  const returnEvent=randomUUID(),newInvoice=randomUUID();
  const g10Body={
    intent:{originalInvoiceId:oldInvoice,originalInvoiceLineId:oldLine,
      expectedReturnCreditBeforeMinor:'0',returnedQuantity:'2',
      replacementProductId:newProduct,replacementQuantity:'1',
      expectedReplacementUnitPriceMinor:6000,confirmed:true,
      reason:'Synthetic inspected exchange'},
    collectedNowMinor:'300',recordedManualRefundNowMinor:'0',
    returnRestockable:true,originalReturnInspected:true
  };
  const postAudit=(tx,action)=>
    tx.query('INSERT INTO audit_events(shop_id,user_id,action,target_id) VALUES($1,$2,$3,$4)',
      [shopA,ownerA,action,oldInvoice]);
  let refuseSettlement=true;
  const writerPorts={
    async readLockedEvidence(){
      return {requestShopId:shopA,originalShopId:shopA,originalInvoiceId:oldInvoice,
        originalInvoiceLineId:oldLine,originalStatus:'POSTED',originalPaidMinor:'10000',
        originalTotalMinor:'10000',originalCreditBeforeMinor:'0',originalRefundBeforeMinor:'0',
        originalUnitCode:'PCS',originalDeliveredBaseUnits:4,
        originalPreviouslyReturnedBaseUnits:0,originalReturnable:true,
        verifiedReturnedCreditMinor:'5000',replacementShopId:shopA,
        replacementProductId:newProduct,replacementActive:true,
        replacementUnitCode:'PCS',replacementUnitPriceMinor:6000,
        replacementStockTracked:true,replacementAvailableBaseUnits:4,
        originalInvoiceLocked:true,replacementStockLocked:true,
        taxEnabled:false,replacementCouponUnsupported:true};
    },
    async postOriginalReturn(tx){
      await postAudit(tx,'TEST_G10_RETURN_STAGE');
      return {returnEventId:returnEvent,originalInvoiceId:oldInvoice,creditMinor:'5000'};
    },
    async createReplacement(tx){
      await postAudit(tx,'TEST_G10_CHECKOUT_STAGE');
      return {replacementInvoiceId:newInvoice,replacementTotalMinor:'6000'};
    },
    async settleThroughExistingWriters(tx,_actor,plan){
      if(refuseSettlement)throw Error('SYNTHETIC_SETTLEMENT_ROLLBACK');
      await postAudit(tx,'TEST_G10_SETTLEMENT_STAGE');
      return {internalCreditAppliedMinor:plan.internalCreditMinor,
        collectedNowMinor:plan.request.collectedNowMinor,
        recordedManualRefundNowMinor:plan.request.recordedManualRefundNowMinor,
        collectionEventIds:[],refundEventIds:[]};
    }
  };
  const idemKey='agent06g10'+randomUUID().replace(/-/g,'');
  const oldFlag=process.env.OZZYL_G10_EXCHANGE_ENABLED;
  process.env.OZZYL_G10_EXCHANGE_ENABLED='true';
  const invoke=()=>db.scopedTx(shopA,tx=>
    executeAtomicExchangeInTx(tx,shopOwner,g10Body,idemKey,writerPorts));
  await assert.rejects(invoke(),/SYNTHETIC_SETTLEMENT_ROLLBACK/);
  const failed=await scoped(shopOwner,tx=>tx.query(
    "SELECT count(*)::int AS n FROM audit_events WHERE action LIKE 'TEST_G10_%'"));
  assert.equal(failed.rows[0].n,0);
  const failedKey=await scoped(shopOwner,tx=>tx.query(
    "SELECT count(*)::int AS n FROM idempotency_keys WHERE idem_key=$1",[idemKey]));
  assert.equal(failedKey.rows[0].n,0);
  console.log(JSON.stringify({kind:'AGENT06_G10_PG18',result:'PASS',
    check:'real PostgreSQL rollback of staged writer events and idempotency'}));
  refuseSettlement=false;
  const concurrent=await Promise.all([invoke(),invoke()]);
  assert.equal(concurrent.filter(x=>x.replayed===false).length,1);
  assert.equal(concurrent.filter(x=>x.replayed===true).length,1);
  assert.ok(concurrent.every(x=>x.remainingCollectionMinor==='700'));
  const finalStages=await scoped(shopOwner,tx=>tx.query(
    "SELECT count(*)::int AS n FROM audit_events WHERE action LIKE 'TEST_G10_%'"));
  assert.equal(finalStages.rows[0].n,3);
  const exactlyOne=await scoped(shopOwner,tx=>tx.query(
    "SELECT count(*)::int AS n FROM audit_events WHERE action='EXCHANGE_ATOMIC_POSTED'"));
  assert.equal(exactlyOne.rows[0].n,1);
  console.log(JSON.stringify({kind:'AGENT06_G10_PG18',result:'PASS',
    check:'two concurrent identical keys create one synthetic writer execution'}));
  if(oldFlag===undefined)delete process.env.OZZYL_G10_EXCHANGE_ENABLED;
  else process.env.OZZYL_G10_EXCHANGE_ENABLED=oldFlag;

  stage='FINANCIAL_ZERO';
  for(const table of ['invoices','invoice_payments','refund_records','stock_movements']){
    const r=await owner.query('SELECT count(*)::int AS rows FROM '+table);
    assert.equal(r.rows[0].rows,0,table+' should remain untouched');
  }
  check('canonical invoices, payments, refunds and stock movements remained empty');
  console.log(JSON.stringify({status:'AGENT06_G12_PG18_PASS',sourceSha:process.argv[3],
    checks:passed,migrations:output.ledgerEntries,productionDatabaseMutated:false}));
}catch(error){
  console.error(JSON.stringify({status:'AGENT06_G12_PG18_FAIL',stage,
    productionDatabaseMutated:false,checksPassed:passed,
    code:error?.code??null,message:String(error?.message??error).slice(0,1100)}));
  process.exitCode=1;
}finally{
  if(pool)await pool.end().catch(()=>undefined);
  if(owner)await owner.end().catch(()=>undefined);
  if(started){
    const label=cmd('docker',['inspect','--format','{{index .Config.Labels "ozzyl.qa"}}',container]);
    if(label.status===0&&label.stdout.trim()==='agent06-g12'){
      const removed=cmd('docker',['rm','-f',container]);
      if(removed.status!==0){console.error('AGENT06_DOCKER_CLEANUP_REQUIRED '+container);process.exitCode=1;}
    }else{console.error('AGENT06_DOCKER_LABEL_CHANGED_CLEANUP_REQUIRED '+container);process.exitCode=1;}
  }
}
