import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';

test('G02 PG18: KG/L pack receipt through reserved partial handover, two returns and supplier credit',{
  skip:process.env.AGENT05_G02_CROSS_PG!=='1',timeout:85_000
},async()=>{
  const {config}=await import('../src/config.js');
  const appURL=new URL(config.databaseUrl),ownerURL=new URL(config.ownerUrl);
  assert.equal(config.production,false);
  for(const u of [appURL,ownerURL]){
    assert.equal(u.hostname,'127.0.0.1');assert.equal(u.port,'55492');
    assert.match(u.pathname,/^\/ozzyl_r08_qa_[a-f0-9]{16}$/);
  }
  const {cookieName,sessionTokenHash}=await import('../src/auth.js');
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  const ownerDB=new pg.Client({connectionString:config.ownerUrl});
  const runtimeDB=new pg.Client({connectionString:config.databaseUrl});
  await ownerDB.connect();await runtimeDB.connect();
  const app=await buildApp();await app.ready();
  const tag=randomUUID().slice(0,8);
  try{
    async function user(label:string){
      const id=randomUUID(),token=randomUUID()+randomUUID();
      await ownerDB.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!QA!',now())",
        [id,'g02-'+tag+'-'+label+'@example.invalid',label]);
      await ownerDB.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '4 hours')",
        [sessionTokenHash(token),id]);
      return {id,cookie:cookieName+'='+token};
    }
    async function shop(label:string,who:string){
      const id=randomUUID();
      await ownerDB.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
        [id,'g02-'+tag+'-'+label,label,who]);
      await ownerDB.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[id,who]);
      return id;
    }
    const oa=await user('OwnerA'),ob=await user('OwnerB'),cashier=await user('Cashier');
    const sa=await shop('A',oa.id),sb=await shop('B',ob.id);
    await ownerDB.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[sa,cashier.id]);
    const send=(who:{cookie:string},shopId:string,method:'GET'|'POST',route:string,body?:unknown,key?:string)=>
      app.inject({method,url:'/api/shops/'+shopId+route,
        headers:{cookie:who.cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})},
        ...(body===undefined?{}:{payload:body as object})});
    async function product(name:string,unit:string,price:number){
      const r=await ownerDB.query(
        "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,unit_code) "+
        "VALUES($1,$2,$3,$4,true,true,0,$5) RETURNING id",
        [sa,name,'G02-'+tag+'-'+unit,price,unit]);
      return r.rows[0].id as string;
    }
    const dates=await product('G02 Dates '+tag,'KG',50000);
    const oil=await product('G02 Oil '+tag,'L',30000);
    const supp=await send(oa,sa,'POST','/suppliers',{name:'G02 Supplier '+tag,phone:'01712345678',
      contact:null,address:null});
    assert.equal(supp.statusCode,201,supp.body);
    const supplierId=supp.json().supplier.id as string;
    const body={supplierId,reference:'G02-MIXED-PACK',note:null,
      lines:[
        {productId:dates,packageLabel:'1.25 KG pack',packQuantity:'2',
          contentQuantity:'1.25',unitCostMinor:25000},
        {productId:oil,packageLabel:'0.75 L bottle',packQuantity:'3',
          contentQuantity:'0.75',unitCostMinor:12000}
      ]};
    assert.equal((await send(cashier,sa,'POST','/purchases',body,randomUUID())).statusCode,403);
    assert.equal((await send(oa,sb,'POST','/purchases',body,randomUUID())).statusCode,403);
    const created=await send(oa,sa,'POST','/purchases',body,randomUUID());
    assert.equal(created.statusCode,201,created.body);
    assert.equal(created.json().totalMinor,'86000');
    const po=created.json().orderId as string;
    const draft=await send(oa,sa,'GET','/purchases/'+po);
    assert.equal(draft.statusCode,200,draft.body);
    const lines=draft.json().order.lines as Array<{productId:string;purchaseOrderLineId:string;
      orderedBaseUnits:string;baseUnitsPerPack:string;saleUnitCode:string}>;
    const kg=lines.find(l=>l.productId===dates)!,l=lines.find(x=>x.productId===oil)!;
    assert.deepEqual([kg.orderedBaseUnits,l.orderedBaseUnits],['2500','2250']);
    assert.deepEqual([kg.saleUnitCode,l.saleUnitCode],['KG','L']);
    assert.deepEqual([kg.baseUnitsPerPack,l.baseUnitsPerPack],['1250','750']);
    const confirm=await send(oa,sa,'POST','/purchases/'+po+'/confirm',{});
    assert.equal(confirm.statusCode,200,confirm.body);
    const receiveBody={reference:'G02-DELIVERY-1',lines:[
      {purchaseOrderLineId:kg.purchaseOrderLineId,receivePacks:'1'},
      {purchaseOrderLineId:l.purchaseOrderLineId,receivePacks:'2'}]};
    const idem=randomUUID();
    const arrivals=await Promise.all([
      send(oa,sa,'POST','/purchases/'+po+'/receipts',receiveBody,idem),
      send(oa,sa,'POST','/purchases/'+po+'/receipts',receiveBody,idem)]);
    assert.deepEqual(arrivals.map(r=>r.statusCode).sort(),[200,201],
      arrivals.map(r=>r.body).join('\n'));
    assert.equal(arrivals[0].json().totalMinor,'49000');
    assert.equal(arrivals[0].json().status,'PART_RECEIVED');
    async function stock(pid:string){
      const r=await ownerDB.query("SELECT stock_on_hand::text AS physical,reserved_pieces::text AS reserved "+
        "FROM catalog_products WHERE shop_id=$1 AND id=$2",[sa,pid]);
      return r.rows[0] as {physical:string;reserved:string};
    }
    assert.deepEqual(await stock(dates),{physical:'1250',reserved:'0'});
    assert.deepEqual(await stock(oil),{physical:'1500',reserved:'0'});
    assert.equal((await send(oa,sa,'POST','/purchases/'+po+'/receipts',receiveBody,
      randomUUID())).statusCode,422,'no duplicate shipment beyond ordered pack cap');
    const second=await send(oa,sa,'POST','/purchases/'+po+'/receipts',{
      reference:'G02-DELIVERY-2',lines:[
        {purchaseOrderLineId:kg.purchaseOrderLineId,receivePacks:'1'},
        {purchaseOrderLineId:l.purchaseOrderLineId,receivePacks:'1'}
      ]},randomUUID());
    assert.equal(second.statusCode,201,second.body);
    assert.equal(second.json().totalMinor,'37000');
    assert.equal(second.json().status,'RECEIVED');
    assert.deepEqual(await stock(dates),{physical:'2500',reserved:'0'});
    assert.deepEqual(await stock(oil),{physical:'2250',reserved:'0'});
    const supplierPayables=await send(oa,sa,'GET','/purchases/'+po+'/payables');
    assert.equal(supplierPayables.statusCode,200,supplierPayables.body);
    assert.equal(supplierPayables.json().payables.length,2);
    const firstPayable=supplierPayables.json().payables.find(
      (p:{originalMinor:string})=>p.originalMinor==='49000');
    assert.ok(firstPayable);
    const firstKG=firstPayable.lines.find((r:{saleUnitCode:string})=>r.saleUnitCode==='KG');
    assert.ok(firstKG);
    // Returning 250 g from a 1250 g received pack credits exactly one fifth (5000 poisha).
    const supplierReturn=await send(oa,sa,'POST','/purchase-payables/'+firstPayable.payableId+'/returns',{
      purchaseReceiptLineId:firstKG.receiptLineId,returnBaseUnits:'250',
      reason:'G02 250 g damaged before customer sale',reference:'G02-DAMAGED-'+tag},randomUUID());
    assert.equal(supplierReturn.statusCode,201,supplierReturn.body);
    assert.equal(supplierReturn.json().creditMinor,'5000');
    assert.equal(supplierReturn.json().bankRefundRecorded,false);
    assert.deepEqual(await stock(dates),{physical:'2250',reserved:'0'});
    assert.deepEqual(await stock(oil),{physical:'2250',reserved:'0'});
    // Two measured dimensions stay independent in the existing tracked-order engine.
    const day=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
    const order=await send(oa,sa,'POST','/orders',{
      customer:{name:'G02 Measured Buyer',phone:'01712345678'},
      lines:[
        {description:'G02 Dates '+tag,quantity:'0.500',unitPriceMinor:50000,
          productId:dates,requiresDelivery:true},
        {description:'G02 Oil '+tag,quantity:'0.500',unitPriceMinor:30000,
          productId:oil,requiresDelivery:true}
      ],
      handoverMethod:'PICKUP_LATER',expectedDeliveryOn:day,paymentDueOn:day,
      initialPayments:[]
    },randomUUID());
    assert.equal(order.statusCode,201,order.body);
    const invoice=order.json().order.invoiceId as string;
    const orderLines=order.json().order.lineItems as Array<{id:string;productId:string}>;
    const datesLine=orderLines.find(x=>x.productId===dates)!.id,
      oilLine=orderLines.find(x=>x.productId===oil)!.id;
    assert.deepEqual(await stock(dates),{physical:'2250',reserved:'500'});
    assert.deepEqual(await stock(oil),{physical:'2250',reserved:'500'});
    const handover=await send(oa,sa,'POST','/orders/'+invoice+'/handovers',{
      handedOverOn:day,items:[
        {invoiceLineId:datesLine,quantity:'0.250'},
        {invoiceLineId:oilLine,quantity:'0.250'}
      ]},randomUUID());
    assert.equal(handover.statusCode,200,handover.body);
    assert.deepEqual(await stock(dates),{physical:'2000',reserved:'250'});
    assert.deepEqual(await stock(oil),{physical:'2000',reserved:'250'});
    const returned=await send(oa,sa,'POST','/orders/'+invoice+'/returns',{
      confirmed:true,scope:'PARTIAL_ITEMS',reason:'Inspected weighted return',
      expectedCreditMinor:20000,expectedCreditBeforeMinor:0,refundAmountMinor:0,
      items:[
        {invoiceLineId:datesLine,quantity:'0.250',receivedQuantity:'0.250',inspected:true,restockable:true},
        {invoiceLineId:oilLine,quantity:'0.250',receivedQuantity:'0.250',inspected:true,restockable:true}
      ]
    },randomUUID());
    assert.equal(returned.statusCode,201,returned.body);
    assert.equal(returned.json().creditMinor,20000);
    assert.deepEqual(await stock(dates),{physical:'2250',reserved:'250'});
    assert.deepEqual(await stock(oil),{physical:'2250',reserved:'250'});
    const remaining=await send(oa,sa,'POST','/orders/'+invoice+'/returns',{
      confirmed:true,scope:'PARTIAL_ITEMS',reason:'Cancelled unhanded remaining measured units',
      expectedCreditMinor:20000,expectedCreditBeforeMinor:20000,refundAmountMinor:0,
      items:[
        {invoiceLineId:datesLine,quantity:'0.250',receivedQuantity:'0',inspected:false,restockable:false},
        {invoiceLineId:oilLine,quantity:'0.250',receivedQuantity:'0',inspected:false,restockable:false}
      ]
    },randomUUID());
    assert.equal(remaining.statusCode,201,remaining.body);
    assert.deepEqual(await stock(dates),{physical:'2250',reserved:'0'});
    assert.deepEqual(await stock(oil),{physical:'2250',reserved:'0'});
    const finalOrder=await send(oa,sa,'GET','/orders/'+invoice);
    assert.equal(finalOrder.statusCode,200,finalOrder.body);
    assert.equal(finalOrder.json().order.creditAdjustmentMinor,40000);
    assert.equal(finalOrder.json().order.dueMinor,0);
    const financial=await ownerDB.query(
      "SELECT COALESCE(SUM(amount_minor),0)::text AS paid FROM invoice_payments WHERE shop_id=$1 AND invoice_id=$2",
      [sa,invoice]);
    assert.equal(financial.rows[0].paid,'0','no refund/payment invented by a zero-paid order');
    const noPhantom=await ownerDB.query(
      "SELECT (SELECT count(*)::int FROM expenses WHERE shop_id=$1) AS expenses,"+
      "(SELECT count(*)::int FROM purchase_supplier_payments WHERE shop_id=$1) AS supplierPayments,"+
      "(SELECT count(*)::int FROM refund_records WHERE shop_id=$1) AS refundRecords",
      [sa]);
    assert.deepEqual(noPhantom.rows[0],{expenses:0,supplierpayments:0,refundrecords:0},
      'physical returns and supplier credits must not fabricate cash/expense records');
    const purchaseMoves=await ownerDB.query(
      "SELECT kind,product_id,SUM(delta_pieces)::text AS total FROM stock_movements "+
      "WHERE shop_id=$1 AND product_id=ANY($2::uuid[]) GROUP BY kind,product_id",
      [sa,[dates,oil]]);
    const grouped=new Map<string,string>();
    for(const r of purchaseMoves.rows)grouped.set(r.kind+':'+r.product_id,r.total);
    assert.equal(grouped.get('PURCHASE:'+dates),'2500');
    assert.equal(grouped.get('PURCHASE:'+oil),'2250');
    assert.equal(grouped.get('SUPPLIER_RETURN:'+dates),'-250');
    assert.equal(grouped.get('RETURN:'+dates),'250','customer restock is an immutable positive stock movement');
    const all=await ownerDB.query(
      'SELECT stock_on_hand::text AS physical,unit_code FROM catalog_products WHERE shop_id=$1 AND id=ANY($2::uuid[])',
      [sa,[dates,oil]]);
    assert.deepEqual(new Map(all.rows.map((x:{unit_code:string;physical:string})=>
      [x.unit_code,x.physical])),new Map([['KG','2250'],['L','2250']]));
    await runtimeDB.query('BEGIN');
    try{
      await runtimeDB.query("SELECT set_config('app.shop_id',$1,true)",[sb]);
      const hidden=await runtimeDB.query(
        'SELECT count(*)::int AS n FROM purchase_receipt_lines WHERE shop_id=$1',[sa]);
      assert.equal(hidden.rows[0].n,0);
    }finally{await runtimeDB.query('ROLLBACK').catch(()=>undefined);}
  }finally{
    await app.close();await pool.end();await ownerDB.end();await runtimeDB.end();
  }
});
