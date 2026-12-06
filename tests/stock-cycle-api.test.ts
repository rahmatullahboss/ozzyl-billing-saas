import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {seedDisposableInventoryOwnerPrefs} from './helpers/inventory-owner-prefs.js';

test('G07 PG18: owner, two-tenant RLS, exact count, approval, replay, ABA and reject', {
  skip:process.env.AGENT05_COUNT_PG!=='1',timeout:85_000
},async()=>{
  const {config}=await import('../src/config.js');
  const appURL=new URL(config.databaseUrl),ownerURL=new URL(config.ownerUrl);
  for(const url of [appURL,ownerURL]){
    assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,process.env.AGENT05_DISPOSABLE_PG18==='YES'?'55498':'55492');
    assert.match(url.pathname,/^\/ozzyl_r08_qa_[0-9a-f]{16}$/);
  }
  assert.equal(config.production,false);
  const {sessionTokenHash,cookieName}=await import('../src/auth.js');
  const {buildApp}=await import('../src/app.js');
  const ownerDB=new pg.Client({connectionString:ownerURL.toString()});
  const appDB=new pg.Client({connectionString:appURL.toString()});
  await ownerDB.connect();await appDB.connect();
  const api=await buildApp();await api.ready();
  const suffix=randomUUID().slice(0,8);
  try{
    async function user(label:string){
      const id=randomUUID(),token=randomUUID()+randomUUID();
      await ownerDB.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!QA!',now())",
        [id,'count-'+label+'-'+suffix+'@example.invalid',label]);
      await ownerDB.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
        [sessionTokenHash(token),id]);
      return {id,cookie:cookieName+'='+token};
    }
    async function shop(label:string,userId:string){
      const id=randomUUID();
      await ownerDB.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
        [id,'count-'+label+'-'+suffix,label,userId]);
      await ownerDB.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[id,userId]);
      await seedDisposableInventoryOwnerPrefs(ownerDB,id,userId);
      return id;
    }
    async function product(shopId:string,name:string,quantity=10,reserved=2){
      const row=await ownerDB.query("INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces,unit_code) VALUES($1,$2,$3,1000,true,true,$4,$5,'PCS') RETURNING id",
        [shopId,name,name.replaceAll(' ','-'),quantity,reserved]);
      return row.rows[0].id as string;
    }
    const a=await user('owner-a'),b=await user('owner-b'),cashier=await user('cashier');
    const shopA=await shop('A',a.id),shopB=await shop('B',b.id);
    await ownerDB.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[shopA,cashier.id]);
    const prodA=await product(shopA,'Count Product A '+suffix);
    const prodB=await product(shopB,'Count Product B '+suffix);
    const send=(person:{cookie:string},shopId:string,method:'GET'|'POST',route:string,payload?:unknown,idem?:string)=>api.inject({
      method,url:'/api/shops/'+shopId+'/stock-counts'+route,
      headers:{cookie:person.cookie,'x-ozzyl-client':'1',...(idem?{'idempotency-key':idem}:{})},
      ...(payload===undefined?{}:{payload:payload as object})
    });
    const view=await send(a,shopA,'GET','/products/'+prodA+'/snapshot');
    assert.equal(view.statusCode,200,view.body);
    assert.equal(view.json().physicalBaseUnits,'10');
    assert.equal(view.json().reservedBaseUnits,'2');
    assert.equal(view.json().availableBaseUnits,'8');
    assert.equal(view.json().stockRevision,'0');
    assert.equal((await send(cashier,shopA,'GET','/products/'+prodA+'/snapshot')).statusCode,403);
    assert.equal((await send(a,shopB,'GET','/products/'+prodB+'/snapshot')).statusCode,403);
    assert.equal((await send(a,shopA,'GET','/products/'+prodB+'/snapshot')).statusCode,404);
    assert.equal((await api.inject({method:'GET',url:'/api/shops/'+shopA+'/stock-counts'})).statusCode,401);
    const body={productId:prodA,countedQuantity:'9',observedBaseUnits:'10',
      observedStockRevision:'0',reservedBaseUnits:'2',varianceReason:'One damaged unit'};
    const postKey=randomUUID();
    assert.equal((await send(cashier,shopA,'POST','',body,randomUUID())).statusCode,403);
    assert.equal((await send(a,shopA,'POST','',{...body,productId:prodB},randomUUID())).statusCode,404);
    const submitted=await send(a,shopA,'POST','',body,postKey);
    assert.equal(submitted.statusCode,201,submitted.body);
    assert.equal(submitted.json().varianceBaseUnits,'-1');
    assert.equal(submitted.json().status,'PENDING');
    const countId=submitted.json().countId as string;
    const replay=await send(a,shopA,'POST','',body,postKey);
    assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().countId,countId);
    assert.equal(replay.json().replayed,true);
    assert.equal((await send(a,shopA,'POST','',{...body,countedQuantity:'8'},postKey)).statusCode,409);
    const before=await ownerDB.query("SELECT stock_on_hand::text,stock_revision::text FROM catalog_products WHERE id=$1",[prodA]);
    assert.equal(before.rows[0].stock_on_hand,'10');
    assert.equal(before.rows[0].stock_revision,'0');
    const countList=await send(a,shopA,'GET','?status=PENDING');
    assert.equal(countList.statusCode,200,countList.body);
    assert.deepEqual(countList.json().counts.map((x:{id:string})=>x.id),[countId]);
    assert.equal((await send(cashier,shopA,'POST','/'+countId+'/approve',{},randomUUID())).statusCode,403);
    const approveKey=randomUUID();
    const approved=await send(a,shopA,'POST','/'+countId+'/approve',{},approveKey);
    assert.equal(approved.statusCode,200,approved.body);
    assert.equal(approved.json().stockOnHandBaseUnits,'9');
    assert.equal(approved.json().varianceBaseUnits,'-1');
    assert.ok(approved.json().stockMovementId);
    const after=await ownerDB.query("SELECT stock_on_hand::text,reserved_pieces::text,stock_revision::text FROM catalog_products WHERE id=$1",[prodA]);
    assert.deepEqual(after.rows[0],{stock_on_hand:'9',reserved_pieces:'2',stock_revision:'1'});
    const movements=await ownerDB.query("SELECT kind,delta_pieces::text,before_pieces::text,after_pieces::text FROM stock_movements WHERE product_id=$1",[prodA]);
    assert.equal(movements.rowCount,1);
    assert.deepEqual(movements.rows[0],{kind:'CORRECTION',delta_pieces:'-1',before_pieces:'10',after_pieces:'9'});
    const approvedReplay=await send(a,shopA,'POST','/'+countId+'/approve',{},approveKey);
    assert.equal(approvedReplay.statusCode,200);assert.equal(approvedReplay.json().replayed,true);
    assert.equal((await send(a,shopA,'POST','/'+countId+'/approve',{},randomUUID())).statusCode,409);
    assert.equal((await send(a,shopA,'POST','/'+countId+'/reject',{reason:'Already approved'},randomUUID())).statusCode,409);
    assert.equal((await send(a,shopA,'POST','',{...body,observedStockRevision:'0',observedBaseUnits:'9'},randomUUID())).statusCode,409);
    // A later count cannot consume already-reserved physical stock.
    assert.equal((await send(a,shopA,'POST','',{...body,observedBaseUnits:'9',
      observedStockRevision:'1',countedQuantity:'1'},randomUUID())).statusCode,422);
    // New count: sale+return ABA must still invalidate even when quantity returns to original.
    const fresh={...body,observedBaseUnits:'9',observedStockRevision:'1',
      countedQuantity:'8',varianceReason:'Two damaged units'};
    const aba=await send(a,shopA,'POST','',fresh,randomUUID());
    assert.equal(aba.statusCode,201,aba.body);
    await ownerDB.query("UPDATE catalog_products SET stock_on_hand=8 WHERE id=$1",[prodA]);
    await ownerDB.query("UPDATE catalog_products SET stock_on_hand=9 WHERE id=$1",[prodA]);
    const rev=await ownerDB.query("SELECT stock_revision::text FROM catalog_products WHERE id=$1",[prodA]);
    assert.equal(rev.rows[0].stock_revision,'3');
    assert.equal((await send(a,shopA,'POST','/'+aba.json().countId+'/approve',{},randomUUID())).statusCode,409);
    // Rejection preserves the physical stock and immutable audit.
    const rejected=await send(a,shopA,'POST','/'+aba.json().countId+'/reject',{reason:'Superseded by recount'},randomUUID());
    assert.equal(rejected.statusCode,200,rejected.body);
    assert.equal(rejected.json().status,'REJECTED');
    const final=await ownerDB.query("SELECT status,stock_movement_id FROM inventory_cycle_counts WHERE id=$1",[aba.json().countId]);
    assert.deepEqual(final.rows[0],{status:'REJECTED',stock_movement_id:null});
    // Actual simultaneous PostgreSQL stock adjustment versus Count approve.
    const prodRace=await product(shopA,'Count Race '+suffix,10,0);
    const raceSnapshot=await send(a,shopA,'GET','/products/'+prodRace+'/snapshot');
    assert.equal(raceSnapshot.statusCode,200,raceSnapshot.body);
    const raceBody={productId:prodRace,countedQuantity:'8',
      observedBaseUnits:raceSnapshot.json().physicalBaseUnits,
      observedStockRevision:raceSnapshot.json().stockRevision,
      reservedBaseUnits:'0',varianceReason:'Concurrent count discrepancy'};
    const pendingRace=await send(a,shopA,'POST','',raceBody,randomUUID());
    assert.equal(pendingRace.statusCode,201,pendingRace.body);
    const approvalRequest=send(a,shopA,'POST','/'+pendingRace.json().countId+'/approve',{},randomUUID());
    const saleRequest=api.inject({method:'POST',url:'/api/shops/'+shopA+'/products/'+prodRace+'/stock',
      headers:{cookie:a.cookie,'x-ozzyl-client':'1','idempotency-key':randomUUID()},
      payload:{kind:'OUT',quantity:'1',reason:'Parallel actual stock movement'}});
    const [approvalRace,stockRace]=await Promise.all([approvalRequest,saleRequest]);
    assert.equal(stockRace.statusCode,200,stockRace.body);
    assert.ok([200,409].includes(approvalRace.statusCode),approvalRace.body);
    const raceRows=await ownerDB.query("SELECT stock_on_hand::text,stock_revision::text FROM catalog_products WHERE shop_id=$1 AND id=$2",[shopA,prodRace]);
    assert.equal(raceRows.rows[0].stock_on_hand,approvalRace.statusCode===200?'7':'9');
    assert.equal(raceRows.rows[0].stock_revision,approvalRace.statusCode===200?'2':'1');
    const raceAudit=await ownerDB.query("SELECT kind,count(*)::int AS n FROM stock_movements WHERE shop_id=$1 AND product_id=$2 GROUP BY kind",[shopA,prodRace]);
    const kindTotals=Object.fromEntries(raceAudit.rows.map((row:{kind:string;n:number})=>[row.kind,row.n]));
    assert.equal(kindTotals.OUT,1);
    assert.equal(kindTotals.CORRECTION??0,approvalRace.statusCode===200?1:0);
    // The immutable 300-character count reason must not overflow the 300-char
    // stock_movement reason column when prefixed with the count UUID.
    const longProduct=await product(shopA,'Long Count Reason '+suffix,5,0);
    const longReason='X'.repeat(300);
    const longCount=await send(a,shopA,'POST','',{productId:longProduct,
      countedQuantity:'4',observedBaseUnits:'5',observedStockRevision:'0',
      reservedBaseUnits:'0',varianceReason:longReason},randomUUID());
    assert.equal(longCount.statusCode,201,longCount.body);
    const longApproved=await send(a,shopA,'POST','/'+longCount.json().countId+'/approve',{},randomUUID());
    assert.equal(longApproved.statusCode,200,longApproved.body);
    const longLedger=await ownerDB.query("SELECT length(reason)::int AS n FROM stock_movements WHERE id=$1",
      [longApproved.json().stockMovementId]);
    assert.ok(longLedger.rows[0].n<=300);
    const longEvidence=await ownerDB.query("SELECT reason FROM inventory_cycle_counts WHERE id=$1",
      [longCount.json().countId]);
    assert.equal(longEvidence.rows[0].reason,longReason);
    // G07 must page the requested product at the SQL layer. A busy shop with
    // 100+ counts for OTHER products must never hide this product's history.
    const aState=await ownerDB.query(
      "SELECT stock_on_hand,reserved_pieces,stock_revision FROM catalog_products WHERE id=$1",[prodA]);
    const raceState=await ownerDB.query(
      "SELECT stock_on_hand,reserved_pieces,stock_revision FROM catalog_products WHERE id=$1",[prodRace]);
    for(const [pid,state,total] of [
      [prodA,aState.rows[0],121],[prodRace,raceState.rows[0],110]
    ] as const){
      await ownerDB.query(
        "INSERT INTO inventory_cycle_counts(shop_id,product_id,counted_by,unit_code,"+
        "observed_stock_revision,observed_base_units,observed_reserved_base_units,"+
        "counted_base_units,variance_base_units,created_at) "+
        "SELECT $1,$2,$3,'PCS',$4,$5,$6,$5,0,"+
        "now()-interval '10 minutes'+n*interval '1 millisecond' "+
        "FROM generate_series(1,$7::int) n",
        [shopA,pid,a.id,state.stock_revision,state.stock_on_hand,state.reserved_pieces,total]);
    }
    let cursor:string|null=null,concurrentNewId:string|null=null;
    const all=new Set<string>();
    for(let i=0;i<12;i++){
      const r=await send(a,shopA,'GET','?productId='+prodA+'&limit=13'+
        (cursor?'&cursor='+encodeURIComponent(cursor):''));
      assert.equal(r.statusCode,200,r.body);
      const result=r.json();
      assert.ok(result.counts.length<=13);
      assert.ok(result.counts.every((c:{productId:string})=>c.productId===prodA));
      for(const c of result.counts as Array<{id:string}>){
        assert.ok(!all.has(c.id),'G07 count cursor must not repeat a row');
        all.add(c.id);
      }
      cursor=result.nextCursor;
      if(i===0){
        const concurrent=await send(a,shopA,'POST','',{
          productId:prodA,countedQuantity:String(aState.rows[0].stock_on_hand),
          observedBaseUnits:String(aState.rows[0].stock_on_hand),
          observedStockRevision:String(aState.rows[0].stock_revision),
          reservedBaseUnits:String(aState.rows[0].reserved_pieces),
          varianceReason:null
        },randomUUID());
        assert.equal(concurrent.statusCode,201,concurrent.body);
        concurrentNewId=concurrent.json().countId as string;
      }
      if(!cursor)break;
    }
    assert.equal(all.size,123,'121 synthetic + 2 real records from initial page snapshot');
    assert.ok(concurrentNewId&&!all.has(concurrentNewId),'newer count must not duplicate the older cursor pages');
    assert.equal(cursor,null);
    const unfiltered=await send(a,shopA,'GET','?limit=20');
    assert.equal(unfiltered.statusCode,200,unfiltered.body);
    assert.ok(unfiltered.json().counts.length<=20);
    assert.ok(unfiltered.json().nextCursor);
    assert.equal((await send(cashier,shopA,'GET','?productId='+prodA)).statusCode,403);
    assert.equal((await send(a,shopA,'GET','?productId='+prodB)).json().counts.length,0);
    const approvedOnly=await send(a,shopA,'GET',
      '?productId='+prodA+'&status=APPROVED&limit=10');
    assert.equal(approvedOnly.statusCode,200,approvedOnly.body);
    assert.deepEqual(approvedOnly.json().counts.map((x:{id:string})=>x.id),[countId]);
    assert.equal(approvedOnly.json().nextCursor,null);
    assert.equal((await send(a,shopB,'GET','?productId='+prodA)).statusCode,403);
    assert.equal((await send(a,shopA,'GET','?cursor=corrupt!!')).statusCode,422);
    assert.equal((await send(a,shopA,'GET','?limit=101')).statusCode,422);
    // DB trigger additionally refuses a direct writer trying to resurrect a
    // completed count; this is enforced below the Fastify API.
    await appDB.query('BEGIN');
    try{
      await appDB.query('SELECT set_config($1,$2,true)',['app.shop_id',shopA]);
      await assert.rejects(appDB.query("UPDATE inventory_cycle_counts SET status='PENDING',resolved_by=NULL,resolved_at=NULL,stock_movement_id=NULL WHERE shop_id=$1 AND id=$2",[shopA,countId]),/already final/);
    }finally{await appDB.query('ROLLBACK');}
    const audit=await ownerDB.query("SELECT action FROM audit_events WHERE shop_id=$1 AND target_id=$2 ORDER BY id",[shopA,countId]);
    assert.deepEqual(audit.rows.map((x:{action:string})=>x.action).sort(),['STOCK_CYCLE_COUNT_APPROVED','STOCK_CYCLE_COUNT_SUBMITTED']);
    // App DB is least privilege: RLS visibility limited to local context.
    await appDB.query('BEGIN');
    try{
      await appDB.query('SELECT set_config($1,$2,true)',['app.shop_id',shopA]);
      const own=await appDB.query("SELECT count(*)::int AS n FROM inventory_cycle_counts WHERE shop_id=$1",[shopA]);
      const foreign=await appDB.query("SELECT count(*)::int AS n FROM inventory_cycle_counts WHERE shop_id=$1",[shopB]);
      assert.ok(own.rows[0].n>=2);assert.equal(foreign.rows[0].n,0);
      await assert.rejects(appDB.query("DELETE FROM inventory_cycle_counts WHERE shop_id=$1",[shopA]),/permission denied/);
    }finally{await appDB.query('ROLLBACK');}
    const grants=await ownerDB.query("SELECT has_table_privilege('ozzyl_app','inventory_cycle_counts','DELETE') AS can_delete, has_column_privilege('ozzyl_app','inventory_cycle_counts','counted_base_units','UPDATE') AS can_rewrite");
    assert.deepEqual(grants.rows[0],{can_delete:false,can_rewrite:false});
  }finally{
    await api.close();
    const {pool}=await import('../src/db.js');
    await pool.end();
    await appDB.end();
    await ownerDB.end();
  }
});
