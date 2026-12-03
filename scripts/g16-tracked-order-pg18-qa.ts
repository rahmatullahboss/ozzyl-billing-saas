/** STOCK-02 disposable PG18 only, following scripts/g16-pg18-runtime-qa.ts. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg,{type PoolClient} from 'pg';
if(process.env.NODE_ENV==='production'||process.env.DATABASE_URL||
  process.env.DATABASE_OWNER_URL||process.env.G16_DATABASE_URL)
  throw Error('STOCK_02_PRODUCTION_DATABASE_DENIED');
const port=process.env.G16_QA_PORT??'55580';
if(!/^[0-9]{4,5}$/.test(port)||Number(port)<1024||Number(port)>65535)
  throw Error('STOCK_02_INVALID_QA_PORT');
const target='127.0.0.1:'+port+'/g16qa';
process.env.DATABASE_URL='postgres://ozzyl_app@'+target;
process.env.DATABASE_OWNER_URL='postgres://postgres@'+target;
process.env.DATABASE_APP_PASSWORD='qa';
process.env.NODE_ENV='test';
process.env.OZZYL_G16_RUNTIME_ENABLED='true';
let admin=new pg.Pool({connectionString:'postgres://postgres@'+target,max:6});
let app=new pg.Pool({connectionString:'postgres://ozzyl_app@'+target,max:8});
const {scopedG16Tx,endG16Pool}=await import('../src/branch/g16-db.js');
const {migrate}=await import('../src/migrate.js');
const {prepareG16NewOrderTx}=await import('../src/branch/g16-tracked-order.js');
const {reserveTrackedOrderStock,handoverTrackedOrderStock,releaseUnpaidUndeliveredOrderStock}=
  await import('../src/order-stock-engine.js');
const has=(code:string)=>(e:unknown)=>e instanceof Error&&e.message.includes(code);
let passes=0;
const pass=async(name:string,fn:()=>Promise<void>)=>{
  await fn();console.log('STOCK-02 PG18 PASS',++passes,name);
};
async function run<T>(pool:pg.Pool,shop:string,fn:(c:PoolClient)=>Promise<T>):Promise<T>{
  const c=await pool.connect();
  try{
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
    const v=await fn(c);
    await c.query('COMMIT');
    return v;
  }catch(e){await c.query('ROLLBACK').catch(()=>undefined);throw e;}
  finally{c.release();}
}
let shop='',other='',owner='',source='',branch='',epoch='';
let invoiceSeq=Math.floor(100000000+Math.random()*900000000); // isolated QA fixture, never production
const ctx=()=>({
  actorId:owner,actorRole:'OWNER' as const,sessionHash:'fixture-'+owner,
  issueBranchId:branch,authorityEpoch:epoch,sourceLocationId:source
});
async function seed(pieces:number,provenance=true){
  const id=randomUUID(),name='STOCK02 '+id.slice(0,8);
  await run(admin,shop,async c=>{
    // 232-compatible fixture: ACTIVE G16 forbids catalog_products insert with
    // stock_on_hand>0 (G16_ACTIVE_INITIAL_STOCK_REQUIRES_LOCATION). Demote
    // authority only within this seed tx, seed canonical opening provenance,
    // then restore ACTIVE. Business assertions under test remain on ACTIVE shop.
    const active=await c.query(
      "SELECT mode FROM g16_shop_authority WHERE shop_id=$1 AND mode='ACTIVE' FOR UPDATE",[shop]);
    if(active.rowCount)await c.query(
      "UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1 AND mode='ACTIVE'",[shop]);
    try{
      await c.query('INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,$3,100,true,true,$4,0)',[shop,id,name,pieces]);
      await c.query('INSERT INTO location_stock(shop_id,location_id,product_id,physical_base,reserved_base) VALUES($1,$2,$3,$4,0)',[shop,source,id,pieces]);
      if(provenance)await c.query("INSERT INTO location_stock_events(shop_id,location_id,product_id,source_kind,source_id,before_physical_base,delta_physical_base,after_physical_base,before_reserved_base,delta_reserved_base,after_reserved_base,actor_user_id) VALUES($1,$2,$3,'CUTOVER',$4,0,$5,$5,0,0,0,$6)",[shop,source,id,randomUUID(),pieces,owner]);
    }finally{
      if(active.rowCount)await c.query(
        "UPDATE g16_shop_authority SET mode='ACTIVE' WHERE shop_id=$1 AND mode='SHADOW'",[shop]);
    }
  });
  return {id,name};
}
async function create(p:{id:string;name:string},qty:number){
  return run(app,shop,async c=>{
    const prepared=await prepareG16NewOrderTx(c,shop,{id:owner,role:'OWNER'},'fixture-'+owner,source,0);
    assert.equal(prepared?.issueBranchId,branch);
    const inv=await c.query<{id:string}>("INSERT INTO invoices(shop_id,invoice_no,cashier_user_id,total_minor,paid_minor,tracked_order,issue_branch_id,delivery_stage) VALUES($1,$2,$3,$4,0,true,$5,'PENDING') RETURNING id",[shop,++invoiceSeq,owner,qty*100,branch]);
    const invoiceId=inv.rows[0].id;
    const line=await c.query<{id:string}>("INSERT INTO invoice_lines(shop_id,invoice_id,line_no,description,quantity,unit_price_minor,total_minor,product_id,requires_delivery,unit_code) VALUES($1,$2,1,$3,$4,100,$5,$6,true,'PCS') RETURNING id",[shop,invoiceId,p.name,qty,qty*100,p.id]);
    const lineId=line.rows[0].id;
    const reserved=await reserveTrackedOrderStock(c,shop,invoiceId,ctx());
    assert.equal(reserved.reservedByLine[0].pieces,qty);
    return {invoiceId,lineId};
  });
}
async function deliver(invoiceId:string,lineId:string,quantity:string){
  return run(app,shop,async c=>{
    const h=await c.query<{id:string}>('INSERT INTO invoice_handovers(shop_id,invoice_id,handed_over_on,actor_user_id,handover_branch_id) VALUES($1,$2,current_date,$3,$4) RETURNING id',[shop,invoiceId,owner,branch]);
    return handoverTrackedOrderStock(c,shop,invoiceId,h.rows[0].id,
      [{invoiceLineId:lineId,quantity}],owner,ctx());
  });
}
async function state(product:string){
  const r=await admin.query('SELECT p.stock_on_hand::int AS global,p.reserved_pieces::int AS reserved_global,COALESCE((SELECT SUM(physical_base) FROM location_stock l WHERE l.shop_id=p.shop_id AND l.product_id=p.id),0)::int AS physical,COALESCE((SELECT SUM(reserved_base) FROM location_stock l WHERE l.shop_id=p.shop_id AND l.product_id=p.id),0)::int AS reserved_local,COALESCE((SELECT SUM(reserved_base) FROM line_location_reservations r WHERE r.shop_id=p.shop_id AND r.product_id=p.id),0)::int AS reserved_claim,COALESCE((SELECT SUM(delta_pieces) FROM stock_movements m WHERE m.shop_id=p.shop_id AND m.product_id=p.id AND kind=$3),0)::int AS sold FROM catalog_products p WHERE p.shop_id=$1 AND p.id=$2',[shop,product,'SALE']);
  return r.rows[0];
}
try{
  await pass('PG18 localhost isolated fixture',async()=>{
    // 232 clean same-schema fixture: drop/recreate + 101-migrate + 232 manifest forward.
    // Business assertions below remain identical; only disposable fixture setup is adapted.
    await endG16Pool().catch(()=>undefined);
    await admin.end().catch(()=>undefined);
    await app.end().catch(()=>undefined);
    const boot=new pg.Pool({connectionString:'postgres://postgres@127.0.0.1:'+port+'/postgres',max:1});
    try{
      await boot.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='g16qa' AND pid<>pg_backend_pid()");
      await boot.query('DROP DATABASE IF EXISTS g16qa');
      await boot.query('CREATE DATABASE g16qa');
    } finally { await boot.end(); }
    admin=new pg.Pool({connectionString:'postgres://postgres@'+target,max:6});
    app=new pg.Pool({connectionString:'postgres://ozzyl_app@'+target,max:8});
    await admin.query(`DO $$ BEGIN
      CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS;
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
    await migrate();
    // Apply 232 review manifest forward so schema matches 232 same-schema target.
    {
      const manifest=JSON.parse(await readFile(new URL('../docs/coordination/tasks/A00-G11-OWNER-232-REVIEW-MANIFEST-20261129.json',import.meta.url),'utf8'));
      const c=await admin.connect();
      try{
        for(const entry of manifest.forward){
          const file=String(entry.sourcePath||'').replace(/^\/+/, '');
          if(!file) continue;
          const fsql=await readFile(new URL('../'+file, import.meta.url),'utf8');
          try{ await c.query(fsql); }catch(e:any){
            const msg=String(e?.message||e);
            await c.query('ROLLBACK').catch(()=>undefined);
            if(!/already exists|duplicate|does not exist|ALREADY_EXISTS/i.test(msg)) throw e;
          }
        }
      } finally { c.release(); }
    }
    // Minimal G16 fixture: two shops, owner, branches, MAIN-SALE/OTHER-SALE locations, ACTIVE authority.
    const q=await admin.query('SELECT current_database() AS db,version() AS version');
    assert.equal(q.rows[0].db,'g16qa');assert.match(q.rows[0].version,/PostgreSQL 18/);
    shop=randomUUID(); other=randomUUID(); owner=randomUUID();
    const otherOwner=randomUUID(); branch=randomUUID(); const otherBranch=randomUUID();
    source=randomUUID(); const otherLocation=randomUUID();
    epoch='1';
    const c=await admin.connect();
    try{
      await c.query('BEGIN');
      await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
      for(const [id,email] of [[owner,owner+'@example.invalid'],[otherOwner,otherOwner+'@example.invalid']] as [string,string][])
        await c.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'STOCK02 QA','synthetic',now())",[id,email]);
      for(const [sid,slug,name,oid] of [[shop,'stock02-'+shop.slice(0,12),'STOCK02',owner],[other,'stock02o-'+other.slice(0,11),'STOCK02 Other',otherOwner]] as [string,string,string,string][])
        await c.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",[sid,slug,name,oid]);
      await c.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($3,$4,'OWNER',true)",[shop,owner,other,otherOwner]);
      await c.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day'),($3,$4,now()+interval '1 day')",['fixture-'+owner,owner,'fixture-'+otherOwner,otherOwner]);
      for(const [sid,bid,code,name,oid] of [[shop,branch,'MAIN','Main',owner],[shop,otherBranch,'OTHER','Other',owner],[other,randomUUID(),'MAIN','Other Main',otherOwner]] as [string,string,string,string,string][])
        await c.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,$3,$4,$5)",[sid,bid,code,name,oid]);
      for(const [sid,lid,bid,code,name,kind] of [[shop,source,branch,'MAIN-SALE','Main Sale','SALEABLE'],[shop,otherLocation,otherBranch,'OTHER-SALE','Other Sale','SALEABLE']] as [string,string,string,string,string,string][])
        await c.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)",[sid,lid,bid,code,name,kind,owner]);
      // Insert authority as SHADOW so fixture can seed original shift row, then activate.
      await c.query("INSERT INTO g16_shop_authority(shop_id,mode,epoch,source_watermark,count_digest) VALUES($1,'SHADOW',1,'qa','qa'),($2,'SHADOW',1,'qa','qa')",[shop,other]);
      await c.query(`INSERT INTO cash_shifts(shop_id,cashier_user_id,opened_by,opening_float_minor,status,branch_id)
        VALUES($1,$2,$2,0,'OPEN',$3)`,[shop,owner,otherBranch]);
      await c.query("UPDATE g16_shop_authority SET mode='ACTIVE' WHERE shop_id=ANY($1::uuid[])",[[shop,other]]);
      await c.query('COMMIT');
    }catch(e){ await c.query('ROLLBACK').catch(()=>undefined); throw e; }
    finally{ c.release(); }
  });
  await pass('install restricted unnumbered SQL only on disposable DB',async()=>{
    const sql=await readFile(new URL('../sql/candidates/g16_tracked_order_UNNUMBERED.sql',import.meta.url),'utf8');
    await run(admin,shop,c=>c.query(sql));
    const g=await admin.query("SELECT has_table_privilege('ozzyl_app','location_stock','UPDATE') AS direct,has_function_privilege('ozzyl_app','public.g16_apply_original_tracked_order_line(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)','EXECUTE') AS function");
    assert.deepEqual(g.rows[0],{direct:false,function:true});
  });
  await pass('missing opening provenance rejects entire original order',async()=>{
    const p=await seed(5,false);
    await assert.rejects(create(p,2),has('G16_ORDER_OPENING_PROVENANCE_MISSING'));
    assert.deepEqual(Object.values(await state(p.id)),[5,0,5,0,0,0]);
  });
  const p=await seed(12);
  let order='',line='';
  await pass('reserve original 10 PCS without selling or money posting',async()=>{
    const r=await create(p,10);order=r.invoiceId;line=r.lineId;
    assert.deepEqual(Object.values(await state(p.id)),[12,10,12,10,10,0]);
    const l=await admin.query('SELECT source_location_id,reserved_pieces::int AS claim FROM invoice_lines WHERE id=$1',[line]);
    assert.deepEqual([l.rows[0].source_location_id,l.rows[0].claim],[source,10]);
  });
  await pass('over-reservation rolls invoice and claim back together',async()=>{
    await assert.rejects(create(p,3),has('G16_ORDER_SOURCE_INSUFFICIENT'));
    assert.deepEqual(Object.values(await state(p.id)),[12,10,12,10,10,0]);
  });
  await pass('partial physical handover preserves global/location conservation',async()=>{
    const h=await deliver(order,line,'4');
    assert.equal(h.items[0].stockPieces,4);
    assert.deepEqual(Object.values(await state(p.id)),[8,6,8,6,6,-4]);
    const m=await admin.query('SELECT location_id,delta_pieces::int AS delta FROM stock_movements WHERE shop_id=$1 AND handover_line_id=$2',[shop,h.items[0].handoverLineId]);
    assert.deepEqual([m.rows[0].location_id,m.rows[0].delta],[source,-4]);
  });
  await pass('concurrent competing handovers commit exactly one when overbooked',async()=>{
    const results=await Promise.allSettled([deliver(order,line,'4'),deliver(order,line,'4')]);
    assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(results.filter(x=>x.status==='rejected').length,1);
    assert.deepEqual(Object.values(await state(p.id)),[4,2,4,2,2,-8]);
  });
  await pass('full handover cannot create a second stock decrement',async()=>{
    await deliver(order,line,'2');
    await assert.rejects(deliver(order,line,'1'),has('G16_ORDER_RESERVATION_CUSTODY_MISMATCH'));
    assert.deepEqual(Object.values(await state(p.id)),[2,0,2,0,0,-10]);
  });
  const p2=await seed(8);
  await pass('unpaid original cancellation releases reservation only, never physical',async()=>{
    const r=await create(p2,5);
    await run(app,shop,async c=>{
      const released=await releaseUnpaidUndeliveredOrderStock(c,shop,r.invoiceId,ctx());
      assert.equal(released.releasedByProduct[0].pieces,5);
      await c.query("UPDATE invoices SET status='VOIDED',delivery_stage='CANCELLED',voided_at=now(),voided_by=$3,void_reason='STOCK02 synthetic cancellation',void_branch_id=$4 WHERE shop_id=$1 AND id=$2",[shop,r.invoiceId,owner,branch]);
    });
    assert.deepEqual(Object.values(await state(p2.id)),[8,0,8,0,0,0]);
    await assert.rejects(run(app,shop,c=>releaseUnpaidUndeliveredOrderStock(c,shop,r.invoiceId,ctx())),has('G16_ORDER_RELEASE_SOURCE_UNPROVEN'));
  });
  await pass('revoked session and foreign shop denied original stock writes',async()=>{
    await assert.rejects(run(app,shop,c=>prepareG16NewOrderTx(c,shop,{id:owner,role:'OWNER'},'missing-session-token-abc000',source,0)),has('G16_SESSION_REVOKED'));
    await assert.rejects(run(app,other,c=>c.query("SELECT public.g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,$7,$8::bigint,'RELEASE',NULL,NULL)",[shop,order,line,source,owner,'fixture-'+owner,'OWNER',epoch])),has('G16_ORDER_PRINCIPAL_DENIED'));
  });
  await pass('two-branch source mismatch is denied without stock mutation',async()=>{
    const otherLocation=(await admin.query(
      "SELECT id FROM inventory_locations WHERE shop_id=$1 AND code='OTHER-SALE' AND active=true",
      [shop])).rows[0].id as string;
    const branchProduct=await seed(3);
    const o=await create(branchProduct,2);
    await assert.rejects(run(app,shop,c=>c.query(
      "SELECT public.g16_apply_original_tracked_order_line($1,$2,$3,$4,$5,$6,$7,$8::bigint,'RELEASE',NULL,NULL)",
      [shop,o.invoiceId,o.lineId,otherLocation,owner,'fixture-'+owner,'OWNER',epoch])),
      has('G16_ORDER_SOURCE_LOCATION_INVALID'));
    assert.deepEqual(Object.values(await state(branchProduct.id)),[3,2,3,2,2,0]);
  });
  await pass('concurrent cancellation vs handover has exactly one stock winner',async()=>{
    const conflictProduct=await seed(3);
    const o=await create(conflictProduct,3);
    const outcomes=await Promise.allSettled([
      run(app,shop,async c=>{
        await releaseUnpaidUndeliveredOrderStock(c,shop,o.invoiceId,ctx());
        await c.query("UPDATE invoices SET status='VOIDED',delivery_stage='CANCELLED',voided_at=now(),voided_by=$3,void_reason='STOCK02 concurrent release',void_branch_id=$4 WHERE shop_id=$1 AND id=$2",[shop,o.invoiceId,owner,branch]);
      }),
      deliver(o.invoiceId,o.lineId,'3')
    ]);
    assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(outcomes.filter(x=>x.status==='rejected').length,1);
    const s=await state(conflictProduct.id);
    assert.equal(s.global,s.physical);
    assert.equal(s.reserved_global,0);
    assert.equal(s.reserved_claim,0);
    assert.equal(s.reserved_local,0);
    assert.ok(s.global===0||s.global===3);
  });
  await pass('real authenticated Fastify paid/credit order, replay, handover and cross-branch collection',async()=>{
    const p=await seed(6);
    const token=randomUUID()+randomUUID();
    const {createHash}=await import('node:crypto');
    await run(admin,shop,async c=>{
      await c.query('UPDATE users SET email_verified_at=now() WHERE id=$1',[owner]);
      await c.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),owner]);
    });
    const {buildApp}=await import('../src/app.js');
    const fastify=await buildApp();
    const headers=(key:string)=>({cookie:'ozzyl_session='+token,
      'x-ozzyl-client':'1','idempotency-key':key});
    const api=(path:string,body:object,key:string)=>fastify.inject({
      method:'POST',url:'/api/shops/'+shop+path,headers:headers(key),payload:body
    });
    try{
      await fastify.ready();
      const body={sourceLocationId:source,customer:{
        name:'STOCK02 HTTP QA',phone:'01712345678'
      },lines:[{description:p.name,quantity:'4',unitPriceMinor:100,productId:p.id,
        requiresDelivery:true}],handoverMethod:'PICKUP_LATER' as const,
        expectedDeliveryOn:'2026-12-01',initialPayments:[]};
      const idem=randomUUID().replaceAll('-','');
      const created=await api('/orders',body,idem);
      assert.equal(created.statusCode,201,'POST original order: '+created.body);
      const result=created.json(),invoiceId=result.order.invoiceId;
      const lineId=result.order.lineItems[0].id;
      assert.equal(result.order.lineItems[0].reservedPieces,4);
      const replay=await api('/orders',body,idem);
      assert.equal(replay.statusCode,200,'Idempotent replay: '+replay.body);
      assert.equal(replay.json().order.invoiceId,invoiceId);
      const changed=await api('/orders',{...body,sourceLocationId:randomUUID()},idem);
      assert.equal(changed.statusCode,409,'Location drift cannot replay');
      const noSource=await api('/orders',{...body,sourceLocationId:undefined},
        randomUUID().replaceAll('-',''));
      assert.notEqual(noSource.statusCode,201,'ACTIVE must not infer source location');
      const payment=await api('/orders/'+invoiceId+'/payments',{
        amountMinor:100,method:'CASH',receivedOn:'2026-11-19'
      },randomUUID().replaceAll('-',''));
      assert.equal(payment.statusCode,422,'Unattributed cash must be denied: '+payment.body);
      const handed=await api('/orders/'+invoiceId+'/handovers',{
        items:[{invoiceLineId:lineId,quantity:'2'}],handedOverOn:'2026-11-19'
      },randomUUID().replaceAll('-',''));
      assert.equal(handed.statusCode,200,'Original partial handover: '+handed.body);
      const last=await api('/orders/'+invoiceId+'/handovers',{
        items:[{invoiceLineId:lineId,quantity:'2'}],handedOverOn:'2026-11-19'
      },randomUUID().replaceAll('-',''));
      assert.equal(last.statusCode,200,'Original final handover: '+last.body);
      assert.deepEqual(Object.values(await state(p.id)),[2,0,2,0,0,-4]);
      const returnAttempt=await api('/orders/'+invoiceId+'/returns',{
        reason:'Synthetic unapproved return',requestedRefundMinor:0
      },randomUUID().replaceAll('-',''));
      assert.notEqual(returnAttempt.statusCode,200,'Uncertified active return must fail closed');
      const next=await seed(2);
      const cancelBody={...body,lines:[{...body.lines[0],
        description:next.name,productId:next.id,quantity:'2'}]};
      const pending=await api('/orders',cancelBody,randomUUID().replaceAll('-',''));
      assert.equal(pending.statusCode,201,'Original cancel setup: '+pending.body);
      const canceled=await api('/orders/'+pending.json().order.invoiceId+'/cancel',{
        reason:'STOCK-02 exact original reservation release'
      },randomUUID().replaceAll('-',''));
      assert.equal(canceled.statusCode,200,'Original cancellation: '+canceled.body);
      assert.deepEqual(Object.values(await state(next.id)),[2,0,2,0,0,0]);
      const paidProduct=await seed(5);
      const otherBranch=(await admin.query("SELECT branch_id FROM inventory_locations WHERE shop_id=$1 AND code='OTHER-SALE'",[shop])).rows[0].branch_id;
      const paidBody={...body,lines:[{...body.lines[0],description:paidProduct.name,productId:paidProduct.id,quantity:'4'}],initialPayments:[{amountMinor:100,method:'MANUAL_BANK',receivedOn:'2026-11-19',branchId:branch}]};
      const payKey=randomUUID().replaceAll('-','');
      const paid=await api('/orders',paidBody,payKey);
      assert.equal(paid.statusCode,201,'Paid advance checkout: '+paid.body);
      const paidOrder=paid.json().order;
      assert.equal(paidOrder.receivedMinor,100);assert.equal(paidOrder.dueMinor,300);
      assert.equal((await api('/orders',paidBody,payKey)).statusCode,200);
      const paidHandover=await api('/orders/'+paidOrder.invoiceId+'/handovers',{items:[{invoiceLineId:paidOrder.lineItems[0].id,quantity:'2'}],handedOverOn:'2026-11-19'},randomUUID().replaceAll('-',''));
      assert.equal(paidHandover.statusCode,200,paidHandover.body);
      const collect={amountMinor:300,method:'MANUAL_BANK',receivedOn:'2026-11-20',branchId:otherBranch};
      const outcomes=await Promise.all([api('/orders/'+paidOrder.invoiceId+'/payments',collect,randomUUID().replaceAll('-','')),api('/orders/'+paidOrder.invoiceId+'/payments',collect,randomUUID().replaceAll('-',''))]);
      assert.deepEqual(outcomes.map(o=>o.statusCode).sort(),[200,409],outcomes.map(o=>o.body).join('\n'));
      const evidence=await admin.query('SELECT i.issue_branch_id,i.paid_minor::int AS paid,(SELECT count(*)::int FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id) AS payments,(SELECT sum(amount_minor)::int FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id AND collected_branch_id=$3) AS cross_branch FROM invoices i WHERE shop_id=$1 AND id=$2',[shop,paidOrder.invoiceId,otherBranch]);
      assert.deepEqual(evidence.rows[0],{issue_branch_id:branch,paid:400,payments:2,cross_branch:300});
      assert.deepEqual(Object.values(await state(paidProduct.id)),[3,2,3,2,2,-2]);
      // Cash at physical handover must use the exact currently open drawer,
      // not the issue branch or a later replacement shift.
      const openShift=(await admin.query("SELECT id,branch_id FROM cash_shifts WHERE shop_id=$1 AND cashier_user_id=$2 AND status='OPEN'",[shop,owner])).rows[0];
      assert.equal(openShift.branch_id,otherBranch);
      const cashProduct=await seed(4);
      const cashBody={...paidBody,lines:[{...body.lines[0],description:cashProduct.name,productId:cashProduct.id,quantity:'3'}],initialPayments:[{...paidBody.initialPayments[0],amountMinor:100}]};
      const cashOrder=await api('/orders',cashBody,randomUUID().replaceAll('-',''));
      assert.equal(cashOrder.statusCode,201,cashOrder.body);
      const cashId=cashOrder.json().order.invoiceId,cashLine=cashOrder.json().order.lineItems[0].id;
      const handBody={items:[{invoiceLineId:cashLine,quantity:'1'}],handedOverOn:'2026-11-20',
        payment:{amountMinor:100,method:'CASH',receivedOn:'2026-11-20',branchId:otherBranch,cashShiftId:openShift.id}};
      const badHandover=await api('/orders/'+cashId+'/handovers',{...handBody,payment:{...handBody.payment,amountMinor:201}},randomUUID().replaceAll('-',''));
      assert.equal(badHandover.statusCode,409,badHandover.body);
      assert.deepEqual(Object.values(await state(cashProduct.id)),[4,3,4,3,3,0]);
      const wrongShift=await api('/orders/'+cashId+'/handovers',{...handBody,payment:{...handBody.payment,cashShiftId:randomUUID()}},randomUUID().replaceAll('-',''));
      assert.notEqual(wrongShift.statusCode,200,wrongShift.body);
      assert.deepEqual(Object.values(await state(cashProduct.id)),[4,3,4,3,3,0]);
      const handKey=randomUUID().replaceAll('-','');
      const cashHand=await api('/orders/'+cashId+'/handovers',handBody,handKey);
      assert.equal(cashHand.statusCode,200,cashHand.body);
      assert.equal(cashHand.json().order.dueMinor,100);
      assert.ok(cashHand.json().newHandoverId);assert.ok(cashHand.json().newPaymentId);
      const cashReplay=await api('/orders/'+cashId+'/handovers',handBody,handKey);
      assert.equal(cashReplay.statusCode,200,cashReplay.body);
      assert.equal(cashReplay.json().newPaymentId,cashHand.json().newPaymentId);
      assert.equal(cashReplay.json().newHandoverId,cashHand.json().newHandoverId);
      assert.deepEqual(Object.values(await state(cashProduct.id)),[3,2,3,2,2,-1]);
      const lateCash={...handBody.payment,amountMinor:100};
      const lateKey=randomUUID().replaceAll('-','');
      const later=await api('/orders/'+cashId+'/payments',lateCash,lateKey);
      assert.equal(later.statusCode,200,later.body);
      assert.equal(later.json().order.dueMinor,0);
      const same=await api('/orders/'+cashId+'/payments',lateCash,lateKey);
      assert.equal(same.json().newPaymentId,later.json().newPaymentId);
      const cashEvidence=await admin.query(`SELECT i.issue_branch_id,i.paid_minor::int AS paid,
        (SELECT count(*)::int FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id) payments,
        (SELECT count(*)::int FROM cash_drawer_events d JOIN invoice_payments p ON p.shop_id=d.shop_id AND p.id=d.invoice_payment_id
         WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id AND d.shift_id=$3 AND d.branch_id=$4 AND d.cashier_user_id=$5 AND d.actor_user_id=$5 AND d.event_kind='CASH_COLLECTION') drawer_events,
        (SELECT sum(d.amount_minor)::int FROM cash_drawer_events d JOIN invoice_payments p ON p.shop_id=d.shop_id AND p.id=d.invoice_payment_id
         WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id AND d.shift_id=$3 AND d.branch_id=$4) drawer_minor
        FROM invoices i WHERE shop_id=$1 AND id=$2`,[shop,cashId,openShift.id,otherBranch,owner]);
      assert.deepEqual(cashEvidence.rows[0],{issue_branch_id:branch,paid:300,payments:3,drawer_events:2,drawer_minor:200});
      const currentShift=await fastify.inject({method:'GET',url:'/api/shops/'+shop+'/cash-shifts/current',headers:{cookie:'ozzyl_session='+token}});
      assert.equal(currentShift.statusCode,200,currentShift.body);
      const shiftDetail=currentShift.json().shift;
      assert.equal(shiftDetail.id,openShift.id);
      const expected=BigInt(shiftDetail.openingFloatMinor)+BigInt(shiftDetail.collectedCashMinor)
        +BigInt(shiftDetail.cashTopupsMinor)-BigInt(shiftDetail.cashRefundsMinor)-BigInt(shiftDetail.cashPaidOutMinor);
      const closeKey=randomUUID().replaceAll('-','');
      const closeBody={countedCashMinor:expected.toString(),closingNote:'Agent C original cash settlement'};
      const close=()=>api('/cash-shifts/'+openShift.id+'/close',closeBody,closeKey);
      const closes=await Promise.all([close(),close()]);
      assert.deepEqual(closes.map(x=>x.statusCode).sort(),[200,201],closes.map(x=>x.body).join('\n'));
      const closed=(await admin.query('SELECT status,expected_cash_minor::text AS expected,counted_cash_minor::text AS counted,variance_minor::text AS variance FROM cash_shifts WHERE shop_id=$1 AND id=$2',[shop,openShift.id])).rows[0];
      assert.deepEqual(closed,{status:'CLOSED',expected:expected.toString(),counted:expected.toString(),variance:'0'});
      const fullProduct=await seed(3);
      const fullBody={...paidBody,lines:[{...body.lines[0],description:fullProduct.name,productId:fullProduct.id,quantity:'2'}],initialPayments:[{...paidBody.initialPayments[0],amountMinor:200}]};
      const full=await api('/orders',fullBody,randomUUID().replaceAll('-',''));
      assert.equal(full.statusCode,201,full.body);assert.equal(full.json().order.dueMinor,0);
      const badProduct=await seed(3);
      const badBody={...fullBody,lines:[{...fullBody.lines[0],description:badProduct.name,productId:badProduct.id}],initialPayments:[{...fullBody.initialPayments[0],branchId:randomUUID()}]};
      const bad=await api('/orders',badBody,randomUUID().replaceAll('-',''));
      assert.notEqual(bad.statusCode,201,'Unproven payment branch must roll back order');
      assert.deepEqual(Object.values(await state(badProduct.id)),[3,0,3,0,0,0]);
    }finally{await fastify.close();}
  });
  console.log('STOCK-02 PG18:',passes,'/',passes,'PASS');
}catch(e){console.error('STOCK-02 PG18 FAIL after',passes,':',e);process.exitCode=1;}
finally{await Promise.all([admin.end(),app.end()]);}
