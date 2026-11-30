/** Agent D STOCK-01 real authenticated Fastify, disposable PG18 only. */
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.DATABASE_URL||
   process.env.DATABASE_OWNER_URL||process.env.G16_DATABASE_URL||process.env.CI||process.env.CODESPACES||process.env.GITHUB_ACTIONS)
  throw Error('AGENT_D_EXISTING_DB_DENIED');
const port=process.env.G16_QA_PORT;
if(!port||!/^55\d{3}$/.test(port))throw Error('AGENT_D_EXPLICIT_QA_PORT_REQUIRED');
const target='127.0.0.1:'+port+'/g16qa';
process.env.DATABASE_URL='postgres://ozzyl_app@'+target;
process.env.DATABASE_OWNER_URL='postgres://postgres@'+target;
process.env.G16_DATABASE_URL='postgres://g16_writer@'+target;
process.env.DATABASE_APP_PASSWORD='qa';
process.env.NODE_ENV='test';
process.env.OZZYL_G16_RUNTIME_ENABLED='true';
process.env.OZZYL_G16_OPENING_ACTIVATION_ENABLED='false';
if(process.env.AGENT_D_HISTORICAL_COUNT_LOSS_QA==='YES')process.env.ENABLE_G07_CYCLE_COUNT='true';
const admin=new pg.Pool({connectionString:process.env.DATABASE_OWNER_URL,max:4});
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
const shop=randomUUID(),foreignShop=randomUUID(),owner=randomUUID(),witness=randomUUID(),foreignOwner=randomUUID();
const tokens=new Map([[owner,randomUUID()+randomUUID()],[witness,randomUUID()+randomUUID()],
  [foreignOwner,randomUUID()+randomUUID()]]);
