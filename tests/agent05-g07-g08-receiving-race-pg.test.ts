import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {seedDisposableInventoryOwnerPrefs} from './helpers/inventory-owner-prefs.js';

/** Cross-module G01/G02 + G07/G08 finance/stock lock-order test, disposable PG18 only. */
test('Agent05 combined G01/G07/G08: variant receiving invalidates pending count, concurrent approval, sale/void and supplier return', {
  skip:process.env.AGENT05_COMBINED_PG!=='1',timeout:85_000
},async()=>{
  const {config}=await import('../src/config.js');
  for(const raw of [config.databaseUrl,config.ownerUrl]){
    const uri=new URL(raw);
    assert.equal(uri.hostname,'127.0.0.1');assert.equal(uri.port,process.env.AGENT05_DISPOSABLE_PG18==='YES'?'55498':'55492');
    assert.match(uri.pathname,/^\/ozzyl_r08_qa_[a-f0-9]{16}$/);
  }
  assert.equal(config.production,false);
  const {cookieName,sessionTokenHash}=await import('../src/auth.js');
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const db=new pg.Client({connectionString:config.ownerUrl});
  await db.connect();
  const app=await buildApp();await app.ready();
  try{
    const tag=randomUUID().replaceAll('-','').slice(0,9);
    async function newOwner(label:string){
      const id=randomUUID(),token=randomUUID()+randomUUID();
      await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!QA!',now())",
        [id,'receiving-count-'+label+'-'+tag+'@example.invalid',label]);
      await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
        [sessionTokenHash(token),id]);
      const shopId=randomUUID();
      await db.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
        [shopId,'receiving-count-'+label+'-'+tag,label,id]);
      await db.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[shopId,id]);
      await seedDisposableInventoryOwnerPrefs(db,shopId,id);
      return {userId:id,shopId,cookie:cookieName+'='+token};
    }
    const owner=await newOwner('shop-a'),foreign=await newOwner('shop-b');
    const send=(who:{cookie:string},shopId:string,method:'GET'|'POST',path:string,
      body?:unknown,idemKey?:string)=>
      app.inject({method,url:'/api/shops/'+shopId+path,
        headers:{cookie:who.cookie,'x-ozzyl-client':'1',...(idemKey?{'idempotency-key':idemKey}:{})},
        ...(body===undefined?{}:{payload:body as object})});
    const use=(method:'GET'|'POST',path:string,body?:unknown,key?:string)=>
      send(owner,owner.shopId,method,path,body,key);
    const group=await use('POST','/variant-groups',
      {name:'Receiving Race Shirt '+tag,unitCode:'PCS',categoryId:null},randomUUID());
    assert.equal(group.statusCode,201,group.body);
    const parentId=group.json().parentId as string;
    const child=await use('POST','/variant-groups/'+parentId+'/variants',{
      size:'XL',color:'Black',sku:'RACE-'+tag+'-XL-BLACK',unitPriceMinor:24000,
      costPriceMinor:8000,initialStockQuantity:'10',active:true
    },randomUUID());
    assert.equal(child.statusCode,201,child.body);
    const productId=child.json().productId as string;
    assert.equal((await send(foreign,owner.shopId,'GET',
      '/stock-counts/products/'+productId+'/snapshot')).statusCode,403);
    const supplier=await use('POST','/suppliers',{
      name:'Agent05 Supplier '+tag,phone:'01712345678',contact:null,address:null});
    assert.equal(supplier.statusCode,201,supplier.body);
    const supplierId=supplier.json().supplier.id as string;
    const orderDraft={supplierId,reference:'AGENT05-'+tag,note:null,
      lines:[{productId,packageLabel:'12 pcs carton',packQuantity:'3',
        contentQuantity:'12',unitCostMinor:12000}]};
    assert.equal((await send(foreign,foreign.shopId,'POST','/purchases',orderDraft,randomUUID())).statusCode,422);
    const created=await use('POST','/purchases',orderDraft,randomUUID());
    assert.equal(created.statusCode,201,created.body);
    assert.equal(created.json().totalMinor,'36000');
    const purchaseId=created.json().orderId as string;
    const details=await use('GET','/purchases/'+purchaseId);
    assert.equal(details.statusCode,200,details.body);
    const lineId=details.json().order.lines[0].purchaseOrderLineId as string;
    assert.equal(details.json().order.lines[0].orderedBaseUnits,'36');
    const confirm=await use('POST','/purchases/'+purchaseId+'/confirm',{});
    assert.equal(confirm.statusCode,200,confirm.body);
    async function snapshot(){
      const result=await use('GET','/stock-counts/products/'+productId+'/snapshot');
      assert.equal(result.statusCode,200,result.body);
      return result.json() as {physicalBaseUnits:string;reservedBaseUnits:string;stockRevision:string};
    }
    const initial=await snapshot();
    assert.equal(initial.physicalBaseUnits,'10');
    assert.equal(initial.reservedBaseUnits,'0');
    assert.equal(initial.stockRevision,'0');
    async function pendingCount(from:Awaited<ReturnType<typeof snapshot>>,counted:number,reason:string){
      const response=await use('POST','/stock-counts',{
        productId,countedQuantity:String(counted),
        observedBaseUnits:from.physicalBaseUnits,observedStockRevision:from.stockRevision,
        reservedBaseUnits:from.reservedBaseUnits,varianceReason:reason
      },randomUUID());
      assert.equal(response.statusCode,201,response.body);
      return response.json().countId as string;
    }
    async function receive(reference:string,packCount:string,idemKey=randomUUID()){
      return use('POST','/purchases/'+purchaseId+'/receipts',{
        reference,lines:[{purchaseOrderLineId:lineId,receivePacks:packCount}]
      },idemKey);
    }
    const firstCountId=await pendingCount(initial,9,'One item damaged before delivery');
    // A confirmed PO has no stock effect. First real receipt must advance revision.
    const receiptKey=randomUUID();
    const pair=await Promise.all([
      receive('AGENT05-FIRST', '1',receiptKey),
      receive('AGENT05-FIRST', '1',receiptKey)
    ]);
    assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join('\n'));
    assert.equal(pair[0].json().receiptId,pair[1].json().receiptId);
    assert.equal(pair[0].json().totalMinor,'12000');
    assert.equal(pair[0].json().payableRecorded,true);
    const afterFirst=await snapshot();
    assert.equal(afterFirst.physicalBaseUnits,'22');
    assert.equal(afterFirst.stockRevision,'1');
    assert.equal((await use('POST','/stock-counts/'+firstCountId+'/approve',{},randomUUID())).statusCode,409,
      'receiving must invalidate pre-receive count approval');
    const secondCountId=await pendingCount(afterFirst,21,'One item counted damaged after delivery');
    // Intentional race: either approval adjusts 22 -> 21 before receipt (+12), or
    // receipt adjusts 22 -> 34 and rejects the stale approval. No third outcome.
    const [raceApprove,raceReceipt]=await Promise.all([
      use('POST','/stock-counts/'+secondCountId+'/approve',{},randomUUID()),
      receive('AGENT05-SECOND','1')
    ]);
    assert.equal(raceReceipt.statusCode,201,raceReceipt.body);
    assert.ok([200,409].includes(raceApprove.statusCode),raceApprove.body);
    const current=await snapshot();
    const didApprove=raceApprove.statusCode===200;
    const expectedAfterRace=didApprove?33:34;
    assert.equal(Number(current.physicalBaseUnits),expectedAfterRace);
    assert.equal(current.stockRevision,didApprove?'3':'2');
    const raceStatus=await db.query(
      'SELECT status,stock_movement_id FROM inventory_cycle_counts WHERE shop_id=$1 AND id=$2',
      [owner.shopId,secondCountId]);
    assert.equal(raceStatus.rows[0].status,didApprove?'APPROVED':'PENDING');
    assert.equal(Boolean(raceStatus.rows[0].stock_movement_id),didApprove);
    const another=await receive('AGENT05-THIRD','1');
    assert.equal(another.statusCode,201,another.body);
    assert.equal(another.json().status,'RECEIVED');
    const afterThird=await snapshot();
    assert.equal(Number(afterThird.physicalBaseUnits),expectedAfterRace+12);
    assert.equal(Number(afterThird.stockRevision),Number(current.stockRevision)+1);
    // Once physical receipt is complete, changing the request key must not over-receive.
    assert.equal((await receive('AGENT05-FOURTH','1')).statusCode,409);
    // The variant child reuses original checkout and void, not a parallel stock engine.
    const bill=await use('POST','/bills',{
      customer:{name:'Race QA Customer',phone:'01712345678'},
      lines:[{description:child.json().name,quantity:'2',unitPriceMinor:24000,productId}],
      payments:[{method:'CASH',amountMinor:48000}]
    },randomUUID());
    assert.equal(bill.statusCode,201,bill.body);
    const afterSale=await snapshot();
    assert.equal(Number(afterSale.physicalBaseUnits),expectedAfterRace+10);
    assert.equal(Number(afterSale.stockRevision),Number(afterThird.stockRevision)+1);
    const voided=await use('POST','/bills/'+bill.json().id+'/void',
      {reason:'Agent05 receiving lock regression void'});
    assert.equal(voided.statusCode,200,voided.body);
    const afterVoid=await snapshot();
    assert.equal(Number(afterVoid.physicalBaseUnits),expectedAfterRace+12);
    assert.equal(Number(afterVoid.stockRevision),Number(afterSale.stockRevision)+1);
    // The last receipt belongs to an unpaid supplier payable. Return 5 PCS and
    // record an exact 5,000-poisha AP credit without a phantom bank refund.
    const payables=await use('GET','/purchases/'+purchaseId+'/payables');
    assert.equal(payables.statusCode,200,payables.body);
    assert.equal(payables.json().payables.length,3);
    const receiptId=another.json().receiptId as string;
    const matching=payables.json().payables.find((p:{receiptId:string})=>p.receiptId===receiptId);
    assert.ok(matching,'the third receipt must create its own payable record');
    const receiptLineId=matching.lines[0].receiptLineId as string;
    const countBeforeSupplierReturn=await pendingCount(afterVoid,Number(afterVoid.physicalBaseUnits)-1,
      'Stock discrepancy pending during supplier return');
    const returnPayload={purchaseReceiptLineId:receiptLineId,returnBaseUnits:'5',
      reason:'Agent05 five damaged items to supplier',reference:'QA-RETURN-'+tag};
    const returnKey=randomUUID();
    const returnPair=await Promise.all([
      use('POST','/purchase-payables/'+matching.payableId+'/returns',returnPayload,returnKey),
      use('POST','/purchase-payables/'+matching.payableId+'/returns',returnPayload,returnKey)
    ]);
    assert.deepEqual(returnPair.map(x=>x.statusCode).sort(),[200,201],
      returnPair.map(x=>x.body).join('\n'));
    assert.equal(returnPair[0].json().returnId,returnPair[1].json().returnId);
    assert.equal(returnPair[0].json().creditMinor,'5000');
    assert.equal(returnPair[0].json().bankRefundRecorded,false);
    assert.equal((await use('POST','/purchase-payables/'+matching.payableId+'/returns',
      {...returnPayload,returnBaseUnits:'4'},returnKey)).statusCode,409,
      'same idempotency key with different supplier-return quantity must fail');
    assert.equal((await use('POST','/stock-counts/'+countBeforeSupplierReturn+'/approve',
      {},randomUUID())).statusCode,409);
    const afterReturn=await snapshot();
    assert.equal(Number(afterReturn.physicalBaseUnits),expectedAfterRace+7);
    assert.equal(Number(afterReturn.stockRevision),Number(afterVoid.stockRevision)+1);
    const payablesAfter=await use('GET','/purchases/'+purchaseId+'/payables');
    assert.equal(payablesAfter.statusCode,200,payablesAfter.body);
    const credited=payablesAfter.json().payables.find(
      (p:{payableId:string})=>p.payableId===matching.payableId);
    assert.ok(credited);
    assert.equal(credited.originalMinor,'12000');
    assert.equal(credited.creditedMinor,'5000');
    assert.equal(credited.dueMinor,'7000');
    assert.equal(payablesAfter.json().payables.reduce(
      (sum:number,p:{dueMinor:string})=>sum+Number(p.dueMinor),0),31000);
    const ledger=await db.query(
      'SELECT kind,delta_pieces::text AS delta FROM stock_movements WHERE shop_id=$1 AND product_id=$2',
      [owner.shopId,productId]);
    const grouped=new Map<string,string[]>();
    for(const row of ledger.rows as Array<{kind:string;delta:string}>)
      grouped.set(row.kind,[...(grouped.get(row.kind)??[]),row.delta]);
    assert.deepEqual(grouped.get('PURCHASE')?.sort(),['12','12','12']);
    assert.deepEqual(grouped.get('SALE'),['-2']);
    assert.deepEqual(grouped.get('VOID'),['2']);
    assert.deepEqual(grouped.get('SUPPLIER_RETURN'),['-5']);
    assert.equal(grouped.get('CORRECTION')?.length??0,didApprove?1:0);
    const parent=await db.query(
      'SELECT variant_parent,active,stock_on_hand::text AS stock FROM catalog_products WHERE shop_id=$1 AND id=$2',
      [owner.shopId,parentId]);
    assert.deepEqual(parent.rows[0],{variant_parent:true,active:false,stock:'0'});
    assert.equal((await db.query(
      'SELECT count(*)::int AS n FROM purchase_supplier_payments WHERE shop_id=$1',
      [owner.shopId])).rows[0].n,0,'supplier credit is not a synthetic cash payment');
    assert.equal((await send(foreign,foreign.shopId,'GET','/purchases/'+purchaseId)).statusCode,404);

  }finally{await app.close();await pool.end();await db.end();}
});
