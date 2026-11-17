/**
 * MUS-03 native PG18/authenticated Fastify gate. Dedicated ephemeral QA only.
 * Test OPEN/REPACK/REVERSE/LOSS and actual legacy/selected checkout/void with one
 * physical stock balance and tenant RLS. Cannot run against production.
 */
import {randomBytes,createHash} from 'node:crypto';
import pg from 'pg';
if(process.env.MUS_A00_PG18!=='1'||process.env.NODE_ENV==='production')
  throw Error('MUS03_QA_NOT_ENABLED');
const own=new URL(process.env.DATABASE_OWNER_URL??'');
const app=new URL(process.env.DATABASE_URL??'');
for(const u of [own,app])
  if(u.hostname!=='127.0.0.1'||u.port!=='55499'||u.pathname!=='/postgres'||
     u.password||u.search||u.hash)throw Error('MUS03_DISPOSABLE_ONLY');
if(own.username!=='ozzyl_owner'||app.username!=='ozzyl_app')
  throw Error('MUS03_INVALID_ROLE');

const {buildApp}=await import('../src/app.js');
const owner=new pg.Client({connectionString:own.toString()});
let server;
let passed=0;
function ok(value,reason){if(!value)throw Error('MUS03_QA_FAIL '+reason);}
function pass(name){passed++;console.log('PASS '+name);}
const rand=()=>randomBytes(8).toString('hex');
async function newShop(label){
  const user=(await owner.query(
    "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,'!QA_ONLY!',now()) RETURNING id",
    ['mus03-'+label+'-'+rand()+'@example.invalid',label])).rows[0].id;
  const shop=(await owner.query(
    "INSERT INTO shops(slug,name,owner_user_id,active_until,walk_in_full_paid_enabled) VALUES($1,$2,$3,now()+interval '30 days',true) RETURNING id",
    ['mus03-'+label+'-'+rand(),label,user])).rows[0].id;
  await owner.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,user]);
  const token=randomBytes(32).toString('base64url');
  await owner.query(
    "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '40 minutes')",
    [createHash('sha256').update(token).digest('hex'),user]);
  return {shop,user,cookie:'ozzyl_session='+token};
}
async function req(method,path,cookie,payload,key){
  return server.inject({method,url:path,headers:{
    cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})
  },...(payload===undefined?{}:{payload})});
}
async function stock(shop,product){
  return (await owner.query(
    `SELECT p.stock_on_hand::int AS physical,p.reserved_pieces::int AS reserved,
      a.sealed_pack_count::int AS sealed,a.loose_base_units::int AS loose,
      a.revision::int AS revision
      FROM catalog_products p LEFT JOIN product_pack_allocations a
       ON a.shop_id=p.shop_id AND a.product_id=p.id
      WHERE p.shop_id=$1 AND p.id=$2`,[shop,product])).rows[0];
}
try{
  await owner.connect();
  const migration=await owner.query(
    "SELECT count(*)::int AS n FROM schema_migrations WHERE filename='089_physical_pack_allocations.sql'");
  ok(migration.rows[0].n===1,'089 registered');
  const valid=await owner.query(
    "SELECT bool_and(relrowsecurity AND relforcerowsecurity) AS forced FROM pg_class WHERE relname IN ('product_pack_allocations','product_pack_events','product_pack_sync_events')");
  ok(valid.rows[0].forced,'all tables FORCE RLS');
  server=await buildApp();await server.ready();
  const a=await newShop('main'),b=await newShop('other');
  const product=(await owner.query(
    "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand) VALUES($1,'MUS03 Soap',$2,1500,'PCS',true,60) RETURNING id",
    [a.shop,'MUS03-'+rand()])).rows[0].id;
  const units='/api/shops/'+a.shop+'/retail/products/'+product+'/selling-units';
  const box=await req('POST',units,a.cookie,{code:'BOX',label:'Box',
    baseUnitsPerUnit:'12',retailPriceMinor:'13000',
    wholesalePriceMinor:null,wholesaleMinQuantity:null,
    barcode:'MUS03BOX'+rand(),parentCode:'PCS',active:true});
  ok(box.statusCode===201,'box setup '+box.statusCode+' '+box.body);
  const boxId=box.json().unit.id;
  const path='/api/shops/'+a.shop+'/products/'+product+'/physical-packs';
  const empty=await req('GET',path,a.cookie);
  ok(empty.statusCode===200&&empty.json().allocation===null,'legacy stock unaffected');
  const foreign=await req('GET',path,b.cookie);
  ok(foreign.statusCode===403,'cross-tenant denied');
  pass('tenant_isolation_and_opt_in');
  const enabled=await req('PUT',path,a.cookie,{sellingUnitId:boxId,
    sealedPackCount:'4',reason:'Initial sealed allocation counting'});
  ok(enabled.statusCode===201,'setup '+enabled.statusCode+' '+enabled.body);
  let state=await stock(a.shop,product);
  ok(state.physical===60&&state.sealed===4&&state.loose===12,'setup exact 60 physical');
  const duplicateSetup=await req('PUT',path,a.cookie,{sellingUnitId:boxId,
    sealedPackCount:'5',reason:'Unsafe repeat setup must reject'});
  ok(duplicateSetup.statusCode===409,'setup immutable');
  pass('atomic_setup_and_duplicate_rejection');
  // An allocated sealed profile cannot change pack conversion behind stock or invoices.
  let changeDenied=false;
  try{
    await owner.query(
      'UPDATE product_selling_units SET base_units_per_unit=24 WHERE shop_id=$1 AND product_id=$2 AND id=$3',
      [a.shop,product,boxId]);
  }catch(error){changeDenied=error.code==='23514';}
  ok(changeDenied,'allocated pack factor must be pinned');
  let disableDenied=false;
  try{
    await owner.query('UPDATE catalog_products SET track_stock=false WHERE shop_id=$1 AND id=$2',
      [a.shop,product]);
  }catch(error){disableDenied=error.code==='23514';}
  ok(disableDenied,'cannot silently disable underlying tracked stock');
  pass('profile_factor_and_tracking_lock');


  const op=path+'/operations',k='MUS03-'+rand()+rand();
  const opened=await req('POST',op,a.cookie,{
    kind:'OPEN',packCount:'1',reason:'Opening one sealed box'},k);
  ok(opened.statusCode===201,'OPEN '+opened.statusCode+' '+opened.body);
  state=await stock(a.shop,product);
  ok(state.physical===60&&state.sealed===3&&state.loose===24,'OPEN conserved base');
  const replay=await req('POST',op,a.cookie,{
    kind:'OPEN',packCount:'1',reason:'Opening one sealed box'},k);
  ok(replay.statusCode===200&&replay.json().eventId===opened.json().eventId,'OPEN idempotent');
  state=await stock(a.shop,product);
  ok(state.physical===60&&state.sealed===3&&state.loose===24,'no duplicate open');
  const changed=await req('POST',op,a.cookie,{
    kind:'REPACK',packCount:'1',reason:'Changed replay rejected'},k);
  ok(changed.statusCode===409,'idempotency mutation rejected');
  const reversed=await req('POST',op,a.cookie,{
    kind:'REVERSE',packCount:'1',reason:'Reversing opened pack safely',
    originalEventId:opened.json().eventId},'MUS03-REVERSE-'+rand());
  ok(reversed.statusCode===201,'reverse '+reversed.statusCode+' '+reversed.body);
  state=await stock(a.shop,product);
  ok(state.physical===60&&state.sealed===4&&state.loose===12,'reverse conserved');
  pass('open_reverse_idempotency_no_duplicate');

  const saleKey='MUS03-SALE-'+rand()+rand(),bill='/api/shops/'+a.shop+'/bills';
  const sale={customer:null,lines:[{description:'MUS03 Soap',quantity:'1',
    unitPriceMinor:13000,productId:product,sellingUnitId:boxId},
    {description:'MUS03 Soap',quantity:'1',unitPriceMinor:1500,productId:product}],
    payments:[{method:'CASH',amountMinor:14500}]};
  const created=await req('POST',bill,a.cookie,sale,saleKey);
  ok(created.statusCode===201,'sale '+created.statusCode+' '+created.body);
  state=await stock(a.shop,product);
  ok(state.physical===47&&state.sealed===3&&state.loose===11,
    'sale 13 base consumes 12 loose+1 auto-open');
  const voided=await req('POST',bill+'/'+created.json().id+'/void',a.cookie,
    {reason:'Local disposable QA void'});
  ok(voided.statusCode===200,'void '+voided.statusCode+' '+voided.body);
  state=await stock(a.shop,product);
  ok(state.physical===60&&state.sealed===3&&state.loose===24,
    'void returns 13 physical as inspected loose; no synthetic sealed');
  pass('canonical_sale_and_void_follow_sealed_loose');

  const repacked=await req('POST',op,a.cookie,
    {kind:'REPACK',packCount:'1',reason:'Repacking one inspected box'},'MUS03-REPACK-'+rand());
  ok(repacked.statusCode===201,'REPACK '+repacked.statusCode+' '+repacked.body);
  state=await stock(a.shop,product);
  ok(state.physical===60&&state.sealed===4&&state.loose===12,'repack conserves');
  const damage=await req('POST',op,a.cookie,
    {kind:'DAMAGE_STOCK',packCount:'1',reason:'Inspected sealed box damaged'},
    'MUS03-DAMAGE-'+rand());
  ok(damage.statusCode===201,'DAMAGE '+damage.statusCode+' '+damage.body);
  state=await stock(a.shop,product);
  ok(state.physical===48&&state.sealed===3&&state.loose===12,
    'damaged box removes 12 physical through original OUT writer');
  const expired=await req('POST',op,a.cookie,
    {kind:'EXPIRE',packCount:'1',reason:'One sealed box expired safely'},
    'MUS03-EXPIRE-'+rand());
  ok(expired.statusCode===201,'EXPIRE '+expired.statusCode+' '+expired.body);
  state=await stock(a.shop,product);
  ok(state.physical===36&&state.sealed===2&&state.loose===12,
    'expired box removes 12 physical through canonical writer');
  const loss=(await owner.query(
    "SELECT count(*)::int AS n FROM stock_movements WHERE shop_id=$1 AND product_id=$2 AND kind='OUT'",
    [a.shop,product])).rows[0].n;
  ok(loss===2,'two immutable canonical OUT movements');
  pass('repack_damage_expire_single_stock_ledger');

  const malformed=await req('POST',op,a.cookie,
    {kind:'OPEN',packCount:'999999',reason:'Adversarial overdraw attempt'},
    'MUS03-OVERDRAW-'+rand());
  ok(malformed.statusCode>=400,'overdraw rejected');
  const final=await stock(a.shop,product);
  ok(final.physical===36&&final.sealed===2&&final.loose===12,'failed attempts no debit');
  const events=await req('GET',path+'/events',a.cookie);
  ok(events.statusCode===200&&events.json().events.length>=5&&
    events.json().automaticEvents.length>=4,'auditable manual and automatic events');
  pass('overdraw_rollback_and_event_visibility');
  console.log(JSON.stringify({status:'MUS03_PG18_PASS',checks:passed}));
}catch(error){
  console.error('MUS03_PG18_FAIL',String(error.code??'ERROR'),String(error.message??error).slice(0,1400));
  process.exitCode=1;
}finally{
  await server?.close().catch(()=>{});
  await owner.end().catch(()=>{});
}
