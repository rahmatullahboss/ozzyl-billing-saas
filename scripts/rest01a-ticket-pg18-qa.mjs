import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='rest01a-ticket-'+randomBytes(4).toString('hex'),db='rest01aticket';
const password=randomBytes(24).toString('hex'),appPassword=randomBytes(24).toString('hex'),controlPassword=randomBytes(24).toString('hex');
const d=args=>execFileSync('docker',args,{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim();
let started=false,client;
try{
 d(['run','--rm','-d','--pull=never','--name',tag,'--publish','127.0.0.1::5432',
  '-e','POSTGRES_DB='+db,'-e','POSTGRES_PASSWORD='+password,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(d(['port',tag,'5432/tcp']))?.[1];assert.ok(port);
 const ownerUrl='postgres://postgres:'+password+'@127.0.0.1:'+port+'/'+db;
 for(let i=0;i<90;i++){const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1000});try{await c.connect();client=c;break;}catch{await c.end().catch(()=>{});await sleep(200);}}
 assert.ok(client);
 await client.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
  DATABASE_URL:'postgres://ozzyl_app:'+appPassword+'@127.0.0.1:'+port+'/'+db,
  DATABASE_APP_PASSWORD:appPassword,DATABASE_APP_POOL_MAX:'2',
   AUTH_CONTROL_DATABASE_URL:'postgres://rest03_control:'+controlPassword+'@127.0.0.1:'+port+'/'+db,
   OZZYL_RESTAURANT_ENABLED:'true',OZZYL_RESTAURANT_BILL_LINK_ENABLED:'true'});
 const {migrate}=await import('../src/migrate.ts'),{MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 for(const m of ['301_restaurant_feature_setting.sql','302_restaurant_floor_table.sql','303_restaurant_ticket_scaffold.sql']) assert.ok(MIGRATION_FILES.includes(m));
 await migrate();
 await client.query("CREATE ROLE rest03_control LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '"+controlPassword+"'");
  await client.query('GRANT ozzyl_auth_control_writer TO rest03_control');
  const acl=(await client.query(`SELECT
    has_table_privilege('ozzyl_app','public.shop_restaurant_preferences','SELECT') AS app_select,
    has_table_privilege('rest03_control','public.shop_restaurant_preferences','SELECT') AS control_select,
    has_function_privilege('rest03_control','public.read_shop_restaurant_setting(uuid,text,uuid)','EXECUTE') AS controlled_reader`)).rows[0];
  assert.deepEqual(acl,{app_select:false,control_select:false,controlled_reader:true});
  const functionRights=(await client.query(`SELECT
    has_function_privilege('ozzyl_app','public.restaurant_scaffold_write_allowed_locked(uuid,text,uuid,boolean)','EXECUTE') AS app_exec,
    has_function_privilege('rest03_control','public.restaurant_scaffold_write_allowed_locked(uuid,text,uuid,boolean)','EXECUTE') AS control_exec`)).rows[0];
  assert.deepEqual(functionRights,{app_exec:true,control_exec:false});
  const linkPrivilege=(await client.query(`SELECT
    has_table_privilege('ozzyl_app','public.restaurant_ticket_bill_links','SELECT') AS can_read,
    has_table_privilege('ozzyl_app','public.restaurant_ticket_bill_links','INSERT') AS can_insert,
    has_table_privilege('ozzyl_app','public.restaurant_ticket_bill_links','UPDATE,DELETE') AS can_rewrite`)).rows[0];
  assert.deepEqual(linkPrivilege,{can_read:true,can_insert:true,can_rewrite:false});
  const receipts=(await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 assert.equal(receipts.length,MIGRATION_FILES.length);
 await migrate();
 assert.deepEqual((await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,receipts);
 console.log('REST01A_303_MIGRATE_REPLAY_PASS');

 const {pool}=await import('../src/db.ts');
 const {buildApp}=await import('../src/app.ts');
 const app=await buildApp();
 try{
  const shopA='44444444-4444-4444-8444-444444444444', shopB='55555555-5555-4555-8555-555555555555';
  const owner='11111111-1111-4111-8111-111111111111', cashier='22222222-2222-4222-8222-222222222222', outsider='33333333-3333-4333-8333-333333333333';
  const ownerTok='a'.repeat(64), cashierTok='b'.repeat(64), outTok='c'.repeat(64);
  const hashTok=s=>createHash('sha256').update(s).digest('hex');
  const floor='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', table='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const product='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  await client.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES
   ($1,'o@example.com','O','x',now()),($2,'c@example.com','C','x',now()),($3,'x@example.com','X','x',now())`,[owner,cashier,outsider]);
  await client.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES
   ($1,'s1','S1',$3,now()+interval '30 days'),($2,'s2','S2',$4,now()+interval '30 days')`,[shopA,shopB,owner,outsider]);
  await client.query(`INSERT INTO memberships(shop_id,user_id,role,active) VALUES
   ($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)`,[shopA,owner,cashier,shopB,outsider]);
  await client.query(`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '1 hour'),($3,$4,now()+interval '1 hour'),($5,$6,now()+interval '1 hour')`,[hashTok(ownerTok),owner,hashTok(cashierTok),cashier,hashTok(outTok),outsider]);
  await client.query('INSERT INTO shop_restaurant_preferences(shop_id,enabled,version,updated_by) VALUES ($1,true,1,$2),($3,true,1,$4)',[shopA,owner,shopB,outsider]);
  await client.query(`INSERT INTO catalog_products(id,shop_id,name,unit_price_minor,active) VALUES ($1,$2,'Tea',5000,true)`,[product,shopA]);
  await client.query(`INSERT INTO restaurant_floors(id,shop_id,name,sort_order,created_by,updated_by) VALUES ($1,$2,'Main',0,$3,$3)`,[floor,shopA,owner]);
  await client.query(`INSERT INTO restaurant_tables(id,shop_id,floor_id,name,seats,status,created_by,updated_by) VALUES ($1,$2,$3,'T1',4,'FREE',$4,$4)`,[table,shopA,floor,owner]);

  const h=(tok)=>({cookie:`ozzyl_session=${tok}`,'x-ozzyl-client':'1'});
  // REST03: shop settings and server flag are independent. These requests
  // must fail before any restaurant write, including for a valid Cashier.
  const restBase=`/api/shops/${shopA}/restaurant`;
  const falseFeature=process.env.OZZYL_RESTAURANT_ENABLED;
  process.env.OZZYL_RESTAURANT_ENABLED='false';
  const flagGet=await app.inject({method:'GET',url:restBase+'/tickets',headers:h(ownerTok)});
  assert.equal(flagGet.statusCode,503,flagGet.body);
  assert.equal(flagGet.json().code,'RESTAURANT_MODULE_DISABLED');
  const flagPost=await app.inject({method:'POST',url:restBase+'/tickets',headers:h(cashierTok),payload:{tableId:table}});
  assert.equal(flagPost.statusCode,503,flagPost.body);
  process.env.OZZYL_RESTAURANT_ENABLED=falseFeature;
  const disable=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant-setting`,headers:h(ownerTok),
    payload:{enabled:false,expectedVersion:1,requestKey:'rest03-disable-setting-v1'}});
  assert.equal(disable.statusCode,200,disable.body);
  assert.equal(disable.json().enabled,false);
  const noOptInGet=await app.inject({method:'GET',url:restBase+'/tickets',headers:h(cashierTok)});
  assert.equal(noOptInGet.statusCode,409,noOptInGet.body);
  assert.equal(noOptInGet.json().code,'RESTAURANT_SHOP_NOT_ENABLED');
  const noOptInPost=await app.inject({method:'POST',url:restBase+'/tickets',headers:h(ownerTok),payload:{tableId:table}});
  assert.equal(noOptInPost.statusCode,409,noOptInPost.body);
  const deniedCount=await client.query('SELECT count(*)::int n FROM restaurant_tickets WHERE shop_id=$1',[shopA]);
  assert.equal(deniedCount.rows[0].n,0);
  const cashierSetting=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant-setting`,headers:h(cashierTok),
    payload:{enabled:true,expectedVersion:2,requestKey:'rest03-cashier-setting-deny'}});
  assert.equal(cashierSetting.statusCode,403,cashierSetting.body);
  const enable=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant-setting`,headers:h(ownerTok),
    payload:{enabled:true,expectedVersion:2,requestKey:'rest03-enable-setting-v2'}});
  assert.equal(enable.statusCode,200,enable.body);
  assert.equal(enable.json().enabled,true);
  assert.equal(enable.json().version,3);
  // REST04 concurrency A: writer holds shared setting key until transaction COMMIT.
  // Owner OFF cannot complete ahead of a committed Restaurant mutation.
  const checkSql='SELECT public.restaurant_scaffold_write_allowed_locked($1::uuid,$2::text,$3::uuid,$4::boolean) AS allowed';
  const writer=await pool.connect();
  try{
    await writer.query('BEGIN');
    await writer.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    const admitted=await writer.query(checkSql,[cashier,hashTok(cashierTok),shopA,false]);
    assert.equal(admitted.rows[0].allowed,true);
    const mutation=await writer.query("UPDATE public.restaurant_tables SET status='OCCUPIED',version=version+1 WHERE shop_id=$1 AND id=$2 RETURNING version",[shopA,table]);
    assert.equal(Number(mutation.rows[0].version),2);
    let ownerOffFinished=false;
    const ownerOffPromise=Promise.resolve(app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant-setting`,headers:h(ownerTok),
      payload:{enabled:false,expectedVersion:3,requestKey:'rest04-disable-while-writing-v3'}})).then(r=>{ownerOffFinished=true;return r});
    await sleep(180);
    assert.equal(ownerOffFinished,false,'OWNER_DISABLE_OVERRAN_UNCOMMITTED_WRITE');
    assert.equal((await client.query('SELECT enabled FROM shop_restaurant_preferences WHERE shop_id=$1',[shopA])).rows[0].enabled,true);
    await writer.query('COMMIT');
    const ownerOff=await ownerOffPromise;
    assert.equal(ownerOff.statusCode,200,ownerOff.body);
    assert.equal(ownerOff.json().enabled,false);
    assert.equal(ownerOff.json().version,4);
    assert.equal(Number((await client.query('SELECT version FROM public.restaurant_tables WHERE shop_id=$1 AND id=$2',[shopA,table])).rows[0].version),2);
  }finally{await writer.query('ROLLBACK').catch(()=>{});writer.release();}
  assert.equal((await app.inject({method:'POST',url:restBase+'/tickets',headers:h(cashierTok),payload:{tableId:table}})).statusCode,409);
  const ownerOn4=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant-setting`,headers:h(ownerTok),
    payload:{enabled:true,expectedVersion:4,requestKey:'rest04-enable-after-write-v4'}});
  assert.equal(ownerOn4.statusCode,200,ownerOn4.body);
  assert.equal(ownerOn4.json().version,5);

  // REST04 concurrency B: Owner OFF already has the EXCLUSIVE key. A newly
  // arriving transaction must wait then recheck OFF, not accept a stale snapshot.
  const {authControlClient}=await import('../src/auth-control-db.ts');
  const control=await authControlClient(),waiting=await pool.connect();
  try{
    await control.query('BEGIN');
    const pendingOff=await control.query(
      'SELECT enabled,version FROM public.publish_shop_restaurant_setting($1::uuid,$2::text,$3::uuid,$4::text,$5::bigint,$6::boolean)',
      [owner,hashTok(ownerTok),shopA,'rest04-owner-first-disable-v5',5,false]
    );
    assert.equal(pendingOff.rows[0].enabled,false);
    await waiting.query('BEGIN');
    await waiting.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
    let waiterDone=false;
    const pendingWriteCheck=waiting.query(checkSql,[cashier,hashTok(cashierTok),shopA,false])
      .then(r=>{waiterDone=true;return r});
    await sleep(180);
    assert.equal(waiterDone,false,'WRITER_OVERRAN_OWNER_SETTING_LOCK');
    await control.query('COMMIT');
    const rejected=await pendingWriteCheck;
    assert.equal(rejected.rows[0].allowed,false,'STALE_RESTAURANT_SETTING_ACCEPTED');
    await waiting.query('ROLLBACK');
  }finally{
    await control.query('ROLLBACK').catch(()=>{});
    await waiting.query('ROLLBACK').catch(()=>{});
    control.release();waiting.release();
  }
  const ownerOn6=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant-setting`,headers:h(ownerTok),
    payload:{enabled:true,expectedVersion:6,requestKey:'rest04-enable-owner-first-v6'}});
  assert.equal(ownerOn6.statusCode,200,ownerOn6.body);
  assert.equal(ownerOn6.json().version,7);
  console.log('REST04_SHOP_SETTING_CONCURRENCY_WRITE_FIRST_AND_OWNER_FIRST_PASS');
  const noAuth=await app.inject({method:'GET',url:`/api/shops/${shopA}/restaurant/tickets`});
  assert.equal(noAuth.statusCode,401);
  const outsiderRes=await app.inject({method:'GET',url:`/api/shops/${shopA}/restaurant/tickets`,headers:h(outTok)});
  assert.equal(outsiderRes.statusCode,403);

  const create=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant/tickets`,headers:h(cashierTok),payload:{tableId:table,note:'dine in'}});
  assert.equal(create.statusCode,200);
  const ticket=create.json();
  assert.equal(ticket.status,'OPEN'); assert.equal(ticket.ticketNo,1);

  const addItem=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/items`,headers:h(cashierTok),payload:{productId:product,nameSnapshot:'Tea',qty:2}});
  assert.equal(addItem.statusCode,200);
  const item=addItem.json();
  assert.equal(item.qty,2);
  const offWithOpenTicket=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant-setting`,headers:h(ownerTok),
    payload:{enabled:false,expectedVersion:7,requestKey:'rest04-disable-open-ticket-v7'}});
  assert.equal(offWithOpenTicket.statusCode,200,offWithOpenTicket.body);
  const deniedWhenOff=[
    {method:'POST',url:restBase+'/tickets/'+ticket.id+'/items',payload:{nameSnapshot:'Blocked',qty:1}},
    {method:'PATCH',url:restBase+'/tickets/'+ticket.id+'/items/'+item.id,payload:{qty:4}},
    {method:'DELETE',url:restBase+'/tickets/'+ticket.id+'/items/'+item.id},
    {method:'POST',url:restBase+'/tickets/'+ticket.id+'/status',payload:{status:'READY'}},
    {method:'GET',url:restBase+'/tickets/'+ticket.id+'/kot'},
    {method:'GET',url:restBase+'/tickets/'+ticket.id+'/bill-handoff'}
  ];
  for(const probe of deniedWhenOff){
    const res=await app.inject({...probe,headers:h(cashierTok)});
    assert.equal(res.statusCode,409,probe.method+' '+probe.url+' '+res.body);
    assert.equal(res.json().code,'RESTAURANT_SHOP_NOT_ENABLED');
  }
  assert.equal((await client.query('SELECT qty FROM restaurant_ticket_items WHERE id=$1',[item.id])).rows[0].qty,2);
  const onAgain=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant-setting`,headers:h(ownerTok),
    payload:{enabled:true,expectedVersion:8,requestKey:'rest04-enable-open-ticket-v8'}});
  assert.equal(onAgain.statusCode,200,onAgain.body);
  const updItem=await app.inject({method:'PATCH',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/items/${item.id}`,headers:h(cashierTok),payload:{qty:3,note:'less sugar'}});
  assert.equal(updItem.statusCode,200);
  assert.equal(updItem.json().qty,3);
  assert.equal(updItem.json().note,'less sugar');

  const detail=await app.inject({method:'GET',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}`,headers:h(ownerTok)});
  assert.equal(detail.statusCode,200);
  const d=detail.json();
  assert.equal(d.items.length,1);
  assert.equal(d.ticket.tableName,'T1');
  assert.equal(d.ticket.floorName,'Main');

  // item void-safe endpoint: auth/tenant checks
  const voidNoAuth=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/items/${item.id}/void`,headers:{'x-ozzyl-client':'1'}});
  assert.equal(voidNoAuth.statusCode,401,voidNoAuth.body);
  const voidOutsider=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/items/${item.id}/void`,headers:h(outTok)});
  assert.equal(voidOutsider.statusCode,403,voidOutsider.body);
  const voidWrongShop=await app.inject({method:'POST',url:`/api/shops/${shopB}/restaurant/tickets/${ticket.id}/items/${item.id}/void`,headers:h(outTok)});
  assert.equal(voidWrongShop.statusCode,404,voidWrongShop.body);

  // create a second item to void (keeps first item for existing KOT/handoff assertions)
  const addItem2=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/items`,headers:h(cashierTok),payload:{nameSnapshot:'Water',qty:1}});
  assert.equal(addItem2.statusCode,200);
  const item2=addItem2.json();

  const voidOk=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/items/${item2.id}/void`,headers:h(cashierTok)});
  assert.equal(voidOk.statusCode,200,voidOk.body);
  assert.equal(voidOk.json().status,'VOIDED');
  assert.equal(voidOk.json().id,item2.id);

  // idempotent void-safe
  const voidAgain=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/items/${item2.id}/void`,headers:h(ownerTok)});
  assert.equal(voidAgain.statusCode,200,voidAgain.body);
  assert.equal(voidAgain.json().status,'VOIDED');

  // DELETE alias is also void-safe (soft void, no hard delete)
  const addItem3=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/items`,headers:h(cashierTok),payload:{nameSnapshot:'Juice',qty:1}});
  assert.equal(addItem3.statusCode,200);
  const item3=addItem3.json();
  const delAlias=await app.inject({method:'DELETE',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/items/${item3.id}`,headers:h(cashierTok)});
  assert.equal(delAlias.statusCode,200,delAlias.body);
  assert.equal(delAlias.json().status,'VOIDED');

  // voided items remain in detail but are marked VOIDED; active item unchanged
  const detailAfterVoid=await app.inject({method:'GET',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}`,headers:h(ownerTok)});
  assert.equal(detailAfterVoid.statusCode,200);
  const dav=detailAfterVoid.json();
  assert.equal(dav.items.length,3);
  assert.equal(dav.items.find((x)=>x.id===item.id).status,'OPEN');
  assert.equal(dav.items.find((x)=>x.id===item2.id).status,'VOIDED');
  assert.equal(dav.items.find((x)=>x.id===item3.id).status,'VOIDED');

  // missing item -> 404
  const voidMissing=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/items/99999999-9999-4999-8999-999999999999/void`,headers:h(ownerTok)});
  assert.equal(voidMissing.statusCode,404,voidMissing.body);

  const status=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/status`,headers:h(ownerTok),payload:{status:'SERVED'}});
  assert.equal(status.statusCode,200);
  assert.equal(status.json().status,'SERVED');

  // close then block add
  const cancel=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/status`,headers:h(ownerTok),payload:{status:'CANCELLED'}});
  assert.equal(cancel.statusCode,200);
  const blocked=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/items`,headers:h(cashierTok),payload:{nameSnapshot:'Late',qty:1}});
  assert.equal(blocked.statusCode,409);

  // void blocked on closed ticket
  const voidClosed=await app.inject({method:'POST',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/items/${item.id}/void`,headers:h(ownerTok)});
  assert.equal(voidClosed.statusCode,409,voidClosed.body);

  // tenant isolation
  const cross=await app.inject({method:'GET',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}`,headers:h(outTok)});
  assert.equal(cross.statusCode,403);

  const summary=await app.inject({method:'GET',url:`/api/shops/${shopA}/restaurant/summary`,headers:h(ownerTok)});
  assert.equal(summary.statusCode,200);
  const sb=summary.json();
  assert.ok(Array.isArray(sb.ticketsByStatus));
  assert.ok(Array.isArray(sb.openTicketsByTable));
  assert.equal(sb.openTicketsByTable[0].tableName,'T1');

  const openByTable=await app.inject({method:'GET',url:`/api/shops/${shopA}/restaurant/tables/${table}/open-tickets`,headers:h(ownerTok)});
  assert.equal(openByTable.statusCode,200);
  assert.equal(Array.isArray(openByTable.json()),true);
  assert.equal(openByTable.json().length,0);

  const kot=await app.inject({method:'GET',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/kot`,headers:h(cashierTok)});
  assert.equal(kot.statusCode,200);
  const kb=kot.json();
  assert.equal(kb.kind,'RESTAURANT_KOT_DRAFT');
  assert.equal(kb.postingAllowed,false);
  assert.equal(kb.table.name,'T1');
  assert.equal(kb.items.length,3);
  assert.equal(kb.items[0].name,'Tea');
  assert.equal(kb.items[0].status,'OPEN');
  assert.equal(kb.items[1].name,'Water');
  assert.equal(kb.items[1].status,'VOIDED');
  assert.equal(kb.items[2].name,'Juice');
  assert.equal(kb.items[2].status,'VOIDED');

  const handoff=await app.inject({method:'GET',url:`/api/shops/${shopA}/restaurant/tickets/${ticket.id}/bill-handoff`,headers:h(cashierTok)});
  assert.equal(handoff.statusCode,200);
  const hb=handoff.json();
  assert.equal(hb.kind,'RESTAURANT_BILL_HANDOFF_DRAFT');
  assert.equal(hb.postingAllowed,false);
  assert.equal(hb.canonicalCheckout,'/api/shops/:shopId/bills');
  assert.equal(hb.cartLines.length,1);
  assert.equal(hb.cartLines[0].qty,3);
  assert.equal(hb.cartLines[0].description,'Tea');
  assert.equal(hb.cartLines[0].quantity,'3');

  const fin=(await client.query(`SELECT (SELECT count(*)::int FROM invoices)+(SELECT count(*)::int FROM invoice_payments)+(SELECT count(*)::int FROM stock_movements) AS n`)).rows[0].n;
  assert.equal(Number(fin),0);
  // REST05: the Restaurant ticket is linked only by the EXISTING full-paid
  // /bills financial writer. All negative checks precede a positive commit.
  await client.query('UPDATE shops SET walk_in_full_paid_enabled=true WHERE id=$1',[shopA]);
  const newRest=await app.inject({method:'POST',url:restBase+'/tickets',headers:h(cashierTok),payload:{tableId:table}});
  assert.equal(newRest.statusCode,200,newRest.body);
  const linkedTicket=newRest.json();
  const tea=await app.inject({method:'POST',url:restBase+'/tickets/'+linkedTicket.id+'/items',
    headers:h(cashierTok),payload:{productId:product,nameSnapshot:'Tea',qty:2}});
  assert.equal(tea.statusCode,200,tea.body);
  const requestBill=await app.inject({method:'POST',url:restBase+'/tickets/'+linkedTicket.id+'/status',
    headers:h(cashierTok),payload:{status:'BILL_REQUESTED'}});
  assert.equal(requestBill.statusCode,200,requestBill.body);
  const ticketVersion=requestBill.json().version;
  const body={customer:null,lines:[{description:'Tea',quantity:'2',unitPriceMinor:5000,productId:product}],
    payments:[{method:'CASH',amountMinor:10000}],
    restaurantTicket:{ticketId:linkedTicket.id,expectedVersion:ticketVersion,confirmedPricing:true}};
  const billUrl='/api/shops/'+shopA+'/bills';
  const checkout=(payload,key='rest05-restaurant-bill-'+randomBytes(10).toString('hex'),shopId=shopA,who=cashierTok)=>
    app.inject({method:'POST',url:'/api/shops/'+shopId+'/bills',
      headers:{...h(who),'idempotency-key':key},payload});
  const invoices=()=>client.query('SELECT count(*)::int n FROM invoices WHERE shop_id=$1',[shopA]);
  const beforeLinked=(await invoices()).rows[0].n;
  let failBill=await checkout({...body,restaurantTicket:{...body.restaurantTicket,expectedVersion:ticketVersion-1}});
  assert.equal(failBill.statusCode,409,failBill.body);
  assert.equal(failBill.json().code,'RESTAURANT_TICKET_REVISION_STALE');
  failBill=await checkout({...body,lines:[{...body.lines[0],quantity:'1'}],payments:[{method:'CASH',amountMinor:5000}]});
  assert.equal(failBill.statusCode,409,failBill.body);
  assert.equal(failBill.json().code,'RESTAURANT_BILL_ITEMS_CHANGED');
  failBill=await checkout({...body,lines:[{...body.lines[0],unitPriceMinor:5500}],payments:[{method:'CASH',amountMinor:11000}]});
  assert.equal(failBill.statusCode,409,failBill.body);
  assert.equal(failBill.json().code,'RESTAURANT_CATALOG_PRICE_CHANGED');
  failBill=await checkout({...body,lines:[{...body.lines[0],saveToCatalog:true}]},undefined,shopA,ownerTok);
  assert.equal(failBill.statusCode,422,failBill.body);
  assert.equal(failBill.json().code,'INVALID_CATALOG_SAVE');
  failBill=await checkout(body,undefined,shopB,outTok);
  assert.equal(failBill.statusCode,404,failBill.body);
  assert.equal(failBill.json().code,'RESTAURANT_TICKET_NOT_FOUND');
  failBill=await checkout(body,undefined,shopA,outTok);
  assert.equal(failBill.statusCode,403,failBill.body);
  assert.equal((await invoices()).rows[0].n,beforeLinked,'DENIED_RESTAURANT_BILL_POSTED');
  const wrongAmount=await checkout({...body,payments:[{method:'CASH',amountMinor:9000}]});
  assert.equal(wrongAmount.statusCode,422,wrongAmount.body);
  assert.equal(wrongAmount.json().code,'PAYMENT_MISMATCH');
  assert.equal((await invoices()).rows[0].n,beforeLinked,'FAILED_PAYMENT_POSTED_INVOICE');
  assert.equal((await client.query('SELECT count(*)::int n FROM restaurant_ticket_bill_links WHERE shop_id=$1',[shopA])).rows[0].n,0);
  assert.equal((await client.query('SELECT status FROM restaurant_tickets WHERE shop_id=$1 AND id=$2',[shopA,linkedTicket.id])).rows[0].status,'BILL_REQUESTED');
  // Fault at the FINAL link step, after canonical invoice/payment writes:
  // PostgreSQL must roll back every financial event and the BILLED marker.
  await client.query("CREATE FUNCTION rest05_test_fail_link() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''REST05_FAULT_INJECTED''; END;'");
  await client.query("CREATE TRIGGER rest05_test_reject_link BEFORE INSERT ON restaurant_ticket_bill_links FOR EACH ROW EXECUTE FUNCTION rest05_test_fail_link()");
  try{
    const failedLink=await checkout(body);
    assert.notEqual(failedLink.statusCode,201,failedLink.body);
    assert.notEqual(failedLink.statusCode,200,failedLink.body);
    assert.equal((await invoices()).rows[0].n,beforeLinked,'LATE_LINK_FAILURE_POSTED_INVOICE');
    assert.equal((await client.query('SELECT count(*)::int n FROM invoice_payments WHERE shop_id=$1',[shopA])).rows[0].n,0);
    assert.equal((await client.query('SELECT status,version FROM restaurant_tickets WHERE shop_id=$1 AND id=$2',[shopA,linkedTicket.id])).rows[0].status,'BILL_REQUESTED');
    assert.equal((await client.query('SELECT count(*)::int n FROM restaurant_ticket_bill_links WHERE shop_id=$1',[shopA])).rows[0].n,0);
  }finally{
    await client.query('DROP TRIGGER rest05_test_reject_link ON restaurant_ticket_bill_links');
    await client.query('DROP FUNCTION rest05_test_fail_link()');
  }
  const key='rest05-canonical-positive-'+randomBytes(11).toString('hex');
  const success=await checkout(body,key);
  assert.equal(success.statusCode,201,success.body);
  const invoice=success.json();
  assert.equal(invoice.totalMinor,10000);
  const link=(await client.query('SELECT ticket_id,invoice_id,ticket_version,snapshot_sha256 FROM restaurant_ticket_bill_links WHERE shop_id=$1 AND ticket_id=$2',[shopA,linkedTicket.id])).rows;
  assert.equal(link.length,1);
  assert.equal(link[0].invoice_id,invoice.id);
  assert.equal(Number(link[0].ticket_version),ticketVersion);
  assert.match(link[0].snapshot_sha256,/^[a-f0-9]{64}$/);
  const ticketNow=(await client.query('SELECT status,version FROM restaurant_tickets WHERE shop_id=$1 AND id=$2',[shopA,linkedTicket.id])).rows[0];
  assert.equal(ticketNow.status,'BILLED');
  assert.equal(Number(ticketNow.version),ticketVersion+1);
  const pay=(await client.query('SELECT amount_minor FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2',[shopA,invoice.id])).rows;
  assert.equal(pay.length,1);assert.equal(Number(pay[0].amount_minor),10000);
  const lines=(await client.query('SELECT description,quantity,unit_price_minor FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',[shopA,invoice.id])).rows;
  assert.equal(lines.length,1);assert.equal(lines[0].description,'Tea');
  const replay=await checkout(body,key);
  assert.equal(replay.statusCode,200,replay.body);
  assert.equal(replay.json().id,invoice.id);
  const duplicate=await checkout(body,'rest05-fresh-key-'+randomBytes(12).toString('hex'));
  assert.equal(duplicate.statusCode,409,duplicate.body);
  assert.equal(duplicate.json().code,'RESTAURANT_TICKET_ALREADY_BILLED');
  const blockedItem=await app.inject({method:'POST',url:restBase+'/tickets/'+linkedTicket.id+'/items',headers:h(cashierTok),
    payload:{nameSnapshot:'No second dinner',qty:1}});
  assert.equal(blockedItem.statusCode,409,blockedItem.body);
  assert.equal((await invoices()).rows[0].n,beforeLinked+1);
  assert.equal((await client.query('SELECT count(*)::int n FROM restaurant_ticket_bill_links WHERE shop_id=$1',[shopA])).rows[0].n,1);
  // Independent idempotency keys racing for the SAME new ticket: only one
  // canonical invoice may win, enforced by the locked ticket and unique link.
  const concurrentTicket=(await app.inject({method:'POST',url:restBase+'/tickets',headers:h(cashierTok),payload:{tableId:table}})).json();
  assert.ok(concurrentTicket.id);
  const concurrentItem=await app.inject({method:'POST',url:restBase+'/tickets/'+concurrentTicket.id+'/items',headers:h(cashierTok),payload:{productId:product,nameSnapshot:'Tea',qty:1}});
  assert.equal(concurrentItem.statusCode,200,concurrentItem.body);
  const concurrentStatus=await app.inject({method:'POST',url:restBase+'/tickets/'+concurrentTicket.id+'/status',headers:h(cashierTok),payload:{status:'BILL_REQUESTED'}});
  assert.equal(concurrentStatus.statusCode,200,concurrentStatus.body);
  const concurrentBody={...body,lines:[{...body.lines[0],quantity:'1'}],payments:[{method:'CASH',amountMinor:5000}],restaurantTicket:{...body.restaurantTicket,ticketId:concurrentTicket.id,expectedVersion:concurrentStatus.json().version}};
  const candidates=await Promise.all([
    checkout(concurrentBody,'rest05-race-one-'+randomBytes(14).toString('hex')),
    checkout(concurrentBody,'rest05-race-two-'+randomBytes(14).toString('hex'))
  ]);
  assert.deepEqual(candidates.map(x=>x.statusCode).sort((a,b)=>a-b),[201,409],JSON.stringify(candidates.map(x=>x.body)));
  assert.equal(candidates.find(x=>x.statusCode===409).json().code,'RESTAURANT_TICKET_ALREADY_BILLED');
  assert.equal((await client.query('SELECT count(*)::int n FROM restaurant_ticket_bill_links WHERE shop_id=$1',[shopA])).rows[0].n,2);
  assert.equal((await invoices()).rows[0].n,beforeLinked+2);
  // Cashier may explicitly price a free-text menu item. The canonical bill
  // remains full-paid and records no fictional catalog or stock reference.
  const manualTicket=(await app.inject({method:'POST',url:restBase+'/tickets',headers:h(cashierTok),payload:{tableId:table}})).json();
  assert.ok(manualTicket.id);
  const manualItem=await app.inject({method:'POST',url:restBase+'/tickets/'+manualTicket.id+'/items',headers:h(cashierTok),payload:{nameSnapshot:'Fresh Soup',qty:1}});
  assert.equal(manualItem.statusCode,200,manualItem.body);
  const manualReady=await app.inject({method:'POST',url:restBase+'/tickets/'+manualTicket.id+'/status',headers:h(cashierTok),payload:{status:'BILL_REQUESTED'}});
  assert.equal(manualReady.statusCode,200,manualReady.body);
  const manualBody={customer:null,lines:[{description:'Fresh Soup',quantity:'1',unitPriceMinor:8000}],payments:[{method:'CASH',amountMinor:8000}],restaurantTicket:{ticketId:manualTicket.id,expectedVersion:manualReady.json().version,confirmedPricing:true}};
  const manualBill=await checkout(manualBody);
  assert.equal(manualBill.statusCode,201,manualBill.body);
  assert.equal((await client.query('SELECT product_id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',[shopA,manualBill.json().id])).rows[0].product_id,null);
  assert.equal((await invoices()).rows[0].n,beforeLinked+3);
  // REST06 Kitchen Queue, enabled only in this disposable PG18 fixture.
  process.env.OZZYL_RESTAURANT_KITCHEN_ENABLED='true';
  const aclKitchen=(await client.query(`SELECT
    has_table_privilege('ozzyl_app','public.restaurant_kitchen_dispatches','SELECT') AS can_read,
    has_table_privilege('ozzyl_app','public.restaurant_kitchen_dispatches','INSERT') AS can_insert,
    has_table_privilege('ozzyl_app','public.restaurant_kitchen_dispatches','UPDATE,DELETE') AS can_rewrite`)).rows[0];
  assert.deepEqual(aclKitchen,{can_read:true,can_insert:true,can_rewrite:false});
  const kitchenTicketResp=await app.inject({method:'POST',url:restBase+'/tickets',headers:h(cashierTok),payload:{tableId:table,note:'No nuts'}});
  assert.equal(kitchenTicketResp.statusCode,200,kitchenTicketResp.body);
  const kitchenTicket=kitchenTicketResp.json();
  const kitchenBase=restBase+'/tickets/'+kitchenTicket.id;
  const keyKitchen='rest06-kot-'+randomBytes(12).toString('hex');
  const noItems=await app.inject({method:'POST',url:kitchenBase+'/kitchen-dispatch',headers:h(cashierTok),payload:{expectedVersion:kitchenTicket.version,requestKey:keyKitchen}});
  assert.equal(noItems.statusCode,409,noItems.body);
  assert.equal(noItems.json().code,'KITCHEN_ITEMS_INVALID');
  const itemKitchen=await app.inject({method:'POST',url:kitchenBase+'/items',headers:h(cashierTok),payload:{nameSnapshot:'Noodles',qty:2,note:'Less salt'}});
  assert.equal(itemKitchen.statusCode,200,itemKitchen.body);
  const currentTicket=await app.inject({method:'GET',url:kitchenBase,headers:h(cashierTok)});
  const queueVersion=currentTicket.json().ticket.version;
  const directSent=await app.inject({method:'POST',url:kitchenBase+'/status',headers:h(cashierTok),payload:{status:'SENT_TO_KITCHEN'}});
  assert.equal(directSent.statusCode,409,directSent.body);
  assert.equal(directSent.json().code,'KITCHEN_DISPATCH_REQUIRED');
  const directReady=await app.inject({method:'POST',url:kitchenBase+'/status',headers:h(cashierTok),payload:{status:'READY'}});
  assert.equal(directReady.statusCode,409,directReady.body);
  assert.equal(directReady.json().code,'KITCHEN_INVALID_TICKET_TRANSITION');
  const staleQueue=await app.inject({method:'POST',url:kitchenBase+'/kitchen-dispatch',headers:h(cashierTok),payload:{expectedVersion:queueVersion-1,requestKey:keyKitchen}});
  assert.equal(staleQueue.statusCode,409,staleQueue.body);
  assert.equal(staleQueue.json().code,'KITCHEN_TICKET_VERSION_STALE');
  const accountSetting=(await app.inject({method:'GET',url:'/api/shops/'+shopA+'/restaurant-setting',headers:h(ownerTok)})).json();
  const offKitchen=await app.inject({method:'POST',url:'/api/shops/'+shopA+'/restaurant-setting',headers:h(ownerTok),
    payload:{enabled:false,expectedVersion:accountSetting.version,requestKey:'rest06-owner-off-'+randomBytes(9).toString('hex')}});
  assert.equal(offKitchen.statusCode,200,offKitchen.body);
  const disabledQueue=await app.inject({method:'POST',url:kitchenBase+'/kitchen-dispatch',headers:h(cashierTok),payload:{expectedVersion:queueVersion,requestKey:keyKitchen}});
  assert.equal(disabledQueue.statusCode,409,disabledQueue.body);
  const onKitchen=await app.inject({method:'POST',url:'/api/shops/'+shopA+'/restaurant-setting',headers:h(ownerTok),
    payload:{enabled:true,expectedVersion:offKitchen.json().version,requestKey:'rest06-owner-on-'+randomBytes(9).toString('hex')}});
  assert.equal(onKitchen.statusCode,200,onKitchen.body);
  const noAuthKitchen=await app.inject({method:'GET',url:restBase+'/kitchen-queue'});
  assert.equal(noAuthKitchen.statusCode,401,noAuthKitchen.body);
  const foreignKitchen=await app.inject({method:'POST',url:kitchenBase+'/kitchen-dispatch',headers:h(outTok),payload:{expectedVersion:queueVersion,requestKey:keyKitchen}});
  assert.equal(foreignKitchen.statusCode,403,foreignKitchen.body);
  const priorBillTotal=(await invoices()).rows[0].n;
  // Fault injected after the status/item changes but before Queue record insert;
  // all state must roll back and allow the original request key to be reused.
  await client.query("CREATE FUNCTION rest06_test_fail_queue() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''REST06_FAULT_INJECTED''; END;'");
  await client.query("CREATE TRIGGER rest06_test_reject_kot BEFORE INSERT ON restaurant_kitchen_dispatches FOR EACH ROW EXECUTE FUNCTION rest06_test_fail_queue()");
  try{
    const failedQueue=await app.inject({method:'POST',url:kitchenBase+'/kitchen-dispatch',headers:h(cashierTok),
      payload:{expectedVersion:queueVersion,requestKey:keyKitchen}});
    assert.ok(failedQueue.statusCode>=500,failedQueue.body);
    const unchanged=(await client.query('SELECT status,version FROM restaurant_tickets WHERE shop_id=$1 AND id=$2',[shopA,kitchenTicket.id])).rows[0];
    assert.equal(unchanged.status,'OPEN');
    assert.equal(Number(unchanged.version),queueVersion);
    assert.equal((await client.query('SELECT status FROM restaurant_ticket_items WHERE shop_id=$1 AND ticket_id=$2',[shopA,kitchenTicket.id])).rows[0].status,'OPEN');
    assert.equal((await client.query('SELECT count(*)::int n FROM restaurant_kitchen_dispatches WHERE shop_id=$1',[shopA])).rows[0].n,0);
    assert.equal((await invoices()).rows[0].n,priorBillTotal);
  }finally{
    await client.query('DROP TRIGGER rest06_test_reject_kot ON restaurant_kitchen_dispatches');
    await client.query('DROP FUNCTION rest06_test_fail_queue()');
  }
  const sends=await Promise.all([
   app.inject({method:'POST',url:kitchenBase+'/kitchen-dispatch',headers:h(cashierTok),
     payload:{expectedVersion:queueVersion,requestKey:keyKitchen}}),
   app.inject({method:'POST',url:kitchenBase+'/kitchen-dispatch',headers:h(ownerTok),
     payload:{expectedVersion:queueVersion,requestKey:'rest06-kot-second-'+randomBytes(12).toString('hex')}})
  ]);
  assert.deepEqual(sends.map(r=>r.statusCode).sort((a,b)=>a-b),[200,409],sends.map(r=>r.body).join('|'));
  const committed=sends.find(r=>r.statusCode===200).json();
  const snapshot=committed.snapshot;
  assert.equal(snapshot.kind,'RESTAURANT_KOT_QUEUED');
  assert.equal(snapshot.ticket.version,queueVersion);
  assert.equal(snapshot.ticket.note,'No nuts');
  assert.equal(snapshot.items.length,1);
  assert.equal(snapshot.items[0].name,'Noodles');
  assert.equal(snapshot.items[0].quantity,2);
  assert.equal(snapshot.items[0].note,'Less salt');
  assert.equal(committed.replayed,false);
  const replayKitchen=await app.inject({method:'POST',url:kitchenBase+'/kitchen-dispatch',
    headers:h(committed.requestKey===keyKitchen?cashierTok:ownerTok),
    payload:{expectedVersion:queueVersion,requestKey:committed.requestKey}});
  assert.equal(replayKitchen.statusCode,200,replayKitchen.body);
  assert.equal(replayKitchen.json().id,committed.id);
  assert.equal(replayKitchen.json().replayed,true);
  const afterDispatch=await app.inject({method:'GET',url:kitchenBase+'/kitchen-dispatch',headers:h(ownerTok)});
  assert.equal(afterDispatch.statusCode,200,afterDispatch.body);
  assert.equal(afterDispatch.json().snapshotSha256,committed.snapshotSha256);
  const queueView=await app.inject({method:'GET',url:restBase+'/kitchen-queue',headers:h(cashierTok)});
  assert.equal(queueView.statusCode,200,queueView.body);
  assert.equal(queueView.json().dispatches.length,1);
  assert.equal(queueView.json().dispatches[0].id,committed.id);
  const blockedKitchenItem=await app.inject({method:'POST',url:kitchenBase+'/items',headers:h(cashierTok),payload:{nameSnapshot:'Hidden Food',qty:1}});
  assert.equal(blockedKitchenItem.statusCode,409,blockedKitchenItem.body);
  const blockedKitchenEdit=await app.inject({method:'PATCH',url:kitchenBase+'/items/'+itemKitchen.json().id,headers:h(cashierTok),payload:{qty:9}});
  assert.equal(blockedKitchenEdit.statusCode,409,blockedKitchenEdit.body);
  const blockedKitchenVoid=await app.inject({method:'POST',url:kitchenBase+'/items/'+itemKitchen.json().id+'/void',headers:h(cashierTok),payload:{}});
  assert.equal(blockedKitchenVoid.statusCode,409,blockedKitchenVoid.body);
  const kitchenReady=await app.inject({method:'POST',url:kitchenBase+'/status',headers:h(cashierTok),payload:{status:'READY'}});
  assert.equal(kitchenReady.statusCode,200,kitchenReady.body);
  const servedKitchen=await app.inject({method:'POST',url:kitchenBase+'/status',headers:h(cashierTok),payload:{status:'SERVED'}});
  assert.equal(servedKitchen.statusCode,200,servedKitchen.body);
  const billedKitchen=await app.inject({method:'POST',url:kitchenBase+'/status',headers:h(cashierTok),payload:{status:'BILL_REQUESTED'}});
  assert.equal(billedKitchen.statusCode,200,billedKitchen.body);
  assert.equal((await invoices()).rows[0].n,priorBillTotal);
  const immutable=(await client.query('SELECT snapshot_json,snapshot_sha256 FROM restaurant_kitchen_dispatches WHERE shop_id=$1 AND ticket_id=$2',[shopA,kitchenTicket.id])).rows[0];
  assert.deepEqual(immutable.snapshot_json,snapshot);
  assert.equal(immutable.snapshot_sha256,committed.snapshotSha256);
  // REST07: exact ingredient recipe mapping is Owner-versioned, RLS-scoped,
  // read-only stock preview. No stock movement/COGS authority is granted.
  const restRecipe=restBase+'/recipes';
  const ingredientRice='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const ingredientSauce='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  await client.query(`INSERT INTO catalog_products(id,shop_id,name,unit_price_minor,active,track_stock,unit_code,stock_on_hand,reserved_pieces)
    VALUES ($1,$3,'Rice',100,true,true,'KG',5000,1000),
           ($2,$3,'Sauce',100,true,true,'L',2000,200)`,[ingredientRice,ingredientSauce,shopA]);
  const recipeTicket=(await app.inject({method:'POST',url:restBase+'/tickets',
   headers:h(cashierTok),payload:{tableId:table}})).json();
  assert.ok(recipeTicket.id);
  const recipeItem=await app.inject({method:'POST',url:restBase+'/tickets/'+recipeTicket.id+'/items',
   headers:h(cashierTok),payload:{productId:product,nameSnapshot:'Tea',qty:2}});
  assert.equal(recipeItem.statusCode,200,recipeItem.body);
  const existingStockMovements=(await client.query('SELECT count(*)::int n FROM stock_movements WHERE shop_id=$1',[shopA])).rows[0].n;
  const stockBefore=(await client.query('SELECT stock_on_hand::text,unit_code FROM catalog_products WHERE shop_id=$1 AND id=$2',
   [shopA,ingredientRice])).rows[0];
  process.env.OZZYL_RESTAURANT_RECIPE_ENABLED='false';
  const featureOff=await app.inject({method:'GET',url:restRecipe,headers:h(ownerTok)});
  assert.equal(featureOff.statusCode,503,featureOff.body);
  process.env.OZZYL_RESTAURANT_RECIPE_ENABLED='true';
  const noAuthRecipe=await app.inject({method:'GET',url:restRecipe});
  assert.equal(noAuthRecipe.statusCode,401,noAuthRecipe.body);
  const foreignRecipe=await app.inject({method:'GET',url:restRecipe,headers:h(outTok)});
  assert.equal(foreignRecipe.statusCode,403,foreignRecipe.body);
  const emptyPreview=await app.inject({method:'GET',url:restBase+'/tickets/'+recipeTicket.id+'/ingredient-preview',headers:h(cashierTok)});
  assert.equal(emptyPreview.statusCode,200,emptyPreview.body);
  assert.deepEqual(emptyPreview.json().missingMenuRecipes,['Tea']);
  const recipeInput={menuProductId:product,expectedRevision:0,components:[
   {ingredientProductId:ingredientRice,quantity:'0.250'},
   {ingredientProductId:ingredientSauce,quantity:'0.020'}]};
  const cashierReject=await app.inject({method:'POST',url:restRecipe,headers:h(cashierTok),payload:recipeInput});
  assert.equal(cashierReject.statusCode,403,cashierReject.body);
  const badSelf=await app.inject({method:'POST',url:restRecipe,headers:h(ownerTok),
   payload:{...recipeInput,components:[{ingredientProductId:product,quantity:'1'}]}});
  assert.equal(badSelf.statusCode,422,badSelf.body);
  const untracked=await app.inject({method:'POST',url:restRecipe,headers:h(ownerTok),
   payload:{...recipeInput,components:[{ingredientProductId:ingredientRice,quantity:'0.0005'}]}});
  assert.equal(untracked.statusCode,422,untracked.body);
  const r1=await app.inject({method:'POST',url:restRecipe,headers:h(ownerTok),payload:recipeInput});
  assert.equal(r1.statusCode,200,r1.body);
  assert.equal(r1.json().version,1);
  assert.equal(r1.json().revision,1);
  assert.equal(r1.json().components[0].baseUnitsPerPortion,'250');
  assert.equal(r1.json().components[1].baseUnitsPerPortion,'20');
  const r1sha=r1.json().snapshotSha256;
  const stale=await app.inject({method:'POST',url:restRecipe,headers:h(ownerTok),payload:recipeInput});
  assert.equal(stale.statusCode,409,stale.body);
  assert.equal(stale.json().code,'RECIPE_STALE_REVISION');
  const listRecipe=await app.inject({method:'GET',url:restRecipe,headers:h(cashierTok)});
  assert.equal(listRecipe.statusCode,200,listRecipe.body);
  assert.equal(listRecipe.json().recipes.length,1);
  assert.equal(listRecipe.json().recipes[0].snapshotSha256,r1sha);
  const recipeRead=await app.inject({method:'GET',url:restRecipe+'/'+product,headers:h(ownerTok)});
  assert.equal(recipeRead.statusCode,200,recipeRead.body);
  assert.equal(recipeRead.json().snapshotSha256,r1sha);
  const recipePreview=await app.inject({method:'GET',url:restBase+'/tickets/'+recipeTicket.id+'/ingredient-preview',headers:h(cashierTok)});
  assert.equal(recipePreview.statusCode,200,recipePreview.body);
  const preview=recipePreview.json();
  assert.equal(preview.advisoryOnly,true);
  assert.equal(preview.stockPostingEnabled,false);
  assert.deepEqual(preview.missingMenuRecipes,[]);
  assert.equal(preview.menuRecipeVersion[product],1);
  assert.equal(preview.ingredients.find(x=>x.productId===ingredientRice).requiredBaseUnits,'500');
  assert.equal(preview.ingredients.find(x=>x.productId===ingredientRice).availableBaseUnits,'4000');
  assert.equal(preview.ingredients.find(x=>x.productId===ingredientSauce).requiredBaseUnits,'40');
  const r2=await app.inject({method:'POST',url:restRecipe,headers:h(ownerTok),
   payload:{...recipeInput,expectedRevision:1,components:[
     {ingredientProductId:ingredientRice,quantity:'0.500'},
     {ingredientProductId:ingredientSauce,quantity:'0.020'}]}});
  assert.equal(r2.statusCode,200,r2.body);
  assert.equal(r2.json().version,2);
  assert.equal(r2.json().revision,2);
  const raceRecipes=await Promise.all([
    app.inject({method:'POST',url:restRecipe,headers:h(ownerTok),
     payload:{...recipeInput,expectedRevision:2,components:[{ingredientProductId:ingredientRice,quantity:'0.750'}]}}),
    app.inject({method:'POST',url:restRecipe,headers:h(ownerTok),
     payload:{...recipeInput,expectedRevision:2,components:[{ingredientProductId:ingredientRice,quantity:'0.800'}]}})
  ]);
  assert.deepEqual(raceRecipes.map(x=>x.statusCode).sort((a,b)=>a-b),[200,409],raceRecipes.map(x=>x.body).join('|'));
  const raceSuccess=raceRecipes.find(x=>x.statusCode===200).json();
  assert.equal(raceSuccess.version,3);
  assert.equal(raceSuccess.revision,3);
  assert.equal((await client.query('SELECT count(*)::int n FROM restaurant_recipe_versions WHERE shop_id=$1 AND menu_product_id=$2',
   [shopA,product])).rows[0].n,3,'CONCURRENT_RECIPE_VERSION_DUPLICATE');
  const immutableOld=(await client.query('SELECT snapshot_sha256 FROM restaurant_recipe_versions WHERE shop_id=$1 AND menu_product_id=$2 AND version=1',
   [shopA,product])).rows[0].snapshot_sha256;
  assert.equal(immutableOld,r1sha);
  const newPreview=await app.inject({method:'GET',url:restBase+'/tickets/'+recipeTicket.id+'/ingredient-preview',headers:h(cashierTok)});
  assert.equal(newPreview.statusCode,200,newPreview.body);
  assert.equal(newPreview.json().ingredients.find(x=>x.productId===ingredientRice).requiredBaseUnits,
   String(Number(raceSuccess.components[0].baseUnitsPerPortion)*2));
  assert.equal(newPreview.json().menuRecipeVersion[product],3);
  assert.deepEqual((await client.query('SELECT stock_on_hand::text,unit_code FROM catalog_products WHERE shop_id=$1 AND id=$2',
   [shopA,ingredientRice])).rows[0],stockBefore);
  assert.equal((await client.query('SELECT count(*)::int n FROM stock_movements WHERE shop_id=$1',
   [shopA])).rows[0].n,existingStockMovements,'RECIPE_PREVIEW_CREATED_STOCK_MOVEMENT');
  const scopeAcl=(await client.query(`SELECT
     has_table_privilege('ozzyl_app','restaurant_recipe_versions','UPDATE,DELETE') AS version_rewrite,
     has_table_privilege('ozzyl_app','restaurant_recipe_components','UPDATE,DELETE') AS component_rewrite,
     has_column_privilege('ozzyl_app','restaurant_recipe_current','recipe_version','UPDATE') AS can_publish`)).rows[0];
  assert.deepEqual(scopeAcl,{version_rewrite:false,component_rewrite:false,can_publish:true});
  // REST08: bind immutable published Recipe version to the *actual* KOT
  // in the same queued state transition. Never post ingredient stock/COGS.
  process.env.OZZYL_RESTAURANT_KOT_RECIPE_EVIDENCE_ENABLED='true';
  const capturedTicket=await app.inject({method:'GET',url:restBase+'/tickets/'+recipeTicket.id,
    headers:h(cashierTok)});
  const capturedVersion=capturedTicket.json().ticket.version;
  const claimKey='rest08-kot-claim-'+randomBytes(12).toString('hex');
  const capture=await app.inject({method:'POST',url:restBase+'/tickets/'+recipeTicket.id+'/kitchen-dispatch',
    headers:h(cashierTok),payload:{expectedVersion:capturedVersion,requestKey:claimKey}});
  assert.equal(capture.statusCode,200,capture.body);
  const proof=capture.json().snapshot.ingredientEvidence;
  assert.equal(proof?.plan.kind,'RESTAURANT_KOT_INGREDIENT_PLAN');
  assert.equal(proof.plan.version,1);
  assert.equal(proof.plan.complete,true);
  assert.equal(proof.plan.stockPosted,false);
  assert.equal(proof.plan.cogsPosted,false);
  assert.equal(proof.plan.locationVerified,false);
  assert.deepEqual(proof.plan.missingItems,[]);
  assert.equal(proof.plan.recipes.length,1);
  assert.equal(proof.plan.recipes[0].recipeVersion,3);
  assert.equal(proof.plan.recipes[0].recipeSha256,raceSuccess.snapshotSha256);
  assert.equal(proof.plan.ingredientTotals.find(x=>x.productId===ingredientRice).requiredBaseUnits,
    String(Number(raceSuccess.components[0].baseUnitsPerPortion)*2));
  const sameClaim=await app.inject({method:'POST',url:restBase+'/tickets/'+recipeTicket.id+'/kitchen-dispatch',
    headers:h(cashierTok),payload:{expectedVersion:capturedVersion,requestKey:claimKey}});
  assert.equal(sameClaim.statusCode,200,sameClaim.body);
  assert.equal(sameClaim.json().replayed,true);
  assert.deepEqual(sameClaim.json().snapshot.ingredientEvidence,proof);
  const nextRevision=await app.inject({method:'POST',url:restRecipe,headers:h(ownerTok),
   payload:{...recipeInput,expectedRevision:3,components:[{ingredientProductId:ingredientRice,quantity:'0.300'}]}});
  assert.equal(nextRevision.statusCode,200,nextRevision.body);
  assert.equal(nextRevision.json().version,4);
  const historic=await app.inject({method:'GET',url:restBase+'/tickets/'+recipeTicket.id+'/kitchen-dispatch',
    headers:h(ownerTok)});
  assert.equal(historic.statusCode,200,historic.body);
  assert.equal(historic.json().snapshot.ingredientEvidence.plan.recipes[0].recipeVersion,3);
  assert.deepEqual(historic.json().snapshot.ingredientEvidence,proof);
  // A menu without Recipe must remain marked explicitly as incomplete.
  const missingTicketResponse=await app.inject({method:'POST',url:restBase+'/tickets',
   headers:h(cashierTok),payload:{tableId:table}});
  assert.equal(missingTicketResponse.statusCode,200,missingTicketResponse.body);
  const missingTicketId=missingTicketResponse.json().id;
  const unlinkedItem=await app.inject({method:'POST',url:restBase+'/tickets/'+missingTicketId+'/items',
   headers:h(cashierTok),payload:{nameSnapshot:'Chef special',qty:1}});
  assert.equal(unlinkedItem.statusCode,200,unlinkedItem.body);
  const missingTicketVersion=(await app.inject({method:'GET',url:restBase+'/tickets/'+missingTicketId,
   headers:h(cashierTok)})).json().ticket.version;
  const missed=await app.inject({method:'POST',url:restBase+'/tickets/'+missingTicketId+'/kitchen-dispatch',
   headers:h(cashierTok),payload:{expectedVersion:missingTicketVersion,requestKey:'rest08-missing-'+randomBytes(12).toString('hex')}});
  assert.equal(missed.statusCode,200,missed.body);
  assert.equal(missed.json().snapshot.ingredientEvidence.plan.complete,false);
  assert.equal(missed.json().snapshot.ingredientEvidence.plan.missingItems[0].reason,'NO_CATALOG_LINK');
  assert.deepEqual(missed.json().snapshot.ingredientEvidence.plan.ingredientTotals,[]);
  // No Recipe stock writer is certified yet: linked /bills must fail
  // before any original Invoice/Payment/Stock mutation.
  for(const status of ['READY','SERVED','BILL_REQUESTED']){
    const moved=await app.inject({method:'POST',url:restBase+'/tickets/'+recipeTicket.id+'/status',
      headers:h(cashierTok),payload:{status}});
    assert.equal(moved.statusCode,200,moved.body);
  }
  const readyVersion=(await app.inject({method:'GET',url:restBase+'/tickets/'+recipeTicket.id,
    headers:h(cashierTok)})).json().ticket.version;
  const beforeBlockedInvoice=(await invoices()).rows[0].n;
  const blockedRecipeBill=await checkout({
   ...body,restaurantTicket:{ticketId:recipeTicket.id,expectedVersion:readyVersion,confirmedPricing:true}
  },'rest08-ingredient-block-'+randomBytes(12).toString('hex'));
  assert.equal(blockedRecipeBill.statusCode,409,blockedRecipeBill.body);
  assert.equal(blockedRecipeBill.json().code,'RESTAURANT_INGREDIENT_POSTING_NOT_READY');
  // Attempt to bypass Restaurant Ticket and send mapped menu directly via
  // the standard original /bills path must fail with the same safety error.
  const directBypass=await checkout({
   customer:null,lines:[{description:'Tea',quantity:'2',unitPriceMinor:5000,productId:product}],
   payments:[{method:'CASH',amountMinor:10000}]
  },'rest08-direct-bypass-'+randomBytes(12).toString('hex'));
  assert.equal(directBypass.statusCode,409,directBypass.body);
  assert.equal(directBypass.json().code,'RESTAURANT_INGREDIENT_POSTING_NOT_READY');
  assert.equal((await invoices()).rows[0].n,beforeBlockedInvoice);
  assert.equal((await client.query('SELECT count(*)::int n FROM stock_movements WHERE shop_id=$1',
    [shopA])).rows[0].n,existingStockMovements);
  // REST09A: Owner-only, read-only exact pinned KOT ingredient Location +
  // COGS-source readiness. NEVER interprets a quote as a movement or reserve.
  const kitchenLocations=restBase+'/ingredient-locations';
  process.env.OZZYL_RESTAURANT_INGREDIENT_READINESS_ENABLED='false';
  const notYetReleased=await app.inject({method:'GET',url:kitchenLocations,headers:h(ownerTok)});
  assert.equal(notYetReleased.statusCode,503,notYetReleased.body);
  assert.equal(notYetReleased.json().code,'RECIPE_READINESS_DISABLED');
  process.env.OZZYL_RESTAURANT_INGREDIENT_READINESS_ENABLED='true';
  const costPath=restBase+'/tickets/'+recipeTicket.id+'/ingredient-readiness';
  const missingCostPath=restBase+'/tickets/'+missingTicketId+'/ingredient-readiness';
  const g16Branch='6a111111-1111-4111-8111-111111111111';
  const g16Location='6b222222-2222-4222-8222-222222222222';
  const strangeLocation='6c333333-3333-4333-8333-333333333333';
  const quoteUrl=costPath+'?sourceLocationId='+g16Location;
  const unauthCost=await app.inject({method:'GET',url:quoteUrl});
  assert.equal(unauthCost.statusCode,401,unauthCost.body);
  const nonOwnerCost=await app.inject({method:'GET',url:quoteUrl,headers:h(cashierTok)});
  assert.equal(nonOwnerCost.statusCode,403,nonOwnerCost.body);
  assert.equal(nonOwnerCost.json().code,'RECIPE_COST_OWNER_ONLY');
  const foreignCost=await app.inject({method:'GET',url:quoteUrl,headers:h(outTok)});
  assert.equal(foreignCost.statusCode,403,foreignCost.body);
  const badParam=await app.inject({method:'GET',url:costPath+'?sourceLocationId=invalid',headers:h(ownerTok)});
  assert.equal(badParam.statusCode,422,badParam.body);
  const emptyLocationList=await app.inject({method:'GET',url:kitchenLocations,headers:h(ownerTok)});
  assert.equal(emptyLocationList.statusCode,200,emptyLocationList.body);
  assert.deepEqual(emptyLocationList.json().locations,[]);
  const priorKotQuote=await app.inject({method:'GET',
   url:restBase+'/tickets/'+kitchenTicket.id+'/ingredient-readiness?sourceLocationId='+g16Location,
   headers:h(ownerTok)});
  assert.equal(priorKotQuote.statusCode,409,priorKotQuote.body);
  assert.equal(priorKotQuote.json().code,'KOT_RECIPE_EVIDENCE_MISSING');
  await client.query('INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,$3,$4,$5)',
   [shopA,g16Branch,'B01','Kitchen Branch',owner]);
  await client.query('INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',
   [shopA,g16Location,g16Branch,'KITCHEN01','Kitchen Pantry','SALEABLE',owner]);
  await client.query(`INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base)
    VALUES($1,$2,$3,5000,1000),($1,$2,$4,2000,200)`,
   [shopA,g16Location,ingredientRice,ingredientSauce]);
  const listedCost=await app.inject({method:'GET',url:kitchenLocations,headers:h(ownerTok)});
  assert.equal(listedCost.statusCode,200,listedCost.body);
  assert.equal(listedCost.json().locations.length,1);
  assert.equal(listedCost.json().locations[0].id,g16Location);
  const ownerQuote=await app.inject({method:'GET',url:quoteUrl,headers:h(ownerTok)});
  assert.equal(ownerQuote.statusCode,200,ownerQuote.body);
  const cost=ownerQuote.json();
  assert.equal(cost.canPost,false);
  assert.equal(cost.verifiedStockPosted,false);
  assert.equal(cost.verifiedCogsPosted,false);
  assert.equal(cost.costIsProjectionOnly,true);
  assert.equal(cost.locationReservationMade,false);
  assert.equal(cost.kotIngredientEvidenceSha256,proof.sha256);
  assert.equal(cost.g16Mode,'LEGACY');
  assert.ok(cost.blockers.includes('G16_LOCATION_NOT_ACTIVE'),JSON.stringify(cost.blockers));
  assert.ok(cost.blockers.includes('CANONICAL_RECIPE_WRITER_NOT_IMPLEMENTED'));
  const riceQuote=cost.ingredients.find(x=>x.productId===ingredientRice);
  assert.equal(riceQuote.requiredBaseUnits,
    String(Number(raceSuccess.components[0].baseUnitsPerPortion)*2));
  assert.equal(riceQuote.locationAvailableBaseUnits,'4000');
  assert.equal(riceQuote.projectedWacCostMinor,null,'NO_GUESSED_COST_WITHOUT_SOURCE');
  assert.ok(riceQuote.reasons.includes('GLOBAL_STOCK_UNRECONCILED'),
    'Unclaimed global reserved stock must not be marked conserved');
  const missingCost=await app.inject({method:'GET',
   url:missingCostPath+'?sourceLocationId='+g16Location,headers:h(ownerTok)});
  assert.equal(missingCost.statusCode,200,missingCost.body);
  assert.equal(missingCost.json().recipeComplete,false);
  assert.equal(missingCost.json().ingredients.length,0);
  assert.ok(missingCost.json().blockers.includes('KOT_RECIPE_INCOMPLETE'));
  const otherLoc=await app.inject({method:'GET',
   url:costPath+'?sourceLocationId='+strangeLocation,headers:h(ownerTok)});
  assert.equal(otherLoc.statusCode,200,otherLoc.body);
  assert.ok(otherLoc.json().blockers.includes('LOCATION_NOT_SALEABLE'));
  assert.equal(otherLoc.json().canPost,false);
  assert.equal((await client.query('SELECT count(*)::int n FROM stock_movements WHERE shop_id=$1',
   [shopA])).rows[0].n,existingStockMovements);
  // With a genuine (fixture-only) original owner-approved COGS opening
  // source and reconciled location reservation, cost can be projected,
  // but STILL is never a posted WAC/COGS event.
  await client.query('UPDATE catalog_products SET reserved_pieces=0 WHERE shop_id=$1 AND id=ANY($2::uuid[])',
   [shopA,[ingredientRice,ingredientSauce]]);
  await client.query('UPDATE location_stock SET reserved_base=0 WHERE shop_id=$1 AND location_id=$2',
   [shopA,g16Location]);
  await client.query(`INSERT INTO cogs_opening_evidence
    (shop_id,product_id,physical_base,approved_asset_minor,evidence_reference,approved_by)
    VALUES ($1,$2,5000,10000,'REST09_APPROVED_ORIGINAL_RICE', $3)`,[shopA,ingredientRice,owner]);
  const afterCostEvidence=await app.inject({method:'GET',url:quoteUrl,headers:h(ownerTok)});
  assert.equal(afterCostEvidence.statusCode,200,afterCostEvidence.body);
  const costVerified=afterCostEvidence.json().ingredients.find(x=>x.productId===ingredientRice);
  assert.equal(costVerified.globalConservationVerified,true);
  assert.equal(costVerified.valuationSourceVerified,true);
  assert.equal(costVerified.locationSufficient,true);
  assert.equal(costVerified.projectedWacCostMinor,
    String((2n*10000n*BigInt(costVerified.requiredBaseUnits)+5000n)/(2n*5000n)));
  assert.equal(afterCostEvidence.json().canPost,false);
  assert.ok(afterCostEvidence.json().blockers.includes('CANONICAL_RECIPE_WRITER_NOT_IMPLEMENTED'));
  // A concurrent/unverified location balance destroys the useful quote,
  // even with valid original COGS provenance and an unchanged Recipe.
  await client.query('UPDATE location_stock SET physical_base=100 WHERE shop_id=$1 AND location_id=$2 AND product_id=$3',
   [shopA,g16Location,ingredientRice]);
  const shortage=await app.inject({method:'GET',url:quoteUrl,headers:h(ownerTok)});
  assert.equal(shortage.statusCode,200,shortage.body);
  const scarce=shortage.json().ingredients.find(x=>x.productId===ingredientRice);
  assert.equal(scarce.projectedWacCostMinor,null,'SHORTAGE_MUST_NOT_DISPLAY_SPENDABLE_COGS_QUOTE');
  assert.equal(scarce.locationSufficient,false);
  assert.ok(scarce.reasons.includes('INSUFFICIENT_LOCATION_STOCK'));
  assert.ok(scarce.reasons.includes('GLOBAL_STOCK_UNRECONCILED'));
  assert.equal(shortage.json().canPost,false);
  // Even if a source location is ACTIVE and the original COGS coverage
  // is known, there is STILL no authorized Recipe ingredient writer.
  // The application must not confuse "stock is available" with "posted".
  await client.query('UPDATE location_stock SET physical_base=5000 WHERE shop_id=$1 AND location_id=$2 AND product_id=$3',
   [shopA,g16Location,ingredientRice]);
  await client.query('INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest,approved_at,approved_by) VALUES($1,\'ACTIVE\',1,\'synthetic-readonly-rest09\',\'synthetic-source-digest\',now(),$2)',
   [shopA,owner]);
  process.env.OZZYL_G16_RUNTIME_ENABLED='true';
  const activeLocation=await app.inject({method:'GET',url:quoteUrl,headers:h(ownerTok)});
  assert.equal(activeLocation.statusCode,200,activeLocation.body);
  assert.equal(activeLocation.json().g16Mode,'ACTIVE');
  assert.equal(activeLocation.json().g16RuntimeEnabled,true);
  assert.equal(activeLocation.json().ingredients.find(x=>x.productId===ingredientRice).valuationSourceVerified,true);
  assert.equal(activeLocation.json().ingredients.find(x=>x.productId===ingredientRice).globalConservationVerified,true);
  assert.equal(activeLocation.json().canPost,false);
  assert.ok(activeLocation.json().blockers.includes('RECIPE_COMPONENT_UNIT_UNSUPPORTED'));
  assert.ok(activeLocation.json().blockers.includes('CANONICAL_RECIPE_WRITER_NOT_IMPLEMENTED'));
  delete process.env.OZZYL_G16_RUNTIME_ENABLED;
  console.log('REST09A_OWNER_KOT_LOCATION_COGS_PROJECTION_READONLY_TENANT_DENIAL_PASS');
  // Synthetic privileged corruption must be surfaced as evidence drift,
  // rather than returning fabricated ingredient certainty.
  await client.query(`UPDATE restaurant_kitchen_dispatches
    SET snapshot_json=jsonb_set(snapshot_json,'{ingredientEvidence,plan,complete}','false'::jsonb)
    WHERE shop_id=$1 AND ticket_id=$2`,[shopA,recipeTicket.id]);
  const corrupt=await app.inject({method:'GET',url:restBase+'/tickets/'+recipeTicket.id+'/kitchen-dispatch',
   headers:h(ownerTok)});
  assert.equal(corrupt.statusCode,409,corrupt.body);
  assert.equal(corrupt.json().code,'KOT_INGREDIENT_EVIDENCE_DRIFT');
  const tamperedReadiness=await app.inject({method:'GET',url:quoteUrl,headers:h(ownerTok)});
  assert.equal(tamperedReadiness.statusCode,409,tamperedReadiness.body);
  assert.equal(tamperedReadiness.json().code,'KOT_INGREDIENT_EVIDENCE_DRIFT');
  console.log('REST08_KOT_VERSION_PIN_REPLAY_MISSING_RECIPE_TAMPER_AND_BILL_FAIL_CLOSED_PASS');
  console.log('REST07_OWNER_VERSIONED_RECIPE_EXACT_BASE_UNITS_TENANT_REPLAY_PREVIEW_NO_STOCK_PASS');
  console.log('REST06_KITCHEN_QUEUE_SINGLE_SNAPSHOT_CONCURRENT_REPLAY_TENANT_STATUS_FREEZE_PASS');
  console.log('REST05_CANONICAL_BILL_SINGLE_WRITER_REPLAY_DUPLICATE_TENANT_PRICE_VERSION_PASS');
  console.log('REST01A_TICKET_AUTH_CRUD_TENANT_PASS');
  console.log('REST01A_TICKET_SUMMARY_PASS');
  console.log('REST01A_TICKET_OPEN_BY_TABLE_PASS');
  console.log('REST01A_TICKET_ITEM_UPDATE_PASS');
  console.log('REST01A_TICKET_ITEM_VOID_SAFE_PASS');
  console.log('REST01A_TICKET_KOT_READ_PASS');
  console.log('REST01A_TICKET_BILL_HANDOFF_PASS');
  console.log('REST01A_TICKET_NO_FINANCIAL_SIDE_EFFECTS_PASS');
  console.log('REST01A_TICKET_PG18_QA_PASS');
  await app.close();
  await pool.end();
 }catch(e){ try{await app.close();}catch{} try{await pool.end();}catch{} throw e; }
} finally {
 if(client) await client.end().catch(()=>{});
 if(started) try{execFileSync('docker',['rm','-f',tag],{stdio:'ignore'});}catch{}
}