const product=randomUUID();
let passes=0;
const pass=async(label:string,fn:()=>Promise<void>)=>{
  await fn();console.log('AGENT D OPENING PG18 PASS',++passes,label);
};
const key=()=>randomUUID().replaceAll('-','');
try{
  const proof=await admin.query("SELECT current_database() AS db,current_setting('server_version_num') AS version,inet_server_port() AS port,to_regclass('public.schema_migrations') AS prior");
  assert.equal(proof.rows[0].db,'g16qa');assert.equal(Math.floor(Number(proof.rows[0].version)/10000),18);
  assert.equal(proof.rows[0].port,5432);
  if(process.env.A00_COMBINED_DISPOSABLE_QA==='YES'){
    // Explicit A00 same-database interop mode. The earlier serial and stock
    // suites must have already prepared this private PG18 fixture.
    assert.equal(proof.rows[0].prior,'schema_migrations');
    const combined=await admin.query("SELECT (SELECT count(*)::int FROM schema_migrations) ledger,to_regclass('public.electronics_serial_pack_memberships') pack,to_regclass('public.g16_opening_counts') opening,EXISTS(SELECT 1 FROM pg_roles WHERE rolname='g16_writer' AND NOT rolsuper AND NOT rolbypassrls) writer");
    assert.equal(combined.rows[0].ledger,87);
    assert.ok(combined.rows[0].pack&&combined.rows[0].opening&&combined.rows[0].writer);
    const installed=(await admin.query("SELECT to_regprocedure('public.g16_lock_original_stock_mutation()') IS NOT NULL AS ready")).rows[0].ready;
    if(!installed)await admin.query(await readFile(new URL('../sql/candidates/g16_certified_opening_activation_UNNUMBERED.sql',import.meta.url),'utf8'));
    const fence=(await admin.query("SELECT count(*)::int n FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgname='g16_certified_opening_fence' AND p.proname='g16_lock_original_stock_mutation' AND NOT t.tgisinternal AND t.tgenabled='O'")).rows[0];
    assert.equal(fence.n,15,'all original opening mutation fences required');
    console.log('A00_COMBINED_OPENING_CANDIDATE_'+(installed?'ALREADY_STAGED':'INSTALLED'));
  }else{
    assert.equal(proof.rows[0].prior,null,'Fresh disposable DB required');
    await admin.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
    const {migrate}=await import('../src/migrate.js');await migrate();
    for(const candidate of ['g16_location_runtime_UNNUMBERED.sql','g16_active_immediate_sale_UNNUMBERED.sql',
      'g16_finance_origin_guard_UNNUMBERED.sql','g16_opening_certification_UNNUMBERED.sql',
      'g16_original_grn_UNNUMBERED.sql','g16_tracked_order_UNNUMBERED.sql',
      'g16_certified_opening_activation_UNNUMBERED.sql']){
      await admin.query(await readFile(new URL('../sql/candidates/'+candidate,import.meta.url),'utf8'));
    }
    await admin.query('CREATE ROLE g16_writer LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE');
    await admin.query('GRANT ozzyl_g16_executor TO g16_writer WITH INHERIT TRUE');
    await admin.query('GRANT USAGE ON SCHEMA public TO g16_writer');
  }
  for(const user of [owner,witness,foreignOwner]){
    await admin.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic opening QA','fixture',now())",[user,user+'@example.invalid']);
    await admin.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[sha(tokens.get(user)!),user]);
  }
  await admin.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Synthetic Stock QA',$3,now()+interval '30 days'),($4,$5,'Foreign QA',$6,now()+interval '30 days')",[shop,'agent-d-'+key(),owner,foreignShop,'agent-d-'+key(),foreignOwner]);
  await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)",[shop,owner,witness,foreignShop,foreignOwner]);
  // Explicit synthetic original canonical opening movement, not inferred
  // historical location stock. Every subsequent opening count uses HTTP.
  await admin.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Synthetic PCS',100,true,true,10,0)",[shop,product]);
  await admin.query("INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason) VALUES($1,$2,$3,'INITIAL',10,0,10,'Synthetic original initial stock')",[shop,product,owner]);
  const {buildApp}=await import('../src/app.js');const fastify=await buildApp();
  try{
    const api=(user:string,path:string,body:object,idem=key(),method:'POST'|'PUT'='POST',scope=shop)=>
      fastify.inject({method,url:'/api/shops/'+scope+path,
        payload:body,headers:{cookie:'ozzyl_session='+tokens.get(user),'x-ozzyl-client':'1','idempotency-key':idem}});
    const ok=(r:{statusCode:number;body:string;json:()=>any})=>{
      assert.ok(r.statusCode>=200&&r.statusCode<300,r.body);return r.json();
    };
    const branch=ok(await api(owner,'/branches',{code:'MAIN',name:'Main branch'})).branchId;
    await api(owner,'/branches/'+branch+'/grants/'+witness,{active:true,expectedRevision:0},key(),'PUT').then(ok);
    const loc1=ok(await api(owner,'/inventory-locations',{branchId:branch,code:'MAIN-A',name:'Main shelf A',kind:'SALEABLE'})).locationId;
    const loc2=ok(await api(owner,'/inventory-locations',{branchId:branch,code:'MAIN-B',name:'Main shelf B',kind:'SALEABLE'})).locationId;
    const count=(locationId:string,countedBase:number,digest:string)=>({productId:product,locationId,countedBase,photoEvidenceDigest:sha(digest)});
    const witnessBody=(countedBase:number,digest:string)=>({countedBase,evidenceDigest:sha(digest)});
    const evidence={shopId:shop,writerFenceConfirmed:true,authorityEpoch:1,
      sourceEventWatermark:'placeholder-source-proof',physicalCountEvidenceDigest:'placeholder-count-proof',
      products:[{shopId:shop,productId:product,tracked:true,legacyPhysicalBase:10,legacyReservedBase:0,
        locationCounts:[{shopId:shop,locationId:loc1,kind:'SALEABLE',countedPhysicalBase:7,verified:true},
          {shopId:shop,locationId:loc2,kind:'SALEABLE',countedPhysicalBase:3,verified:true}],
        openReservations:[]}]};
    await pass('authenticated owner and cashier use dedicated executor without shops UPDATE privilege',async()=>{
      const acl=await admin.query("SELECT has_table_privilege('g16_writer','shops','UPDATE') AS shop_write,has_table_privilege('ozzyl_app','g16_opening_counts','INSERT') AS app_write");
      assert.deepEqual(acl.rows[0],{shop_write:false,app_write:false});
      const deny=await api(witness,'/inventory-cutover/opening-counts',count(loc1,7,'cashier count'));
      assert.equal(deny.statusCode,403,deny.body);
    });
    let a='',b='';
    await pass('concurrent authenticated owner counts serialize the same first epoch, then replay exactly',async()=>{
      const idem=key(),one=count(loc1,7,'shelf A primary'),two=count(loc2,3,'shelf B primary');
      const results=await Promise.all([api(owner,'/inventory-cutover/opening-counts',one,idem),
        api(owner,'/inventory-cutover/opening-counts',two)]);
      const ar=ok(results[0]),br=ok(results[1]);a=ar.countId;b=br.countId;
      assert.equal(ar.authorityEpoch,1);assert.equal(br.authorityEpoch,1);assert.notEqual(a,b);
      const replay=ok(await api(owner,'/inventory-cutover/opening-counts',one,idem));
      assert.equal(replay.countId,a);assert.equal(replay.replayed,true);
      const drift=await api(owner,'/inventory-cutover/opening-counts',{...one,countedBase:8},idem);
      assert.equal(drift.statusCode,409,drift.body);
    });
    await pass('missing witness, self-witness, wrong count and foreign tenant fail closed',async()=>{
      const missing=await api(owner,'/inventory-cutover/opening-proof',evidence);
      assert.equal(missing.statusCode,409,missing.body);
      assert.equal((await api(owner,'/inventory-cutover/opening-counts/'+a+'/witness',witnessBody(7,'self'))).statusCode,403);
      assert.equal((await api(witness,'/inventory-cutover/opening-counts/'+a+'/witness',witnessBody(6,'wrong'))).statusCode,409);
      assert.equal((await api(foreignOwner,'/inventory-cutover/opening-counts/'+a+'/witness',witnessBody(7,'foreign'),key(),'POST',foreignShop)).statusCode,404);
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM g16_opening_witnesses WHERE shop_id=$1',[shop])).rows[0].n,0);
    });
    await pass('independent authenticated concurrent witnesses persist exactly two real records',async()=>{
      const idem=key(),body=witnessBody(7,'witness A');
      const results=await Promise.all([api(witness,'/inventory-cutover/opening-counts/'+a+'/witness',body,idem),
        api(witness,'/inventory-cutover/opening-counts/'+b+'/witness',witnessBody(3,'witness B'))]);
      results.forEach(r=>assert.equal(ok(r).authorityEpoch,1));
      assert.equal(ok(await api(witness,'/inventory-cutover/opening-counts/'+a+'/witness',body,idem)).replayed,true);
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM g16_opening_witnesses WHERE shop_id=$1',[shop])).rows[0].n,2);
    });
    await pass('proof is source-derived; SHADOW commit is replay-safe and leaves physical stock untouched',async()=>{
      const proven=ok(await api(owner,'/inventory-cutover/opening-proof',evidence));
      const body={...evidence,sourceEventWatermark:proven.sourceEventWatermark,physicalCountEvidenceDigest:proven.physicalCountEvidenceDigest};
      const bad=await api(owner,'/inventory-cutover/shadow',{...body,sourceEventWatermark:sha('forged')});
      assert.equal(bad.statusCode,409,bad.body);
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM g16_shop_authority WHERE shop_id=$1',[shop])).rows[0].n,0);
      const idem=key(),staged=ok(await api(owner,'/inventory-cutover/shadow',body,idem));
      assert.equal(staged.mode,'SHADOW');assert.equal(staged.activationBlocked,true);
      assert.equal(ok(await api(owner,'/inventory-cutover/shadow',body,idem)).replayed,true);
      const state=await admin.query("SELECT a.mode,a.epoch::int,p.stock_on_hand::int AS stock,(SELECT count(*)::int FROM location_stock WHERE shop_id=$1) AS locations FROM g16_shop_authority a JOIN catalog_products p ON p.shop_id=a.shop_id WHERE a.shop_id=$1",[shop]);
      assert.deepEqual(state.rows[0],{mode:'SHADOW',epoch:1,stock:10,locations:0});
    });
    await pass('LEGACY/SHADOW original tracked order remains operational; unproven historical location is rejected',async()=>{
      const order=ok(await api(owner,'/orders',{customer:{name:'Synthetic customer',phone:'01712345678'},
        lines:[{description:'Synthetic PCS',quantity:'2',unitPriceMinor:100,productId:product,requiresDelivery:true}],
        handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-12-01',initialPayments:[]}));
      const line=order.order.lineItems[0];
      assert.equal(line.reservedPieces,2);
      const ar=ok(await api(owner,'/inventory-cutover/opening-counts',count(loc1,7,'new A')));
      const br=ok(await api(owner,'/inventory-cutover/opening-counts',count(loc2,3,'new B')));
      assert.equal(ar.authorityEpoch,2);assert.equal(br.authorityEpoch,2);
      ok(await api(witness,'/inventory-cutover/opening-counts/'+ar.countId+'/witness',witnessBody(7,'new witness A')));
      ok(await api(witness,'/inventory-cutover/opening-counts/'+br.countId+'/witness',witnessBody(3,'new witness B')));
      const claimed={...evidence,authorityEpoch:2,products:[{...evidence.products[0],legacyReservedBase:2,
        openReservations:[{invoiceLineId:line.id,locationId:loc1,reservedBase:2,originalSourceVerified:true}]}]};
      const result=await api(owner,'/inventory-cutover/opening-proof',claimed);
      assert.equal(result.statusCode,409,result.body);
      assert.match(result.body,/G16_OPENING_ORIGINAL_RESERVATION_MISMATCH/);
      assert.equal((await admin.query("SELECT mode FROM g16_shop_authority WHERE shop_id=$1",[shop])).rows[0].mode,'SHADOW');
    });
    const cleanShop=randomUUID(),cleanProduct=randomUUID();
    const actApi=(user:string,path:string,body:object,idem=key(),method:'POST'|'PUT'='POST')=>
      api(user,path,body,idem,method,cleanShop);
    let actEvidence:any,from='',to='',cleanBranch='',destinationBranch='';
    await pass('fresh second shop has actual two-person SHADOW proof and activation gate OFF',async()=>{
      await admin.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Clean opening QA',$3,now()+interval '30 days')",[cleanShop,'agent-d-'+key(),owner]);
      await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true)",[cleanShop,owner,witness]);
      await admin.query("INSERT INTO catalog_products(shop_id,id,name,unit_price_minor,active,track_stock,stock_on_hand,reserved_pieces) VALUES($1,$2,'Clean PCS',100,true,true,12,0)",[cleanShop,cleanProduct]);
      await admin.query("INSERT INTO stock_movements(shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,after_pieces,reason) VALUES($1,$2,$3,'INITIAL',12,0,12,'Synthetic original opening')",[cleanShop,cleanProduct,owner]);
      cleanBranch=ok(await actApi(owner,'/branches',{code:'A1',name:'Branch A'})).branchId;
      destinationBranch=ok(await actApi(owner,'/branches',{code:'B2',name:'Branch B'})).branchId;
      for(const br of [cleanBranch,destinationBranch])
        ok(await actApi(owner,'/branches/'+br+'/grants/'+witness,{active:true,expectedRevision:0},key(),'PUT'));
      from=ok(await actApi(owner,'/inventory-locations',{branchId:cleanBranch,code:'A-LOC',name:'Location A',kind:'SALEABLE'})).locationId;
      to=ok(await actApi(owner,'/inventory-locations',{branchId:destinationBranch,code:'B-LOC',name:'Location B',kind:'SALEABLE'})).locationId;
      for(const [loc,qty] of [[from,8],[to,4]] as const){
        const c=ok(await actApi(owner,'/inventory-cutover/opening-counts',{productId:cleanProduct,locationId:loc,countedBase:qty,photoEvidenceDigest:sha('primary '+loc)}));
        ok(await actApi(witness,'/inventory-cutover/opening-counts/'+c.countId+'/witness',witnessBody(qty,'independent '+loc)));
      }
      actEvidence={shopId:cleanShop,writerFenceConfirmed:true,authorityEpoch:1,
        sourceEventWatermark:'placeholder-source-proof',physicalCountEvidenceDigest:'placeholder-count-proof',
        products:[{shopId:cleanShop,productId:cleanProduct,tracked:true,legacyPhysicalBase:12,legacyReservedBase:0,
          locationCounts:[[from,8],[to,4]].map(([locationId,countedPhysicalBase])=>({shopId:cleanShop,
            locationId,kind:'SALEABLE',countedPhysicalBase,verified:true})),openReservations:[]}]};
      const verified=ok(await actApi(owner,'/inventory-cutover/opening-proof',actEvidence));
      actEvidence={...actEvidence,sourceEventWatermark:verified.sourceEventWatermark,physicalCountEvidenceDigest:verified.physicalCountEvidenceDigest};
      assert.equal(ok(await actApi(owner,'/inventory-cutover/shadow',actEvidence)).mode,'SHADOW');
      assert.equal((await actApi(owner,'/inventory-cutover/activate',actEvidence)).statusCode,403);
    });
    await pass('isolated activation rejects missing fence, wrong actor and tampered evidence without source rows',async()=>{
      process.env.OZZYL_G16_OPENING_ACTIVATION_ENABLED='true'; // disposable process only
      assert.equal((await actApi(witness,'/inventory-cutover/activate',actEvidence)).statusCode,403);
      assert.equal((await actApi(owner,'/inventory-cutover/activate',{...actEvidence,sourceEventWatermark:sha('forged')})).statusCode,409);
      await admin.query('ALTER TABLE public.catalog_products DISABLE TRIGGER g16_certified_opening_fence');
      try{
        const denied=await actApi(owner,'/inventory-cutover/activate',actEvidence);
        assert.equal(denied.statusCode,409,denied.body);
        assert.match(denied.body,/G16_ORIGINAL_WRITER_FENCE_NOT_INSTALLED/);
      }finally{await admin.query('ALTER TABLE public.catalog_products ENABLE TRIGGER g16_certified_opening_fence');}
      assert.equal((await admin.query('SELECT count(*)::int AS n FROM location_stock WHERE shop_id=$1',[cleanShop])).rows[0].n,0);
    });
    await pass('real clean opening activation is atomic, concurrent and source-linked; no second global stock entry',async()=>{
      const idem=key();
      const tries=await Promise.all([actApi(owner,'/inventory-cutover/activate',actEvidence,idem),
        actApi(owner,'/inventory-cutover/activate',actEvidence)]);
      const successes=tries.filter(r=>r.statusCode===200);
      assert.equal(successes.length,1,tries.map(r=>r.body).join(' | '));
      assert.equal(tries.filter(r=>r.statusCode===409).length,1);
      assert.equal(ok(successes[0]).mode,'ACTIVE');
      // First request may race; replay whichever exact winning key was used.
      const winningIdem=tries[0].statusCode===200?idem:undefined;
      if(winningIdem)assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',actEvidence,winningIdem)).replayed,true);
      const state=await admin.query(`SELECT a.mode,p.stock_on_hand::int AS global,
        (SELECT sum(s.physical_base)::int FROM location_stock s WHERE s.shop_id=p.shop_id) AS physical,
        (SELECT count(*)::int FROM stock_movements m WHERE m.shop_id=p.shop_id) AS original_movements,
        (SELECT count(*)::int FROM location_stock_events e JOIN g16_opening_counts c
          ON c.shop_id=e.shop_id AND c.id=e.source_id AND c.product_id=e.product_id AND c.location_id=e.location_id
          JOIN g16_opening_witnesses w ON w.shop_id=c.shop_id AND w.count_id=c.id
          WHERE e.shop_id=p.shop_id AND e.source_kind='CUTOVER'
            AND e.delta_physical_base=c.counted_base AND c.counted_base=w.counted_base) AS witnessed_events
        FROM catalog_products p JOIN g16_shop_authority a ON a.shop_id=p.shop_id WHERE p.shop_id=$1`,[cleanShop]);
      assert.deepEqual(state.rows[0],{mode:'ACTIVE',global:12,physical:12,original_movements:1,witnessed_events:2});
    });
    await pass('actual ACTIVE original reserve-transfer-handover keeps issue branch and transit conservation',async()=>{
      const order=ok(await actApi(owner,'/orders',{sourceLocationId:from,
        customer:{name:'Clean opening customer',phone:'01712345678'},lines:[{description:'Clean PCS',
          quantity:'3',unitPriceMinor:100,productId:cleanProduct,requiresDelivery:true}],
        handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-12-01',initialPayments:[]}));
      const invoiceId=order.order.invoiceId,line=order.order.lineItems[0].id;
      ok(await actApi(owner,'/orders/'+invoiceId+'/handovers',{
        items:[{invoiceLineId:line,quantity:'1'}],handedOverOn:'2026-11-20'}));
      // Disposable fixture only: model importing an intact previously witnessed
      // location ledger. The production API cannot downgrade ACTIVE to SHADOW.
      const original=await admin.query(`SELECT
        (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
        (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) events,
        (SELECT count(*)::int FROM line_location_reservations WHERE shop_id=$1) claims`,[cleanShop]);
      await admin.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1",[cleanShop]);
      async function historicalProof(epoch:number,fromCount=7,toCount=4,reservedBase=2,physicalBase=11,claimLine=line,claimLocation=from){
        for(const [loc,qty] of [[from,fromCount],[to,toCount]] as const){
          const c=ok(await actApi(owner,'/inventory-cutover/opening-counts',{
            productId:cleanProduct,locationId:loc,countedBase:qty,photoEvidenceDigest:sha('historical primary '+epoch+loc)}));
          assert.equal(c.authorityEpoch,epoch);
          ok(await actApi(witness,'/inventory-cutover/opening-counts/'+c.countId+'/witness',
            witnessBody(qty,'historical independent '+epoch+loc)));
        }
        const candidate={...actEvidence,authorityEpoch:epoch,products:[{
          ...actEvidence.products[0],legacyPhysicalBase:physicalBase,legacyReservedBase:reservedBase,
          locationCounts:actEvidence.products[0].locationCounts.map((l:{locationId:string;countedPhysicalBase:number})=>
            ({...l,countedPhysicalBase:l.locationId===from?fromCount:toCount})),
          openReservations:reservedBase?[{invoiceLineId:claimLine,locationId:claimLocation,reservedBase,originalSourceVerified:true}]:[]}]};
        const proven=ok(await actApi(owner,'/inventory-cutover/opening-proof',candidate));
        assert.match(proven.historicalDigest,/^[a-f0-9]{64}$/);
        const staged={...candidate,sourceEventWatermark:proven.sourceEventWatermark,
          physicalCountEvidenceDigest:proven.physicalCountEvidenceDigest};
        assert.equal(ok(await actApi(owner,'/inventory-cutover/shadow',staged)).mode,'SHADOW');
        return staged;
      }
      const staged=await historicalProof(2);
      // Changing the historical location revision after stage invalidates the
      // proof even when the physical balance and reservation stay identical.
      await admin.query('UPDATE location_stock SET revision=revision+1 WHERE shop_id=$1 AND location_id=$2',[cleanShop,from]);
      const stale=await actApi(owner,'/inventory-cutover/activate',staged);
      assert.equal(stale.statusCode,409,stale.body);
      assert.match(stale.body,/G16_OPENING_SOURCE_ATTESTATION_MISMATCH/);
      assert.equal((await admin.query("SELECT mode FROM g16_shop_authority WHERE shop_id=$1",[cleanShop])).rows[0].mode,'SHADOW');
      const fresh=await historicalProof(3);
      const historicalKey=key();
      const activated=ok(await actApi(owner,'/inventory-cutover/activate',fresh,historicalKey));
      assert.equal(activated.mode,'ACTIVE');
      assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',fresh,historicalKey)).replayed,true);
      const after=await admin.query(`SELECT
        (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
        (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) events,
        (SELECT count(*)::int FROM line_location_reservations WHERE shop_id=$1) claims`,[cleanShop]);
      assert.deepEqual(after.rows,original.rows);
      console.log('PASS historical witnessed ledger adoption after original partial handover, stale proof denial, exact replay, no double opening or reservation');
      const tr=ok(await actApi(witness,'/inventory-transfers',{sourceLocationId:from,destinationLocationId:to,
        reason:'Verified branch transfer',lines:[{productId:cleanProduct,requestedBase:2}]}));
      const trLine=(await admin.query('SELECT id FROM branch_transfer_lines WHERE shop_id=$1 AND transfer_id=$2',[cleanShop,tr.transferId])).rows[0].id;
      const approved=ok(await actApi(owner,'/inventory-transfers/'+tr.transferId+'/approve',{expectedRevision:tr.revision,
        lines:[{lineId:trLine,approvedBase:2}]}));
      const dispatched=ok(await actApi(witness,'/inventory-transfers/'+tr.transferId+'/dispatch',{expectedRevision:approved.revision,
        lines:[{lineId:trLine,dispatchBase:2}]}));
      const transit=await admin.query(`SELECT (SELECT sum(physical_base)::int FROM location_stock WHERE shop_id=$1) AS local,
        (SELECT sum(dispatched_base-accepted_base-quarantined_base-lost_base-return_received_base)::int FROM branch_transfer_lines WHERE shop_id=$1) AS in_transit,
        stock_on_hand::int AS global,reserved_pieces::int AS reserved FROM catalog_products WHERE shop_id=$1`,[cleanShop]);
      assert.deepEqual(transit.rows[0],{local:9,in_transit:2,global:11,reserved:2});
      ok(await actApi(witness,'/inventory-transfers/'+tr.transferId+'/receipts',{expectedRevision:dispatched.revision,
        inspectionEvidence:'Two physical pieces arrived',lines:[{lineId:trLine,acceptedBase:2,quarantinedBase:0,lostBase:0,returnedBase:0}]}));
      if(process.env.AGENT_D_HISTORICAL_TRANSFER_QA==='YES'){
        const snapshot=async()=> (await admin.query(`SELECT
          (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
          (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) events,
          (SELECT count(*)::int FROM branch_transfer_events WHERE shop_id=$1) transfers,
          (SELECT count(*)::int FROM line_location_reservations WHERE shop_id=$1) claims`,[cleanShop])).rows[0];
        const before=await snapshot();
        await admin.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1",[cleanShop]);
        const proof=await historicalProof(4,5,6);
        // Fixture-only privileged corruption of immutable original event JSON
        // proves that identical aggregate quantities alone cannot activate.
        const ev=(await admin.query("SELECT id,event_detail FROM branch_transfer_events WHERE shop_id=$1 AND transfer_id=$2 AND action='RECEIVE'",[cleanShop,tr.transferId])).rows[0];
        await admin.query("UPDATE branch_transfer_events SET event_detail=jsonb_set(event_detail,'{lines,0,acceptedBase}','1'::jsonb) WHERE shop_id=$1 AND id=$2",[cleanShop,ev.id]);
        try{
          const denied=await actApi(owner,'/inventory-cutover/activate',proof);
          assert.equal(denied.statusCode,409,denied.body);
          assert.match(denied.body,/G16_OPENING_HISTORICAL_TRANSFER_HOLD/);
        }finally{await admin.query('UPDATE branch_transfer_events SET event_detail=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,ev.id,ev.event_detail]);}
        const k=key();
        assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',proof,k)).mode,'ACTIVE');
        assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',proof,k)).replayed,true);
        assert.deepEqual(await snapshot(),before);
        console.log('PASS original completed transfer re-certification, tampered receipt denial, no duplicate stock');
      }
      ok(await actApi(owner,'/orders/'+invoiceId+'/handovers',{items:[{invoiceLineId:line,quantity:'2'}],handedOverOn:'2026-11-20'}));
      const final=await admin.query(`SELECT p.stock_on_hand::int AS global,p.reserved_pieces::int AS reserved,
        (SELECT sum(physical_base)::int FROM location_stock WHERE shop_id=p.shop_id) AS physical,
        (SELECT sum(reserved_base)::int FROM location_stock WHERE shop_id=p.shop_id) AS local_reserved,
        (SELECT issue_branch_id FROM invoices WHERE shop_id=p.shop_id AND id=$2) AS issue_branch
        FROM catalog_products p WHERE p.shop_id=$1`,[cleanShop,invoiceId]);
      assert.deepEqual(final.rows[0],{global:9,reserved:0,physical:9,local_reserved:0,issue_branch:cleanBranch});
      if(process.env.AGENT_D_CLOSED_RESERVATION_QA==='YES'){
        assert.equal(process.env.AGENT_D_HISTORICAL_TRANSFER_QA,'YES');
        await admin.query(await readFile(new URL('../sql/candidates/g16_closed_reservation_proof_read_UNNUMBERED.sql',import.meta.url),'utf8'));
        const canceled=ok(await actApi(owner,'/orders',{sourceLocationId:from,customer:{name:'Closed QA',phone:'01712345678'},
          lines:[{description:'Clean PCS',quantity:'1',unitPriceMinor:100,productId:cleanProduct,requiresDelivery:true}],
          handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-12-01',initialPayments:[]}));
        const canceledLine=canceled.order.lineItems[0].id;
        ok(await actApi(owner,'/orders/'+canceled.order.invoiceId+'/cancel',{reason:'Synthetic original unpaid cancellation'}));
        const snapshot=async()=> (await admin.query(`SELECT
          (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
          (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) events,
          (SELECT count(*)::int FROM line_location_reservations WHERE shop_id=$1) claims`,[cleanShop])).rows[0];
        const original=await snapshot();
        await admin.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1",[cleanShop]);
        const proof=await historicalProof(5,3,6,0,9);
        const ev=(await admin.query("SELECT id,actor_user_id FROM location_stock_events WHERE shop_id=$1 AND source_id=$2 AND source_kind='RELEASE'",[cleanShop,canceledLine])).rows[0];
        await admin.query('UPDATE location_stock_events SET actor_user_id=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,ev.id,witness]);
        try{
          const denied=await actApi(owner,'/inventory-cutover/activate',proof);
          assert.equal(denied.statusCode,409,denied.body);
          assert.match(denied.body,/G16_OPENING_HISTORICAL_CLOSED_RESERVATION_HOLD/);
        }finally{await admin.query('UPDATE location_stock_events SET actor_user_id=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,ev.id,ev.actor_user_id]);}
        const k=key();
        assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',proof,k)).mode,'ACTIVE');
        assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',proof,k)).replayed,true);
        assert.deepEqual(await snapshot(),original);
        console.log('PASS completed and canceled original reservation certification, substituted actor denial and no reposting');
        if(process.env.AGENT_D_HISTORICAL_PROCUREMENT_QA==='YES'){
          await admin.query(await readFile(new URL('../sql/candidates/g16_historical_procurement_proof_read_UNNUMBERED.sql',import.meta.url),'utf8'));
          const get=(path:string)=>fastify.inject({method:'GET',url:'/api/shops/'+cleanShop+path,headers:{cookie:'ozzyl_session='+tokens.get(owner),'x-ozzyl-client':'1'}});
          const supplier=ok(await actApi(owner,'/suppliers',{name:'Historical receiving QA'})).supplier;
          const po=ok(await actApi(owner,'/purchases',{supplierId:supplier.id,reference:'Historical QA',lines:[{productId:cleanProduct,packageLabel:'Piece',packQuantity:'2',contentQuantity:'1',unitCostMinor:100}]})).orderId;
          ok(await actApi(owner,'/purchases/'+po+'/confirm',{}));
          const order=ok(await get('/purchases/'+po)).order;
          const grn=ok(await actApi(owner,'/purchases/'+po+'/receipts',{destinationLocationId:from,lines:[{purchaseOrderLineId:order.lines[0].purchaseOrderLineId,receivePacks:'2'}]}));
          const payables=ok(await get('/purchases/'+po+'/payables')).payables;
          const lineId=payables.find((p:any)=>p.payableId===grn.payableId).lines[0].receiptLineId;
          const returned=ok(await actApi(owner,'/purchase-payables/'+grn.payableId+'/returns',{purchaseReceiptLineId:lineId,returnBaseUnits:'2',reason:'Synthetic complete supplier physical return'}));
          assert.equal(returned.returnedLocationId,from);
          const before=await snapshot();
          await admin.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1",[cleanShop]);
          const proof=await historicalProof(6,3,6,0,9);
          const event=(await admin.query("SELECT id,actor_user_id FROM location_stock_events WHERE shop_id=$1 AND source_id=$2 AND source_kind='GRN'",[cleanShop,lineId])).rows[0];
          await admin.query('UPDATE location_stock_events SET actor_user_id=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,event.id,witness]);
          try{
            const denied=await actApi(owner,'/inventory-cutover/activate',proof);
            assert.equal(denied.statusCode,409,denied.body);
            assert.match(denied.body,/G16_OPENING_HISTORICAL_PROCUREMENT_HOLD/);
          }finally{await admin.query('UPDATE location_stock_events SET actor_user_id=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,event.id,event.actor_user_id]);}
          const idem=key();
          assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',proof,idem)).mode,'ACTIVE');
          assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',proof,idem)).replayed,true);
          assert.deepEqual(await snapshot(),before);
          console.log('PASS exact original historical GRN and supplier return, substituted actor denial, reactivation without posting');
        }
        if(process.env.AGENT_D_REMOTE_HISTORY_QA==='YES'){
          for(const [file,marker] of [
            ['agent_d_g16_cross_branch_order_UNNUMBERED.sql','g16_cross_branch_order_admitted()'],
            ['agent_d_g16_cross_branch_partial_return_UNNUMBERED.sql','g16_cross_branch_partial_return_ready()'],
            ['agent_d_g16_cashier_remote_pickup_UNNUMBERED.sql','g16_cashier_remote_pickup_ready()'],
            ['agent_d_g16_all_remote_issue_UNNUMBERED.sql','g16_all_remote_issue_ready()']
          ]){
            if(!(await admin.query("SELECT to_regprocedure($1) IS NOT NULL ready",['public.'+marker])).rows[0].ready)
              await admin.query(await readFile(new URL('../sql/candidates/'+file,import.meta.url),'utf8'));
          }
          const remoteDraft={branchId:cleanBranch,sourceLocationId:from,
            customer:{name:'Remote history QA',phone:'01712345678'},
            lines:[{description:'Clean PCS',quantity:'1',unitPriceMinor:100,productId:cleanProduct,requiresDelivery:true}],
            lineSources:[{lineNo:1,sourceLocationId:to}],handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-12-01',initialPayments:[]};
          const remote=ok(await actApi(owner,'/orders',remoteDraft));
          const remoteId=remote.order.invoiceId,remoteLine=remote.order.lineItems[0].id;
          const handed=ok(await actApi(owner,'/orders/'+remoteId+'/handovers',
            {items:[{invoiceLineId:remoteLine,quantity:'1'}],handedOverOn:'2026-11-20'}));
          const remoteVoid=ok(await actApi(owner,'/orders',remoteDraft));
          ok(await actApi(owner,'/orders/'+remoteVoid.order.invoiceId+'/cancel',{reason:'Remote original cancellation'}));
          const exact=await snapshot();
          await admin.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1",[cleanShop]);
          const remoteProof=await historicalProof(process.env.AGENT_D_HISTORICAL_PROCUREMENT_QA==='YES'?7:6,3,5,0,8);
          // Fixture-only attribution corruption: quantities and movements unchanged.
          await admin.query('UPDATE invoice_handovers SET handover_branch_id=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,handed.newHandoverId,cleanBranch]);
          try{
            const denied=await actApi(owner,'/inventory-cutover/activate',remoteProof);
            assert.equal(denied.statusCode,409,denied.body);
            assert.match(denied.body,/G16_OPENING_HISTORICAL_CLOSED_RESERVATION_HOLD/);
          }finally{
            await admin.query('UPDATE invoice_handovers SET handover_branch_id=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,handed.newHandoverId,destinationBranch]);
          }
          const remoteKey=key();
          assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',remoteProof,remoteKey)).mode,'ACTIVE');
          assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',remoteProof,remoteKey)).replayed,true);
          assert.deepEqual(await snapshot(),exact);
          console.log('PASS all-remote original fulfilled and voided historical proof, wrong handover branch denied, exact reactivation without reposting');
          if(process.env.AGENT_D_REMOTE_RETURN_HISTORY_QA==='YES'){
            await admin.query(await readFile(new URL('../sql/candidates/g16_historical_customer_return_proof_read_UNNUMBERED.sql',import.meta.url),'utf8'));
            const nextEpoch=async()=>Number((await admin.query('SELECT epoch FROM g16_shop_authority WHERE shop_id=$1',[cleanShop])).rows[0].epoch)+1;
            const today=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
            const two={...remoteDraft,lines:[{...remoteDraft.lines[0],quantity:'2'}]};
            const pending=ok(await actApi(owner,'/orders',two));
            const pendingId=pending.order.invoiceId,pendingLine=pending.order.lineItems[0].id;
            const ph=ok(await actApi(owner,'/orders/'+pendingId+'/handovers',{items:[{invoiceLineId:pendingLine,quantity:'1'}],handedOverOn:today}));
            const beforeOpen=await snapshot();
            await admin.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1",[cleanShop]);
            const openProof=await historicalProof(await nextEpoch(),3,4,1,7,pendingLine,to);
            await admin.query('UPDATE invoice_handovers SET handover_branch_id=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,ph.newHandoverId,cleanBranch]);
            try{
              const denied=await actApi(owner,'/inventory-cutover/activate',openProof);
              assert.equal(denied.statusCode,409,denied.body);
              assert.match(denied.body,/G16_OPENING_ORIGINAL_RESERVATION_MISMATCH/);
            }finally{
              await admin.query('UPDATE invoice_handovers SET handover_branch_id=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,ph.newHandoverId,destinationBranch]);
            }
            assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',openProof)).mode,'ACTIVE');
            assert.deepEqual(await snapshot(),beforeOpen);
            const returned=ok(await actApi(owner,'/orders/'+pendingId+'/returns',{scope:'FULL_RETURN',confirmed:true,reason:'Original remote full return',expectedCreditMinor:200,refundAmountMinor:0,
              receivedItems:[{invoiceLineId:pendingLine,quantity:'1',inspected:true,returnLocationId:to}]}));
            assert.equal(returned.physicalRestockedPieces,1);
            const partial=ok(await actApi(owner,'/orders',two)),pid=partial.order.invoiceId,pl=partial.order.lineItems[0].id;
            const hp=ok(await actApi(owner,'/orders/'+pid+'/handovers',{items:[{invoiceLineId:pl,quantity:'1'}],handedOverOn:today}));
            const rb={scope:'PARTIAL_ITEMS',confirmed:true,reason:'Original remote partial return',expectedCreditBeforeMinor:0,expectedCreditMinor:100,refundAmountMinor:0};
            ok(await actApi(owner,'/orders/'+pid+'/returns',{...rb,returnLocationId:to,items:[{invoiceLineId:pl,quantity:'1',receivedQuantity:'1',inspected:true,restockable:true}]}));
            assert.equal(ok(await actApi(owner,'/orders/'+pid+'/returns',{...rb,expectedCreditBeforeMinor:100,items:[{invoiceLineId:pl,quantity:'1',receivedQuantity:'0',inspected:false,restockable:false}]})).allReturned,true);
            const beforeReturns=await snapshot();
            await admin.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1",[cleanShop]);
            const returnProof=await historicalProof(await nextEpoch(),3,5,0,8);
            // Preserve physical counts and finance while simulating a bad original source.
            await admin.query('UPDATE invoice_handovers SET handover_branch_id=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,hp.newHandoverId,cleanBranch]);
            try{
              const denied=await actApi(owner,'/inventory-cutover/activate',returnProof);
              assert.equal(denied.statusCode,409,denied.body);
              assert.match(denied.body,/G16_OPENING_HISTORICAL_CUSTOMER_RETURN_HOLD/);
            }finally{
              await admin.query('UPDATE invoice_handovers SET handover_branch_id=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,hp.newHandoverId,destinationBranch]);
            }
            const keyReturn=key();
            assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',returnProof,keyReturn)).mode,'ACTIVE');
            assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',returnProof,keyReturn)).replayed,true);
            assert.deepEqual(await snapshot(),beforeReturns);
            console.log('PASS remote outstanding reservation and returned original full/partial history, actual physical branch denial and no duplicate stock');
          }
        }
      }
    });
    if(process.env.AGENT_D_ORIGIN_RECOVERY_QA==='YES')await pass('source-only cashier sees redacted pending reverse custody and can receive after destination revoke',async()=>{
      const metadata=async()=> (await admin.query(`SELECT p.oid::regprocedure::text signature,p.proowner::text,p.proacl::text,p.prosecdef,p.proconfig
        FROM pg_proc p WHERE p.oid IN('public.g16_serial_apply_exact_transfer(uuid,uuid,uuid,text,text)'::regprocedure,
        'public.g16_pharmacy_apply_exact_transfer(uuid,uuid,uuid,text,text)'::regprocedure) ORDER BY signature`)).rows;
      const oldMetadata=await metadata();
      if(!(await admin.query("SELECT to_regprocedure('public.g16_reverse_origin_custody_ready()') IS NOT NULL AS ready")).rows[0].ready)
        await admin.query(await readFile(new URL('../sql/candidates/agent_d_g16_reverse_origin_custody_UNNUMBERED.sql',import.meta.url),'utf8'));
      assert.deepEqual(await metadata(),oldMetadata);
      const tr=ok(await actApi(witness,'/inventory-transfers',{sourceLocationId:from,destinationLocationId:to,
        reason:'Synthetic reverse recovery fixture',lines:[{productId:cleanProduct,requestedBase:1}]}));
      const path='/inventory-transfers/'+tr.transferId;
      const lid=(await admin.query('SELECT id FROM branch_transfer_lines WHERE shop_id=$1 AND transfer_id=$2',[cleanShop,tr.transferId])).rows[0].id;
      const approved=ok(await actApi(owner,path+'/approve',{expectedRevision:tr.revision,lines:[{lineId:lid,approvedBase:1}]}));
      const dispatched=ok(await actApi(witness,path+'/dispatch',{expectedRevision:approved.revision,lines:[{lineId:lid,dispatchBase:1}]}));
      const returned=ok(await actApi(witness,path+'/receipts',{expectedRevision:dispatched.revision,inspectionEvidence:'Original return to source inspected',lines:[{lineId:lid,acceptedBase:0,quarantinedBase:0,lostBase:0,returnedBase:1}]}));
      const get=(user:string,route:string)=>fastify.inject({method:'GET',url:'/api/shops/'+cleanShop+route,headers:{cookie:'ozzyl_session='+tokens.get(user),'x-ozzyl-client':'1'}});
      const balance=async()=> (await admin.query(`SELECT stock_on_hand::int global,
        (SELECT sum(physical_base)::int FROM location_stock WHERE shop_id=$1 AND product_id=$2) physical,
        (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) events
        FROM catalog_products WHERE shop_id=$1 AND id=$2`,[cleanShop,cleanProduct])).rows[0];
      const before=await balance();assert.equal(before.global,before.physical+1);
      const g=ok(await actApi(owner,'/branches/'+destinationBranch+'/grants/'+witness,{active:false,expectedRevision:1},key(),'PUT'));
      const list=ok(await get(witness,'/inventory-transfers'));
      assert.ok(!list.transfers.some((x:any)=>x.id===tr.transferId));
      const redacted=list.originRecoveries.find((x:any)=>x.id===tr.transferId);
      assert.ok(redacted);assert.equal(redacted.originRecoveryOnly,true);assert.equal(redacted.destinationCode,null);assert.equal(redacted.inTransitBase,'1');
      assert.equal((await get(witness,path)).statusCode,403);
      const only=ok(await get(witness,path+'?originRecovery=1'));
      assert.deepEqual(Object.keys(only.transfer).sort(),['id','revision','status']);
      assert.deepEqual(only.events,[]);assert.equal(only.originRecoveryOnly,true);
      assert.equal(only.lines.length,1);assert.equal(only.lines[0].returnInTransitBase,1);
      assert.equal(only.lines[0].forwardInTransitBase,0);
      assert.equal((await get(foreignOwner,path+'?originRecovery=1')).statusCode,403);
      const body={expectedRevision:returned.revision,inspectionEvidence:'Physically received original reverse custody',lines:[{lineId:lid,receivedBackBase:1}]};
      const idem=key();
      const receive=ok(await actApi(witness,path+'/return-receipts',body,idem));assert.equal(receive.status,'RECEIVED');
      assert.equal(ok(await actApi(witness,path+'/return-receipts',body,idem)).replayed,true);
      const after=await balance();assert.equal(after.global,before.global);assert.equal(after.physical,after.global);assert.equal(after.events,before.events+1);
      assert.ok(!ok(await get(witness,'/inventory-transfers')).originRecoveries.some((x:any)=>x.id===tr.transferId));
      assert.equal((await get(witness,path+'?originRecovery=1')).statusCode,409);
      ok(await actApi(owner,'/branches/'+cleanBranch+'/grants/'+witness,{active:false,expectedRevision:1},key(),'PUT'));
      assert.equal((await get(witness,path+'?originRecovery=1')).statusCode,403);
      assert.equal((await actApi(witness,path+'/return-receipts',body,idem)).statusCode,403);
      ok(await actApi(owner,'/branches/'+cleanBranch+'/grants/'+witness,{active:true,expectedRevision:2},key(),'PUT'));
      ok(await actApi(owner,'/branches/'+destinationBranch+'/grants/'+witness,{active:true,expectedRevision:2},key(),'PUT'));
    });
    if(process.env.AGENT_D_QUARANTINE_QA==='YES'){
      assert.equal(process.env.A00_COMBINED_DISPOSABLE_QA,'YES');
      if(process.env.A00_FINAL_COMBINED_QA==='YES') assert.ok((await admin.query("SELECT to_regclass('public.g16_pcs_quarantine_events') AS ready")).rows[0].ready,'combined PCS quarantine candidate must already be installed');
      else await admin.query(await readFile(new URL('../sql/candidates/g16_pcs_quarantine_UNNUMBERED.sql',import.meta.url),'utf8'));
      const qaLoc=ok(await actApi(owner,'/inventory-locations',{branchId:cleanBranch,
        code:'QA-HOLD',name:'QA quarantine',kind:'QUARANTINE'})).locationId;
      const revisions=async(loc:string)=>Number((await admin.query(
        'SELECT revision FROM location_stock WHERE shop_id=$1 AND location_id=$2 AND product_id=$3',
        [cleanShop,loc,cleanProduct])).rows[0]?.revision??0);
      const body=async(sourceLocationId:string,destinationLocationId:string,action:string,quantityBase:number,originHoldId?:string)=>({
        productId:cleanProduct,sourceLocationId,destinationLocationId,action,quantityBase,
        sourceRevision:await revisions(sourceLocationId),destinationRevision:await revisions(destinationLocationId),
        inspectionEvidence:'Synthetic inspected PCS evidence',...(originHoldId?{originHoldId}:{})});
      const path='/inventory-quarantine';
      let holdId='',expiryId='';
      const before=await admin.query('SELECT count(*)::int n FROM stock_movements WHERE shop_id=$1',[cleanShop]);
      await pass('owner-only quarantine with replay and stale revision protection',async()=>{
        const hold=await body(from,qaLoc,'HOLD_DAMAGE',2);
        assert.equal((await actApi(witness,path,hold)).statusCode,403);
        assert.equal((await actApi(owner,path,{...hold,quantityBase:100})).statusCode,409);
        const idem=key();
        const results=await Promise.all([actApi(owner,path,hold,idem),actApi(owner,path,hold,idem)]);
        holdId=ok(results[0]).eventId;assert.equal(ok(results[1]).eventId,holdId);
        assert.equal((await actApi(owner,path,hold)).statusCode,409);
      });
      await pass('expiry quarantine, inspected partial/full release and over-release denial',async()=>{
        assert.equal((await actApi(owner,path,await body(to,qaLoc,'HOLD_EXPIRY',1))).statusCode,409);
        expiryId=ok(await actApi(owner,path,await body(from,qaLoc,'HOLD_EXPIRY',1))).eventId;
        assert.equal((await actApi(owner,path,await body(qaLoc,from,'RELEASE',1,expiryId))).statusCode,409);
        ok(await actApi(owner,path,await body(qaLoc,from,'RELEASE',1,holdId)));
        const last=await body(qaLoc,from,'RELEASE',1,holdId);
        const pair=await Promise.all([actApi(owner,path,last),actApi(owner,path,last)]);
        assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,409]);
        assert.equal((await actApi(owner,path,await body(qaLoc,from,'RELEASE',1,holdId))).statusCode,409);
      });
      await pass('quarantine conserves canonical stock and existing reservations remain protected',async()=>{
        const state=await admin.query(`SELECT stock_on_hand::int physical,reserved_pieces::int reserved,
          (SELECT sum(physical_base)::int FROM location_stock WHERE shop_id=$1) AS local,
          (SELECT physical_base::int FROM location_stock WHERE shop_id=$1 AND location_id=$2) AS quarantine,
          (SELECT count(*)::int FROM g16_pcs_quarantine_events WHERE shop_id=$1) AS receipts
          FROM catalog_products WHERE shop_id=$1`,[cleanShop,qaLoc]);
        assert.deepEqual(state.rows[0],{physical:9,reserved:0,local:9,quarantine:1,receipts:4});
        assert.deepEqual((await admin.query('SELECT count(*)::int n FROM stock_movements WHERE shop_id=$1',[cleanShop])).rows,before.rows);
        const acl=(await admin.query("SELECT has_table_privilege('ozzyl_app','g16_pcs_quarantine_events','INSERT') AS app_insert,has_table_privilege('g16_writer','g16_pcs_quarantine_events','UPDATE') AS writer_update,has_table_privilege('g16_writer','g16_pcs_quarantine_events','DELETE') AS writer_delete")).rows[0];
        assert.deepEqual(acl,{app_insert:false,writer_update:false,writer_delete:false});
        const qty=(await admin.query('SELECT physical_base::int n FROM location_stock WHERE shop_id=$1 AND location_id=$2 AND product_id=$3',[cleanShop,from,cleanProduct])).rows[0].n;
        const reservation=ok(await actApi(owner,'/orders',{sourceLocationId:from,customer:{name:'QA',phone:'01712345678'},
          lines:[{description:'Clean PCS',quantity:String(qty),unitPriceMinor:100,productId:cleanProduct,requiresDelivery:true}],
          handoverMethod:'PICKUP_LATER',expectedDeliveryOn:'2026-12-01',initialPayments:[]}));
        assert.ok(reservation.order.invoiceId);
        assert.equal((await actApi(owner,path,await body(from,qaLoc,'HOLD_INSPECTION',1))).statusCode,409);
      });
      await pass('original transfer quarantine is released only to actual receiving location with exact event receipt',async()=>{
        const tr=ok(await actApi(witness,'/inventory-transfers',{sourceLocationId:to,destinationLocationId:from,
          reason:'Inspected original transfer quarantine',lines:[{productId:cleanProduct,requestedBase:1}]}));
        const trLine=(await admin.query('SELECT id FROM branch_transfer_lines WHERE shop_id=$1 AND transfer_id=$2',[cleanShop,tr.transferId])).rows[0].id;
        const approve=ok(await actApi(owner,'/inventory-transfers/'+tr.transferId+'/approve',{
          expectedRevision:tr.revision,lines:[{lineId:trLine,approvedBase:1}]}));
        const dispatch=ok(await actApi(witness,'/inventory-transfers/'+tr.transferId+'/dispatch',{
          expectedRevision:approve.revision,lines:[{lineId:trLine,dispatchBase:1}]}));
        ok(await actApi(witness,'/inventory-transfers/'+tr.transferId+'/receipts',{
          expectedRevision:dispatch.revision,inspectionEvidence:'One piece held for inspection',quarantineLocationId:qaLoc,
          lines:[{lineId:trLine,acceptedBase:0,quarantinedBase:1,lostBase:0,returnedBase:0}]}));
        const originTransferEventId=(await admin.query("SELECT id FROM branch_transfer_events WHERE shop_id=$1 AND transfer_id=$2 AND action='RECEIVE'",[cleanShop,tr.transferId])).rows[0].id;
        const release={...await body(qaLoc,from,'RELEASE',1),originTransferEventId};
        assert.equal((await actApi(owner,path,{...release,originHoldId:holdId})).statusCode,409);
        assert.equal((await actApi(owner,path,{...release,originTransferEventId:randomUUID()})).statusCode,409);
        ok(await actApi(owner,path,release));
        assert.equal((await actApi(owner,path,{...await body(qaLoc,from,'RELEASE',1),originTransferEventId})).statusCode,409);
        const history=await fastify.inject({method:'GET',url:'/api/shops/'+cleanShop+path,
          headers:{cookie:'ozzyl_session='+tokens.get(owner),'x-ozzyl-client':'1'}});
        assert.equal(ok(history).transferHolds.find((x:any)=>x.id===originTransferEventId).remainingBase,'0');
        const q=(await admin.query('SELECT physical_base::int n FROM location_stock WHERE shop_id=$1 AND location_id=$2 AND product_id=$3',[cleanShop,qaLoc,cleanProduct])).rows[0].n;
        assert.equal(q,1,'expired stock remains quarantined');
      });
      if(process.env.AGENT_D_DISPOSAL_QA==='YES'){
        assert.equal(process.env.A00_FINAL_COMBINED_QA,'YES');
        if(!(await admin.query("SELECT EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.g16_pcs_quarantine_events'::regclass AND attname='stock_movement_id' AND NOT attisdropped) AS ready")).rows[0].ready) await admin.query(await readFile(new URL('../sql/candidates/g16_original_pcs_disposal_UNNUMBERED.sql',import.meta.url),'utf8'));
        await pass('explicit original expiry disposal: owner only, stale/foreign origin denial, concurrent replay, canonical COGS evidence',async()=>{
          const dispose=await body(qaLoc,qaLoc,'DISPOSE',1,expiryId);
          assert.equal((await actApi(witness,path,dispose)).statusCode,403);
          assert.equal((await actApi(owner,path,{...dispose,originHoldId:randomUUID()})).statusCode,409);
          assert.equal((await actApi(owner,path,{...dispose,destinationRevision:dispose.destinationRevision+1})).statusCode,409);
          assert.equal((await actApi(owner,path,{...dispose,quantityBase:2})).statusCode,409);
          const idem=key(),pair=await Promise.all([actApi(owner,path,dispose,idem),actApi(owner,path,dispose,idem)]);
          const a=ok(pair[0]),b=ok(pair[1]);
          assert.equal(a.eventId,b.eventId);assert.equal(a.stockMovementId,b.stockMovementId);
          assert.equal(a.valuationStatus,'REVIEW_REQUIRED');assert.equal(a.moneyPosted,false);
          assert.equal((await actApi(owner,path,await body(qaLoc,qaLoc,'DISPOSE',1,expiryId))).statusCode,409);
          const evidence=(await admin.query(`SELECT m.kind,m.delta_pieces::int qty,m.location_id,
            e.delta_physical_base::int local_delta,c.physical_base::int valued_delta,c.cost_minor,
            p.stock_on_hand::int physical,p.reserved_pieces::int reserved,
            v.on_hand_base::int valued,
            (SELECT sum(physical_base)::int FROM location_stock WHERE shop_id=m.shop_id AND product_id=m.product_id) local
            FROM g16_pcs_quarantine_events q JOIN stock_movements m ON m.shop_id=q.shop_id AND m.id=q.stock_movement_id
            JOIN location_stock_events e ON e.shop_id=q.shop_id AND e.source_id=q.id
            JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id
            JOIN cogs_product_valuations v ON v.shop_id=m.shop_id AND v.product_id=m.product_id
            JOIN catalog_products p ON p.shop_id=m.shop_id AND p.id=m.product_id
            WHERE q.shop_id=$1 AND q.id=$2`,[cleanShop,a.eventId])).rows[0];
          assert.deepEqual(evidence,{kind:'DAMAGE',qty:-1,location_id:qaLoc,local_delta:-1,valued_delta:-1,cost_minor:null,physical:8,reserved:2,valued:8,local:8});
          const acl=(await admin.query("SELECT has_function_privilege('ozzyl_app','g16_dispose_original_pcs_quarantine(uuid,uuid,text,uuid,uuid,bigint,bigint,uuid,uuid,text)','EXECUTE') app_exec,has_table_privilege('g16_writer','g16_pcs_quarantine_events','UPDATE') executor_update")).rows[0];
          assert.deepEqual(acl,{app_exec:false,executor_update:false});
        });
        await pass('released and disposed hold quantities share one cap',async()=>{
          const hold=ok(await actApi(owner,path,await body(from,qaLoc,'HOLD_DAMAGE',1)));
          const disposition=await body(qaLoc,qaLoc,'DISPOSE',1,hold.eventId);
          const release=await body(qaLoc,from,'RELEASE',1,hold.eventId);
          const pair=await Promise.all([actApi(owner,path,disposition),actApi(owner,path,release)]);
          assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,409]);
          const state=ok(await fastify.inject({method:'GET',url:'/api/shops/'+cleanShop+path,headers:{cookie:'ozzyl_session='+tokens.get(owner),'x-ozzyl-client':'1'}}));
          assert.equal(state.events.find((x:any)=>x.id===hold.eventId).remainingBase,'0');
          assert.equal(state.disposalAvailable,true);
          assert.equal((await actApi(owner,path,await body(qaLoc,from,'RELEASE',1,hold.eventId))).statusCode,409);
        });
        await pass('transfer receipt disposal requires exact original quarantine event and preserves rollback on missing valuation evidence',async()=>{
          const tr=ok(await actApi(witness,'/inventory-transfers',{sourceLocationId:to,destinationLocationId:from,
            reason:'Synthetic transfer custody disposal',lines:[{productId:cleanProduct,requestedBase:1}]}));
          const line=(await admin.query('SELECT id FROM branch_transfer_lines WHERE shop_id=$1 AND transfer_id=$2',[cleanShop,tr.transferId])).rows[0].id;
          const approved=ok(await actApi(owner,'/inventory-transfers/'+tr.transferId+'/approve',{expectedRevision:tr.revision,lines:[{lineId:line,approvedBase:1}]}));
          const dispatched=ok(await actApi(witness,'/inventory-transfers/'+tr.transferId+'/dispatch',{expectedRevision:approved.revision,lines:[{lineId:line,dispatchBase:1}]}));
          ok(await actApi(witness,'/inventory-transfers/'+tr.transferId+'/receipts',{expectedRevision:dispatched.revision,inspectionEvidence:'Synthetic damaged part received',quarantineLocationId:qaLoc,
            lines:[{lineId:line,acceptedBase:0,quarantinedBase:1,lostBase:0,returnedBase:0}]}));
          const originTransferEventId=(await admin.query("SELECT id FROM branch_transfer_events WHERE shop_id=$1 AND transfer_id=$2 AND action='RECEIVE'",[cleanShop,tr.transferId])).rows[0].id;
          const dispose={...await body(qaLoc,qaLoc,'DISPOSE',1),originTransferEventId};
          const snapshot=async()=> (await admin.query(`SELECT stock_on_hand,reserved_pieces,
            (SELECT physical_base FROM location_stock WHERE shop_id=$1 AND location_id=$2 AND product_id=$3) shelf,
            (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
            (SELECT count(*)::int FROM g16_pcs_quarantine_events WHERE shop_id=$1) receipts
            FROM catalog_products WHERE shop_id=$1 AND id=$3`,[cleanShop,qaLoc,cleanProduct])).rows[0];
          const before=await snapshot();
          // Only this disposable QA database: simulate the original nonblocking
          // valuation sidecar failing to emit evidence, then restore immediately.
          await admin.query('ALTER TABLE stock_movements DISABLE TRIGGER cogs_nonblocking_after_stock_event');
          try{
            const denied=await actApi(owner,path,dispose);
            assert.equal(denied.statusCode,409,denied.body);
            assert.match(denied.body,/G16_PCS_DISPOSAL_COST_EVIDENCE_REQUIRED/);
            assert.deepEqual(await snapshot(),before);
          }finally{await admin.query('ALTER TABLE stock_movements ENABLE TRIGGER cogs_nonblocking_after_stock_event');}
          ok(await actApi(owner,path,dispose));
          assert.equal((await actApi(owner,path,{...await body(qaLoc,from,'RELEASE',1),originTransferEventId})).statusCode,409);
          const history=ok(await fastify.inject({method:'GET',url:'/api/shops/'+cleanShop+path,headers:{cookie:'ozzyl_session='+tokens.get(owner),'x-ozzyl-client':'1'}}));
          assert.equal(history.transferHolds.find((e:any)=>e.id===originTransferEventId).remainingBase,'0');
          assert.ok(history.events.some((e:any)=>e.action==='DISPOSE'&&e.originTransferEventId===originTransferEventId&&e.stockMovementId));
        });
        if(process.env.AGENT_D_HISTORICAL_QUARANTINE_QA==='YES'){
          assert.equal(process.env.AGENT_D_HISTORICAL_PROCUREMENT_QA,'YES');
          await admin.query(await readFile(new URL('../sql/candidates/g16_historical_quarantine_proof_read_UNNUMBERED.sql',import.meta.url),'utf8'));
          await pass('original historical inventory quarantine and transfer disposal activate without any new stock or reservation',async()=>{
            // The quarantine is in the receiving branch, not the dispatch branch.
            // Leave one actually received inspection item in that location.
            const pending=ok(await actApi(witness,'/inventory-transfers',{sourceLocationId:to,destinationLocationId:from,
              reason:'Historical dynamic quarantine count',lines:[{productId:cleanProduct,requestedBase:1}]}));
            const pendingLine=(await admin.query('SELECT id FROM branch_transfer_lines WHERE shop_id=$1 AND transfer_id=$2',[cleanShop,pending.transferId])).rows[0].id;
            const pa=ok(await actApi(owner,'/inventory-transfers/'+pending.transferId+'/approve',{expectedRevision:pending.revision,lines:[{lineId:pendingLine,approvedBase:1}]}));
            const pd=ok(await actApi(witness,'/inventory-transfers/'+pending.transferId+'/dispatch',{expectedRevision:pa.revision,lines:[{lineId:pendingLine,dispatchBase:1}]}));
            ok(await actApi(witness,'/inventory-transfers/'+pending.transferId+'/receipts',{expectedRevision:pd.revision,inspectionEvidence:'Physical inspection pending',quarantineLocationId:qaLoc,
              lines:[{lineId:pendingLine,acceptedBase:0,quarantinedBase:1,lostBase:0,returnedBase:0}]}));
            const snapshot=async()=> (await admin.query(`SELECT stock_on_hand::int AS physical,reserved_pieces::int AS reserved,
              (SELECT count(*)::int FROM stock_movements WHERE shop_id=$1) movements,
              (SELECT count(*)::int FROM location_stock_events WHERE shop_id=$1) events,
              (SELECT count(*)::int FROM g16_pcs_quarantine_events WHERE shop_id=$1) receipts,
              (SELECT count(*)::int FROM line_location_reservations WHERE shop_id=$1) claims
              FROM catalog_products WHERE shop_id=$1 AND id=$2`,[cleanShop,cleanProduct])).rows[0];
            if(process.env.AGENT_D_HISTORICAL_COUNT_LOSS_QA==='YES'){
              await admin.query(await readFile(new URL('../sql/candidates/g16_historical_cycle_count_proof_read_UNNUMBERED.sql',import.meta.url),'utf8'));
              const snap=ok(await fastify.inject({method:'GET',url:'/api/shops/'+cleanShop+'/stock-counts/products/'+cleanProduct+'/snapshot?locationId='+to,
                headers:{cookie:'ozzyl_session='+tokens.get(owner),'x-ozzyl-client':'1'}}));
              const count=ok(await actApi(owner,'/stock-counts',{productId:cleanProduct,locationId:to,
                countedQuantity:String(Number(snap.physicalBaseUnits)+2),observedBaseUnits:snap.physicalBaseUnits,
                observedStockRevision:snap.stockRevision,reservedBaseUnits:snap.reservedBaseUnits,varianceReason:'Synthetic witnessed two-piece correction'}));
              const correction=ok(await actApi(owner,'/stock-counts/'+count.countId+'/approve',{}));
              assert.equal(correction.varianceBaseUnits,'2');
              const lost=ok(await actApi(witness,'/inventory-transfers',{sourceLocationId:to,destinationLocationId:from,
                reason:'Synthetic recognized transit loss',lines:[{productId:cleanProduct,requestedBase:1}]}));
              const lostLine=(await admin.query('SELECT id FROM branch_transfer_lines WHERE shop_id=$1 AND transfer_id=$2',[cleanShop,lost.transferId])).rows[0].id;
              const la=ok(await actApi(owner,'/inventory-transfers/'+lost.transferId+'/approve',{expectedRevision:lost.revision,lines:[{lineId:lostLine,approvedBase:1}]}));
              const ld=ok(await actApi(witness,'/inventory-transfers/'+lost.transferId+'/dispatch',{expectedRevision:la.revision,lines:[{lineId:lostLine,dispatchBase:1}]}));
              const body={expectedRevision:ld.revision,inspectionEvidence:'Synthetic inspected transit loss',lines:[{lineId:lostLine,acceptedBase:0,quarantinedBase:0,lostBase:1,returnedBase:0}]};
              assert.equal((await actApi(witness,'/inventory-transfers/'+lost.transferId+'/receipts',body)).statusCode,403);
              assert.equal(ok(await actApi(owner,'/inventory-transfers/'+lost.transferId+'/receipts',body)).status,'RECEIVED');
            }
            if(process.env.AGENT_D_HISTORICAL_CUSTOMER_RETURN_QA==='YES'){
              assert.equal(process.env.AGENT_D_HISTORICAL_COUNT_LOSS_QA,'YES');
              await admin.query(await readFile(new URL('../sql/candidates/g16_historical_customer_return_proof_read_UNNUMBERED.sql',import.meta.url),'utf8'));
              const today=new Date(Date.now()+6*3600000).toISOString().slice(0,10);
              const make=async(paid:number)=>{
                const o=ok(await actApi(owner,'/orders',{sourceLocationId:to,customer:{name:'Synthetic return QA',phone:'01712345678'},
                  lines:[{description:'Clean PCS',quantity:'2',unitPriceMinor:100,productId:cleanProduct,requiresDelivery:true}],
                  handoverMethod:'PICKUP_LATER',expectedDeliveryOn:today,initialPayments:paid?[{amountMinor:paid,method:'MANUAL_BANK',receivedOn:today,branchId:destinationBranch}]:[]}));
                ok(await actApi(owner,'/orders/'+o.order.invoiceId+'/handovers',{items:[{invoiceLineId:o.order.lineItems[0].id,quantity:'1'}],handedOverOn:today}));
                return {id:o.order.invoiceId,line:o.order.lineItems[0].id};
              };
              const full=await make(100);
              const f=ok(await actApi(owner,'/orders/'+full.id+'/returns',{scope:'FULL_RETURN',confirmed:true,reason:'Synthetic original full return',expectedCreditMinor:200,refundAmountMinor:100,method:'MANUAL_BANK',branchId:destinationBranch,returnLocationId:to,
                receivedItems:[{invoiceLineId:full.line,quantity:'1',inspected:true}]}));
              assert.ok(f.refundId);assert.equal(f.physicalRestockedPieces,1);
              const partial=await make(0);
              const base={scope:'PARTIAL_ITEMS',confirmed:true,reason:'Synthetic original partial return',expectedCreditBeforeMinor:0,expectedCreditMinor:100,refundAmountMinor:0,returnLocationId:to};
              ok(await actApi(owner,'/orders/'+partial.id+'/returns',{...base,items:[{invoiceLineId:partial.line,quantity:'1',receivedQuantity:'1',inspected:true,restockable:true}]}));
              const final=ok(await actApi(owner,'/orders/'+partial.id+'/returns',{...base,expectedCreditBeforeMinor:100,items:[{invoiceLineId:partial.line,quantity:'1',receivedQuantity:'0',inspected:false,restockable:false}]}));
              assert.equal(final.status,'REFUNDED');assert.equal(final.allReturned,true);
              console.log('PASS original paid full and repeated terminal partial customer return posting');
            }
            const before=await snapshot();
            const locs=(await admin.query(`SELECT l.id AS "locationId",l.kind,s.physical_base::int AS "countedPhysicalBase"
              FROM location_stock s JOIN inventory_locations l ON l.shop_id=s.shop_id AND l.id=s.location_id
              WHERE s.shop_id=$1 AND s.product_id=$2 ORDER BY l.id`,[cleanShop,cleanProduct])).rows;
            const claims=(await admin.query(`SELECT invoice_line_id AS "invoiceLineId",source_location_id AS "locationId",reserved_base::int AS "reservedBase"
              FROM line_location_reservations WHERE shop_id=$1 ORDER BY invoice_line_id`,[cleanShop])).rows;
            await admin.query("UPDATE g16_shop_authority SET mode='SHADOW' WHERE shop_id=$1",[cleanShop]);
            const epoch=Number((await admin.query('SELECT epoch FROM g16_shop_authority WHERE shop_id=$1',[cleanShop])).rows[0].epoch)+1;
            for(const loc of locs){
              const c=ok(await actApi(owner,'/inventory-cutover/opening-counts',{productId:cleanProduct,locationId:loc.locationId,countedBase:loc.countedPhysicalBase,photoEvidenceDigest:sha('historical quarantine primary '+loc.locationId)}));
              ok(await actApi(witness,'/inventory-cutover/opening-counts/'+c.countId+'/witness',witnessBody(loc.countedPhysicalBase,'historical quarantine witness '+loc.locationId)));
            }
            const candidate={...actEvidence,authorityEpoch:epoch,products:[{...actEvidence.products[0],legacyPhysicalBase:before.physical,legacyReservedBase:before.reserved,
              locationCounts:locs.map(l=>({...l,shopId:cleanShop,verified:true})),
              openReservations:claims.map(c=>({...c,originalSourceVerified:true}))}]};
            const proof=ok(await actApi(owner,'/inventory-cutover/opening-proof',candidate));
            const staged={...candidate,physicalCountEvidenceDigest:proof.physicalCountEvidenceDigest,sourceEventWatermark:proof.sourceEventWatermark};
            ok(await actApi(owner,'/inventory-cutover/shadow',staged));
            const e=(await admin.query(`SELECT e.id,e.actor_user_id FROM location_stock_events e JOIN g16_pcs_quarantine_events q ON q.shop_id=e.shop_id AND q.id=e.source_id
              WHERE q.shop_id=$1 AND q.action='DISPOSE' ORDER BY e.id LIMIT 1`,[cleanShop])).rows[0];
            await admin.query('UPDATE location_stock_events SET actor_user_id=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,e.id,witness]);
            try{
              const denied=await actApi(owner,'/inventory-cutover/activate',staged);
              assert.equal(denied.statusCode,409,denied.body);
              assert.match(denied.body,/G16_OPENING_HISTORICAL_QUARANTINE_HOLD/);
            }finally{await admin.query('UPDATE location_stock_events SET actor_user_id=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,e.id,e.actor_user_id]);}
            if(process.env.AGENT_D_HISTORICAL_CUSTOMER_RETURN_QA==='YES'){
              const ret=(await admin.query("SELECT id,actor_user_id FROM location_stock_events WHERE shop_id=$1 AND source_kind='RETURN' AND source_id IN(SELECT id FROM stock_movements WHERE shop_id=$1 AND kind='RETURN') ORDER BY id LIMIT 1",[cleanShop])).rows[0];
              await admin.query('UPDATE location_stock_events SET actor_user_id=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,ret.id,witness]);
              try{
                const denied=await actApi(owner,'/inventory-cutover/activate',staged);
                assert.equal(denied.statusCode,409,denied.body);
                assert.match(denied.body,/G16_OPENING_HISTORICAL_CUSTOMER_RETURN_HOLD/);
              }finally{await admin.query('UPDATE location_stock_events SET actor_user_id=$3 WHERE shop_id=$1 AND id=$2',[cleanShop,ret.id,ret.actor_user_id]);}
            }
            const idem=key();
            assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',staged,idem)).mode,'ACTIVE');
            assert.equal(ok(await actApi(owner,'/inventory-cutover/activate',staged,idem)).replayed,true);
            assert.deepEqual(await snapshot(),before);
          });
        }
      }
    }
    console.log('AGENT D OPENING PG18',passes+'/'+passes,'PASS');
  }finally{await fastify.close();}
}catch(e){console.error('AGENT D OPENING PG18 FAIL after',passes,e);process.exitCode=1;}
finally{const {endG16Pool}=await import('../src/branch/g16-db.js');await endG16Pool();await admin.end();}
