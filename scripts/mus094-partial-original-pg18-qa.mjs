import pg from 'pg';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
if(process.env.MUS_A00_PG18!=='1'||process.env.NODE_ENV==='production')
 throw Error('MUS094_PARTIAL_QA_DISABLED');
const uri=new URL(process.env.DATABASE_OWNER_URL??'');
if(uri.hostname!=='127.0.0.1'||uri.port!=='55520'||uri.pathname!=='/postgres'||
 uri.username!=='ozzyl_owner'||uri.password||uri.search||uri.hash)
 throw Error('MUS094_DISPOSABLE_ONLY');
const db=new pg.Client({connectionString:uri.toString()});
const rnd=()=>randomBytes(7).toString('hex');
const ok=(condition,msg)=>{if(!condition)throw Error('MUS094_FAIL '+msg)};
let groups=0;const pass=x=>{groups++;console.log('PASS '+x)};
async function negative(run,expect){
 await db.query('SAVEPOINT qa_bad');
 try{await run();throw Error('UNEXPECTED_SUCCESS_'+expect)}
 catch(e){
  if(String(e.message).startsWith('UNEXPECTED_SUCCESS_'))throw e;
  ok(String(e.message).includes(expect),'needed '+expect+' got '+String(e.message));
 }finally{await db.query('ROLLBACK TO SAVEPOINT qa_bad');await db.query('RELEASE SAVEPOINT qa_bad')}
}
async function stock(shop,product){
 return Number((await db.query('SELECT stock_on_hand FROM catalog_products WHERE shop_id=$1 AND id=$2',[shop,product])).rows[0].stock_on_hand);
}
try{
 await db.connect();await db.query('BEGIN');
 const uid=(await db.query(
  "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,'MUS094 QA','!',now()) RETURNING id",
  ['qa94-'+rnd()+'@example.invalid'])).rows[0].id;
 const shop=(await db.query(
  "INSERT INTO shops(slug,name,owner_user_id,active_until) VALUES($1,'QA94',$2,now()+interval '30 days') RETURNING id",
  ['qa94-'+rnd(),uid])).rows[0].id;
 await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shop,uid]);
 await db.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
 const product=(await db.query(
  "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,unit_code,track_stock,stock_on_hand) VALUES($1,'MUS094 Synthetic OTC',$2,1000,'PCS',true,0) RETURNING id",
  [shop,'QA94-'+rnd()])).rows[0].id;
 await db.query(
  'UPDATE pharmacy_global_authority SET approved=true,approved_by=$1,approved_at=now() WHERE singleton_id=1',[uid]);
 await db.query(
  `INSERT INTO pharmacy_product_controls
   (shop_id,product_id,legal_class,regulatory_reference,regulatory_verified_by,
    regulatory_verified_at,enabled,approved_by,approved_at)
   VALUES($1,$2,'OTC','SYNTHETIC-QA-LEGAL-ONLY',$3,now(),true,$3,now())`,
  [shop,product,uid]);
 await db.query(
  'INSERT INTO pharmacy_operator_approvals(shop_id,user_id,verified_by,active) VALUES($1,$2,$2,true)',[shop,uid]);
 async function batch(ref,expires,qty,before){
  const id=(await db.query(
   `INSERT INTO pharmacy_batches(shop_id,product_id,batch_number,expires_on,evidence_reference,created_by)
    VALUES($1,$2,$3,CURRENT_DATE+$4::integer,$5,$6) RETURNING id`,
   [shop,product,'LOT-'+ref,expires,'QA94-RECEIPT-'+ref+'-'+rnd(),uid])).rows[0].id;
  await db.query("SELECT set_config('app.pharmacy_receiving_batch',$1,true)",[id]);
  await db.query('UPDATE catalog_products SET stock_on_hand=$3 WHERE shop_id=$1 AND id=$2',[shop,product,before+qty]);
  await db.query(
   `INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason)
    VALUES($1,$2,$3,'IN',$4,$5,$6,'QA original batch receipt')`,
   [shop,product,uid,qty,before,before+qty]);
  await db.query("SELECT set_config('app.pharmacy_receiving_batch','',true)");
 }
 await batch('OLDER',60,12,0);
 await batch('NEWER',180,6,12);
 const invoice=(await db.query(
  `INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor,
    tracked_order,customer_name,customer_phone,handover_method,delivery_stage)
   VALUES($1,101,$2,'POSTED',18000,0,true,'QA Customer','01712345678','TAKE_NOW','FULFILLED') RETURNING id`,
  [shop,uid])).rows[0].id;
 const line=(await db.query(
   `INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,
      total_minor,product_id,requires_delivery,delivered_quantity)
    VALUES($1,$2,1,'MUS094 Synthetic OTC',18,1000,18000,$3,true,18) RETURNING id`,
   [shop,invoice,product])).rows[0].id;
 async function handover(sold,before){
  const ho=(await db.query(
   `INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id)
     VALUES($1,$2,CURRENT_DATE,$3) RETURNING id`,[shop,invoice,uid])).rows[0].id;
  const hl=(await db.query(
    `INSERT INTO invoice_handover_lines(shop_id,invoice_id,handover_id,invoice_line_id,quantity)
     VALUES($1,$2,$3,$4,$5) RETURNING id`,[shop,invoice,ho,line,sold])).rows[0].id;
  await db.query('UPDATE catalog_products SET stock_on_hand=$3 WHERE shop_id=$1 AND id=$2',
    [shop,product,before-sold]);
  const mv=(await db.query(
   `INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,
     before_pieces,after_pieces,reason,invoice_line_id,handover_line_id)
     VALUES($1,$2,$3,'SALE',$4,$5,$6,'QA delivered original OTC',$7,$8) RETURNING id`,
   [shop,product,uid,-sold,before,before-sold,line,hl])).rows[0].id;
  return mv;
 }
 const first=await handover(10,18),second=await handover(8,8);
 ok(await stock(shop,product)===0,'two handovers consumed 18 original pieces');
 pass('two_distinct_handover_saled_source_movements');
 async function partial(qty,originalSale,priceBefore){
  const ret=(await db.query(
   `INSERT INTO invoice_order_partial_returns
    (shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason)
    VALUES($1,$2,$3,$4,0,'QA physical returned from original handover')
     RETURNING id`,[shop,invoice,uid,qty*1000])).rows[0].id;
  await db.query(
   `INSERT INTO invoice_order_partial_return_lines
    (shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,
     unhanded_quantity,received_quantity,released_pieces,restocked_pieces,
     credit_minor,inspected,restockable)
    VALUES($1,$2,$3,$4,$5::numeric,0,$5::numeric,0,$5::bigint,$6,true,true)`,
   [shop,ret,invoice,line,qty,qty*1000]);
  await db.query('UPDATE catalog_products SET stock_on_hand=$3 WHERE shop_id=$1 AND id=$2',
   [shop,product,priceBefore+qty]);
  return (await db.query(
   `INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,
    before_pieces,after_pieces,reason,invoice_line_id,order_partial_return_id,
    pharmacy_original_sale_movement_id)
    VALUES($1,$2,$3,'RETURN',$4,$5,$6,'Inspected returned original lot',$7,$8,$9)
    RETURNING id`,
   [shop,product,uid,qty,priceBefore,priceBefore+qty,line,ret,originalSale])).rows[0].id;
 }
 const retA=await partial(4,first,0);
 const retB=await partial(6,second,4);
 const events=await db.query(
  `SELECT b.batch_number,e.pieces::int AS n,m.pharmacy_original_sale_movement_id AS origin
    FROM pharmacy_batch_events e
    JOIN pharmacy_batches b ON b.shop_id=e.shop_id AND b.id=e.batch_id
    JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id
    WHERE e.shop_id=$1 AND e.kind='QUARANTINE_RETURN' AND
      e.stock_movement_id=ANY($2::uuid[]) ORDER BY m.pharmacy_original_sale_movement_id,b.expires_on`,
   [shop,[retA,retB]]);
 const totals=new Map();
 for(const row of events.rows)totals.set(row.origin,(totals.get(row.origin)??0)+row.n);
 ok(totals.get(first)===4&&totals.get(second)===6,
  'return source cannot silently switch original handovers');
 pass('multiple_pharmacy_partial_returns_original_source_bound');
 await negative(()=>partial(7,first,10),'PHARMACY_RETURN_EXCEEDS_ORIGINAL_HANDOVER');
 ok(await stock(shop,product)===10,'failed beyond original-sale return rolls back');
 pass('over_return_same_source_blocked_atomically');
 const batches=await db.query(
  `SELECT batch_number,saleable_pieces::int AS saleable,quarantined_pieces::int AS held
    FROM pharmacy_batches WHERE shop_id=$1 AND product_id=$2 ORDER BY expires_on,id`,
  [shop,product]);
 // Handover A consumes 10 from old batch; B consumes 2 from old + 6 from new;
 // returning 4 of A and 6 of B restores 4+2 in old lot and 4 in new lot.
 ok(batches.rows[0].held===6&&batches.rows[1].held===4,
  'partial returns held in their exact original lot, NEVER auto-resold');
 ok(batches.rows[0].saleable===0&&batches.rows[1].saleable===0,'no saleable returned stock');
 pass('pharmacy_partial_returns_quarantine_original_lots');
 const conserved=batches.rows.reduce((n,b)=>n+b.saleable+b.held,0);
 ok(conserved===10&&await stock(shop,product)===10,'one physical stock ledger conserved');
 pass('exact_canonical_pharmacy_batch_conservation');
 const token=randomBytes(32).toString('base64url');
 await db.query(
   "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '40 minutes')",
   [createHash('sha256').update(token).digest('hex'),uid]);
 await db.query('COMMIT');
 const {buildApp}=await import('../src/app.js');
 const app=await buildApp();await app.ready();
 try{
   const response=await app.inject({method:'GET',
     url:'/api/shops/'+shop+'/pharmacy/orders/'+invoice+'/return-sources',
     headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'}});
   ok(response.statusCode===200,'return source HTTP '+response.statusCode+' '+response.body);
   const data=response.json();
   ok(data.invoiceId===invoice&&data.pharmacyLineIds.includes(line)&&
     data.sources.length===2,'authenticated original movement list completeness');
   const byId=new Map(data.sources.map(s=>[s.originalSaleMovementId,s]));
   ok(byId.get(first)?.remainingBase==='6'&&byId.get(second)?.remainingBase==='2',
     'remaining exact quantities include two independent partial returns');
   pass('authenticated_original_handover_source_picker_contract');
   const draft={scope:'PARTIAL_ITEMS',refundAmountMinor:0,
     items:[{invoiceLineId:line,quantity:'1',receivedQuantity:'1',
       inspected:true,restockable:true,originalSaleMovementId:first}]};
   const preview=await app.inject({method:'POST',
     url:'/api/shops/'+shop+'/orders/'+invoice+'/returns/preview',
     headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1'},
     payload:draft});
   ok(preview.statusCode===200,'authoritative partial quote '+preview.statusCode+' '+preview.body);
   const q=preview.json();
   ok(q.verified===true&&q.expectedCreditBeforeMinor===10000&&
      q.expectedCreditMinor===1000,'source-bound 1-tablet quote exact');
   const posted=await app.inject({method:'POST',
     url:'/api/shops/'+shop+'/orders/'+invoice+'/returns',
     headers:{cookie:'ozzyl_session='+token,'x-ozzyl-client':'1',
       'idempotency-key':randomUUID()},
     payload:{confirmed:true,scope:'PARTIAL_ITEMS',
       reason:'Inspected original delivered medicine returned',
       expectedCreditBeforeMinor:q.expectedCreditBeforeMinor,
       expectedCreditMinor:q.expectedCreditMinor,refundAmountMinor:0,
       items:draft.items}});
   ok(posted.statusCode===201,
      'real HTTP source-bound partial return '+posted.statusCode+' '+posted.body);
   const custody=await db.query(
     `SELECT m.pharmacy_original_sale_movement_id AS origin,
       COALESCE(SUM(e.pieces),0)::int AS held
      FROM stock_movements m
       JOIN pharmacy_batch_events e ON e.shop_id=m.shop_id AND e.stock_movement_id=m.id
      WHERE m.shop_id=$1 AND m.order_partial_return_id=$2
      GROUP BY m.id`,[shop,posted.json().returnId]);
   ok(custody.rows.length===1&&custody.rows[0].origin===first&&
      custody.rows[0].held===1,'return posted to exact source, not a newer lot');
   pass('actual_HTTP_partial_return_quote_post_original_source');
 }finally{await app.close();}
 console.log(JSON.stringify({status:'MUS094_PARTIAL_ORIGINAL_PG18_PASS',groups}));
}catch(e){console.error('MUS094_PARTIAL_ORIGINAL_PG18_FAIL',
 String(e.code||'ERROR'),String(e.message||e).slice(0,1600));process.exitCode=1;}
finally{await db.query('ROLLBACK').catch(()=>{});await db.end().catch(()=>{});}
