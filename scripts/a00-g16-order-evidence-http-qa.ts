/** Real original HTTP writes on the existing isolated combined candidate PG18. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
import {verifyOrderMutationReply,type OrderMutation} from '../web/tracked-order-mutation-evidence.js';
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 if(process.env[key])throw Error('EXISTING_TARGET_DENIED '+key);
if(process.env.NODE_ENV==='production'||process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
const port=process.env.G16_QA_PORT;
if(!port||!/^55\d{3}$/.test(port))throw Error('DISPOSABLE_PORT_REQUIRED');
const target='127.0.0.1:'+port+'/g16qa';
Object.assign(process.env,{NODE_ENV:'test',DATABASE_URL:'postgres://ozzyl_app@'+target,DATABASE_OWNER_URL:'postgres://postgres@'+target,
 G16_DATABASE_URL:'postgres://g16_writer@'+target,DATABASE_APP_PASSWORD:'qa',OZZYL_G16_RUNTIME_ENABLED:'true'});
const db=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:3});
const [shop,owner,branch,location,product]=Array.from({length:5},()=>randomUUID());
const token=randomUUID()+randomUUID();
let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
try{
 const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger,to_regclass('public.electronics_serial_pack_memberships') pack")).rows[0];
 assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.ledger,87);assert.ok(proof.pack);
 // Explicit synthetic initial stock provenance; not a claim of production opening certification.
 const tx=await db.connect();
 try{
  await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
  await tx.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Order QA','synthetic',now())",[owner,owner+'@example.invalid']);
  await tx.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Order QA',$3,now()+interval '30 days')",[shop,'orderqa-'+shop.slice(0,13),owner]);
  await tx.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,owner]);
  await tx.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),owner]);
  await tx.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'MAIN','Main branch',$3)",[shop,branch,owner]);
  await tx.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'SALE','Sale shelf','SALEABLE',$4)",[shop,location,branch,owner]);
  await tx.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Synthetic PCS',100,true,true,10,0)",[shop,product]);
  await tx.query("INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,10,0)",[shop,location,product]);
  await tx.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,10,10,0,0,0,$5)",[shop,location,product,randomUUID(),owner]);
  await tx.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'ACTIVE',1,'qa-opening','qa-opening')",[shop]);
  await tx.query('COMMIT');
 }catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
 const {buildApp}=await import('../src/app.js');app=await buildApp();const http=app;await http.ready();
 const today=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
 let seq=0;
 const send=(path:string,body?:object,key=randomUUID())=>http.inject({method:body?'POST':'GET',url:'/api/shops/'+shop+path,remoteAddress:'10.232.0.'+(++seq),headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1','idempotency-key':key},...(body?{payload:body}:{})});
 const ok=(r:{statusCode:number;body:string;json:()=>any})=>{assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();};
 const create=()=>send('/orders',{sourceLocationId:location,customer:{name:'Synthetic QA',phone:'01712345678'},
  lines:[{description:'Synthetic PCS',quantity:'2',unitPriceMinor:100,productId:product,requiresDelivery:true}],
  handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:[]}).then(ok);
 let order=await create();
 let id=order.order.invoiceId;
 async function mutate(kind:OrderMutation['kind'],body:object,segment:string){
  const key=randomUUID(),pending={kind,key,body,orderId:id};
  const before=order;
  const first=ok(await send('/orders/'+id+'/'+segment,body,key));
  verifyOrderMutationReply(shop,before,pending,first);
  const replay=ok(await send('/orders/'+id+'/'+segment,body,key));
  verifyOrderMutationReply(shop,before,pending,replay);
  assert.equal(first.newPaymentId,replay.newPaymentId);assert.equal(first.newHandoverId,replay.newHandoverId);
  order=first;
  console.log('A00_ORDER_EVIDENCE_PASS',kind,segment);
 }
 await mutate('payment',{amountMinor:50,method:'MANUAL_BANK',receivedOn:today,reference:'QA-1',branchId:branch},'payments');
 await mutate('handover',{items:[{invoiceLineId:order.order.lineItems[0].id,quantity:'1'}],handedOverOn:today,recipientName:'Synthetic QA',
   payment:{amountMinor:50,method:'MANUAL_BANK',receivedOn:today,branchId:branch}},'handovers');
 assert.equal(order.order.dueMinor,100);
 await mutate('handover',{items:[{invoiceLineId:order.order.lineItems[0].id,quantity:'1'}],handedOverOn:today,recipientName:'Synthetic QA'},'handovers');
 assert.equal(order.order.deliveryStage,'FULFILLED');
 order=await create();id=order.order.invoiceId;
 await mutate('ready',{},'ready');
 await mutate('cancel',{reason:'Synthetic unpaid cancellation'},'cancel');
 const evidence=(await db.query('SELECT stock_on_hand::int AS physical,reserved_pieces::int AS reserved FROM catalog_products WHERE shop_id=$1 AND id=$2',[shop,product])).rows[0];
 assert.deepEqual(evidence,{physical:8,reserved:0});
 console.log('A00_ORDER_EVIDENCE_5/5 PASS; real HTTP with combined candidate schemas');
}finally{if(app)await app.close();await db.end();}
