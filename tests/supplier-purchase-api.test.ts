import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {assertV11FreshStorefrontQa} from './v11-fresh-storefront-qa-identity.js';

test('Supplier/Purchase Draft: tenant isolation, owner security, idempotency and zero stock/payments', {
  skip:process.env.OZZYL_INTEGRATION_QA!=='1'
},async()=>{
  const {config}=await import('../src/config.js');
  const ownerURL=new URL(config.ownerUrl),appURL=new URL(config.databaseUrl);
  assert.equal(config.production,false);
  if(process.env.OZZYL_V11_CORE_CONNECTED_FRESH_QA==='YES'){
    assertV11FreshStorefrontQa(ownerURL,appURL);
  }else{
    for(const url of [ownerURL,appURL]){
      assert.equal(url.hostname,'127.0.0.1');assert.equal(url.port,'55492');
      assert.match(url.pathname,/^\/ozzyl_r08_qa_[a-f0-9]{16}$/);
    }
  }
  assert.equal(ownerURL.pathname,appURL.pathname);
  const {sessionTokenHash,cookieName}=await import('../src/auth.js');
  const {buildApp}=await import('../src/app.js');
  const ownerDB=new pg.Client({connectionString:ownerURL.toString()});
  const runtimeDB=new pg.Client({connectionString:appURL.toString()});
  await ownerDB.connect();await runtimeDB.connect();
  const app=await buildApp();
  await app.ready();
  const suffix=randomUUID().replaceAll('-','').slice(0,12);
  try{
    async function mkUser(label:string){
      const id=randomUUID(),token=randomUUID()+randomUUID();
      await ownerDB.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'TEST',now())",
        [id,'purchase-'+suffix+'-'+label+'@example.invalid',label]);
      await ownerDB.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
        [sessionTokenHash(token),id]);
      return {id,cookie:cookieName+'='+token};
    }
    async function mkShop(label:string,ownerId:string){
      const id=randomUUID();
      await ownerDB.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
        [id,'purchase-'+suffix+'-'+label,label,ownerId]);
      await ownerDB.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[id,ownerId]);
      return id;
    }
    const oa=await mkUser('ownerA'),ob=await mkUser('ownerB'),cashier=await mkUser('cashier');
    const a=await mkShop('shopA',oa.id),b=await mkShop('shopB',ob.id);
    await ownerDB.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",[a,cashier.id]);
    async function product(shopId:string,name:string,unitCode:'PCS'|'KG'){
      const r=await ownerDB.query(`INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,
        active,track_stock,stock_on_hand,unit_code) VALUES($1,$2,$3,1000,true,true,0,$4) RETURNING id`,
        [shopId,name,name.replaceAll(' ','-'),unitCode]);
      return r.rows[0].id as string;
    }
    const p=await product(a,'QA Dates '+suffix,'KG'),p2=await product(a,'QA Pieces '+suffix,'PCS'),
      pb=await product(b,'QA Foreign '+suffix,'PCS');
    const headers=(user:{cookie:string},key?:string)=>({
      cookie:user.cookie,'x-ozzyl-client':'1',...(key?{'idempotency-key':key}:{})
    });
    const send=(user:{cookie:string},shop:string,method:'GET'|'POST'|'PATCH'|'PUT',route:string,body?:unknown,key?:string)=>
      app.inject({method,url:'/api/shops/'+shop+route,headers:headers(user,key),...(body===undefined?{}:{payload:body as object})});
    const supp={name:'খেজুর সরবরাহকারী '+suffix,phone:'01712345678',contact:null,address:null};
    const noAuth=await app.inject({method:'GET',url:'/api/shops/'+a+'/suppliers'});
    assert.equal(noAuth.statusCode,401,noAuth.body);
    assert.equal((await send(cashier,a,'GET','/suppliers')).statusCode,403);
    assert.equal((await send(oa,b,'GET','/suppliers')).statusCode,403);
    const created=await send(oa,a,'POST','/suppliers',supp);
    assert.equal(created.statusCode,201,created.body);
    const supplierId=created.json().supplier.id as string;
    assert.equal((await send(oa,a,'POST','/suppliers',supp)).statusCode,409);
    const supplierForeign=await send(ob,b,'POST','/suppliers',{...supp,name:'অন্য দোকানের সরবরাহকারী'});
    assert.equal(supplierForeign.statusCode,201,supplierForeign.body);
    const list=await send(oa,a,'GET','/suppliers');
    assert.equal(list.statusCode,200,list.body);
    assert.deepEqual(list.json().suppliers.map((s:{id:string})=>s.id),[supplierId]);
    assert.equal((await send(cashier,a,'PATCH','/suppliers/'+supplierId,{name:'Locked Supplier'})).statusCode,403);
    const updated=await send(oa,a,'PATCH','/suppliers/'+supplierId,{phone:null});
    assert.equal(updated.statusCode,200,updated.body);assert.equal(updated.json().supplier.phone,null);
    // A supplier in another tenant can never be referenced by a Purchase Draft.
    const draft={supplierId,reference:'QA-ORDER',note:null,
      lines:[
        {productId:p,packageLabel:'২৫ কেজি বস্তা',packQuantity:'2',contentQuantity:'25',unitCostMinor:400000},
        {productId:p2,packageLabel:'১২ পিস কার্টন',packQuantity:'10',contentQuantity:'12',unitCostMinor:10000}
      ]};
    assert.equal((await send(oa,a,'POST','/purchases',{...draft,supplierId:supplierForeign.json().supplier.id},randomUUID())).statusCode,422);
    assert.equal((await send(oa,a,'POST','/purchases',{...draft,lines:[{...draft.lines[0],productId:pb}]},randomUUID())).statusCode,422);
    assert.equal((await send(oa,a,'POST','/purchases',{...draft,lines:[draft.lines[0],draft.lines[0]]},randomUUID())).statusCode,422);
    assert.equal((await send(oa,a,'POST','/purchases',{...draft,lines:[{...draft.lines[0],packQuantity:'0.0001'}]},randomUUID())).statusCode,422);
    assert.equal((await send(cashier,a,'POST','/purchases',draft,randomUUID())).statusCode,403);
    assert.equal((await send(oa,b,'POST','/purchases',draft,randomUUID())).statusCode,403);
    assert.equal((await send(oa,a,'POST','/purchases',draft)).statusCode,422);
    const key=randomUUID();
    const pair=await Promise.all([send(oa,a,'POST','/purchases',draft,key),send(oa,a,'POST','/purchases',draft,key)]);
    assert.deepEqual(pair.map(x=>x.statusCode).sort(),[200,201],pair.map(x=>x.body).join('\n'));
    assert.equal(pair[0].json().orderId,pair[1].json().orderId);
    const orderId=pair[0].json().orderId as string;
    assert.equal(pair[0].json().totalMinor,'900000','2 sacks at ৳4000 + 10 cartons at ৳100 = ৳9000');
    const full=await send(oa,a,'GET','/purchases/'+orderId);
    assert.equal(full.statusCode,200,full.body);
    assert.equal(full.json().order.status,'DRAFT');
    assert.deepEqual(full.json().order.lines.map((x:{orderedBaseUnits:string})=>x.orderedBaseUnits),['50000','120']);
    assert.equal((await send(oa,a,'POST','/purchases',{...draft,reference:'CHANGED'},key)).statusCode,409);
    assert.equal((await send(cashier,a,'GET','/purchases/'+orderId)).statusCode,403);
    assert.equal((await send(ob,b,'GET','/purchases/'+orderId)).statusCode,404);
    assert.equal((await send(oa,a,'GET','/purchases')).statusCode,200);
    const confirmed=await send(oa,a,'POST','/purchases/'+orderId+'/confirm',{});
    assert.equal(confirmed.statusCode,200,confirmed.body);
    assert.equal(confirmed.json().status,'ORDERED');
    assert.equal((await send(oa,a,'POST','/purchases/'+orderId+'/confirm',{})).json().replayed,true);
    assert.equal((await send(oa,a,'POST','/purchases/'+orderId+'/cancel',{})).statusCode,409);
    const key2=randomUUID();
    const disposable=await send(oa,a,'POST','/purchases',{...draft,reference:'TO CANCEL'},key2);
    assert.equal(disposable.statusCode,201,disposable.body);
    const cancel=await send(oa,a,'POST','/purchases/'+disposable.json().orderId+'/cancel',{});
    assert.equal(cancel.statusCode,200,cancel.body);
    assert.equal((await send(oa,a,'POST','/purchases/'+disposable.json().orderId+'/cancel',{})).json().replayed,true);
    const paused=await send(oa,a,'POST','/purchases',{...draft,reference:'SUPPLIER PAUSED'},randomUUID());
    assert.equal(paused.statusCode,201,paused.body);
    assert.equal((await send(oa,a,'PATCH','/suppliers/'+supplierId,{active:false})).statusCode,200);
    assert.equal((await send(oa,a,'POST','/purchases/'+paused.json().orderId+'/confirm',{})).statusCode,409,
      'Disabled supplier cannot have a new purchase confirmed');
    assert.equal((await send(oa,a,'PATCH','/suppliers/'+supplierId,{active:true})).statusCode,200);
    assert.equal((await send(oa,a,'POST','/purchases/'+paused.json().orderId+'/confirm',{})).statusCode,200);
    // A draft/confirmation/cancel is NEVER a goods receipt, payment, expense or stock movement.
    const balance=await ownerDB.query(
      'SELECT id,stock_on_hand::int AS stock FROM catalog_products WHERE shop_id=$1 AND id=ANY($2::uuid[]) ORDER BY id',
      [a,[p,p2]]);
    assert.ok(balance.rows.every(x=>x.stock===0));
    assert.equal((await ownerDB.query('SELECT count(*)::int AS n FROM stock_movements WHERE shop_id=$1',[a])).rows[0].n,0);
    assert.equal((await ownerDB.query('SELECT count(*)::int AS n FROM expenses WHERE shop_id=$1',[a])).rows[0].n,0);
    assert.equal((await ownerDB.query('SELECT count(*)::int AS n FROM invoice_payments WHERE shop_id=$1',[a])).rows[0].n,0);
    assert.equal((await ownerDB.query('SELECT count(*)::int AS n FROM purchase_order_lines WHERE shop_id=$1',[a])).rows[0].n,6);
    // Confirm runtime role cannot bypass FORCE RLS or mutate immutable purchase order lines.
    await runtimeDB.query('BEGIN');
    try{
      await runtimeDB.query("SELECT set_config('app.shop_id',$1,true)",[b]);
      const hidden=await runtimeDB.query('SELECT count(*)::int AS n FROM purchase_orders WHERE id=$1',[orderId]);
      assert.equal(hidden.rows[0].n,0);
      await assert.rejects(runtimeDB.query("UPDATE purchase_order_lines SET line_total_minor=1 WHERE shop_id=$1",[a]),/permission denied/);
    }finally{await runtimeDB.query('ROLLBACK').catch(()=>undefined);}
    // Phase II: only PHYSICALLY accepted packs may post stock, once per receipt line.
    const purchaseLines=full.json().order.lines as Array<{purchaseOrderLineId:string;productId:string}>;
    const sackLine=purchaseLines.find(l=>l.productId===p)!.purchaseOrderLineId;
    const cartonLine=purchaseLines.find(l=>l.productId===p2)!.purchaseOrderLineId;
    assert.ok(sackLine&&cartonLine);
    const firstBody={reference:'QA-SHIPMENT-1',lines:[{purchaseOrderLineId:sackLine,receivePacks:'1'}]};
    assert.equal((await send(cashier,a,'POST','/purchases/'+orderId+'/receipts',firstBody,randomUUID())).statusCode,403);
    assert.equal((await send(oa,b,'POST','/purchases/'+orderId+'/receipts',firstBody,randomUUID())).statusCode,403);
    assert.equal((await send(oa,a,'POST','/purchases/'+orderId+'/receipts',firstBody)).statusCode,422);
    const receiptKey=randomUUID();
    const receiptPair=await Promise.all([
      send(oa,a,'POST','/purchases/'+orderId+'/receipts',firstBody,receiptKey),
      send(oa,a,'POST','/purchases/'+orderId+'/receipts',firstBody,receiptKey)
    ]);
    assert.deepEqual(receiptPair.map(x=>x.statusCode).sort(),[200,201],receiptPair.map(x=>x.body).join('\n'));
    assert.equal(receiptPair[0].json().receiptId,receiptPair[1].json().receiptId);
    assert.equal(receiptPair[0].json().status,'PART_RECEIVED');
    assert.equal(receiptPair[0].json().totalMinor,'400000');
    assert.equal(receiptPair[0].json().payableRecorded,true);
    assert.equal((await send(oa,a,'POST','/purchases/'+orderId+'/receipts',{...firstBody,reference:'DIFFERENT'},receiptKey)).statusCode,409);
    assert.equal((await send(oa,a,'POST','/purchases/'+orderId+'/receipts',
      {reference:null,lines:[{purchaseOrderLineId:sackLine,receivePacks:'2'}]},randomUUID())).statusCode,422,
      'second shipment cannot over-receive two more sacks');
    let stock=await ownerDB.query('SELECT stock_on_hand::text AS stock FROM catalog_products WHERE shop_id=$1 AND id=$2',[a,p]);
    assert.equal(stock.rows[0].stock,'25000');
    const last=await send(oa,a,'POST','/purchases/'+orderId+'/receipts',{
      reference:'QA-SHIPMENT-2',lines:[
        {purchaseOrderLineId:sackLine,receivePacks:'1'},
        {purchaseOrderLineId:cartonLine,receivePacks:'10'}
      ]
    },randomUUID());
    assert.equal(last.statusCode,201,last.body);
    assert.equal(last.json().status,'RECEIVED');
    assert.equal(last.json().totalMinor,'500000');
    stock=await ownerDB.query('SELECT stock_on_hand::text AS stock FROM catalog_products WHERE shop_id=$1 AND id=$2',[a,p]);
    assert.equal(stock.rows[0].stock,'50000');
    stock=await ownerDB.query('SELECT stock_on_hand::text AS stock FROM catalog_products WHERE shop_id=$1 AND id=$2',[a,p2]);
    assert.equal(stock.rows[0].stock,'120');
    assert.equal((await send(oa,a,'POST','/purchases/'+orderId+'/receipts',firstBody,randomUUID())).statusCode,409);
    assert.equal((await ownerDB.query("SELECT count(*)::int AS n FROM stock_movements WHERE shop_id=$1 AND kind='PURCHASE'",[a])).rows[0].n,3);
    assert.equal((await ownerDB.query('SELECT count(*)::int AS n FROM purchase_receipt_lines WHERE shop_id=$1',[a])).rows[0].n,3);
    assert.equal((await ownerDB.query('SELECT count(*)::int AS n FROM purchase_receipts WHERE shop_id=$1',[a])).rows[0].n,2);
    assert.equal((await ownerDB.query('SELECT count(*)::int AS n FROM expenses WHERE shop_id=$1',[a])).rows[0].n,0);
    const payables=await send(oa,a,'GET','/purchases/'+orderId+'/payables');
    assert.equal(payables.statusCode,200,payables.body);
    assert.equal(payables.json().payables.length,2);
    assert.equal(payables.json().payables.reduce((n:number,x:{originalMinor:string})=>n+Number(x.originalMinor),0),900000);
    // G01 supplier return: exact quantity, credit, immutable stock movement and
    // no fake refund of payments that were previously made.
    const cartonsPayableId=last.json().payableId as string;
    const cartonPayable=payables.json().payables.find((x:{payableId:string})=>x.payableId===cartonsPayableId);
    assert.ok(cartonPayable);
    const cartonReceiptLine=cartonPayable.lines.find((x:{saleUnitCode:string})=>x.saleUnitCode==='PCS');
    assert.ok(cartonReceiptLine);
    const returnBody={purchaseReceiptLineId:cartonReceiptLine.receiptLineId as string,
      returnBaseUnits:'12',reason:'QA damaged carton to supplier',reference:'SRET-'+suffix};
    assert.equal((await send(cashier,a,'POST','/purchase-payables/'+cartonsPayableId+'/returns',returnBody,randomUUID())).statusCode,403);
    assert.equal((await send(oa,b,'POST','/purchase-payables/'+cartonsPayableId+'/returns',returnBody,randomUUID())).statusCode,403);
    assert.equal((await send(ob,b,'POST','/purchase-payables/'+cartonsPayableId+'/returns',returnBody,randomUUID())).statusCode,404);
    assert.equal((await send(oa,a,'POST','/purchase-payables/'+cartonsPayableId+'/returns',
      {...returnBody,purchaseReceiptLineId:payables.json().payables.find((x:{payableId:string})=>x.payableId===receiptPair[0].json().payableId).lines[0].receiptLineId},randomUUID())).statusCode,422,
      'cannot credit a receipt line belonging to another payable');
    const returnKey=randomUUID();
    const returnPair=await Promise.all([
      send(oa,a,'POST','/purchase-payables/'+cartonsPayableId+'/returns',returnBody,returnKey),
      send(oa,a,'POST','/purchase-payables/'+cartonsPayableId+'/returns',returnBody,returnKey)
    ]);
    assert.deepEqual(returnPair.map(x=>x.statusCode).sort(),[200,201],returnPair.map(x=>x.body).join('\n'));
    assert.equal(returnPair[0].json().returnId,returnPair[1].json().returnId);
    assert.equal(returnPair[0].json().creditMinor,'10000');
    assert.equal(returnPair[0].json().remainingDueMinor,'490000');
    assert.equal(returnPair[0].json().bankRefundRecorded,false);
    assert.equal((await send(oa,a,'POST','/purchase-payables/'+cartonsPayableId+'/returns',
      {...returnBody,returnBaseUnits:'6'},returnKey)).statusCode,409);
    assert.equal((await send(oa,a,'POST','/purchase-payables/'+cartonsPayableId+'/returns',
      {...returnBody,returnBaseUnits:'109'},randomUUID())).statusCode,422);
    let currentStock=await ownerDB.query('SELECT stock_on_hand::text AS stock,reserved_pieces::text AS reserved FROM catalog_products WHERE shop_id=$1 AND id=$2',[a,p2]);
    assert.equal(currentStock.rows[0].stock,'108');
    assert.equal(currentStock.rows[0].reserved,'0');
    await ownerDB.query('UPDATE catalog_products SET reserved_pieces=108 WHERE shop_id=$1 AND id=$2',[a,p2]);
    assert.equal((await send(oa,a,'POST','/purchase-payables/'+cartonsPayableId+'/returns',
      {...returnBody,returnBaseUnits:'1'},randomUUID())).statusCode,422,'reserved stock cannot be returned');
    await ownerDB.query('UPDATE catalog_products SET reserved_pieces=0 WHERE shop_id=$1 AND id=$2',[a,p2]);
    const afterReturn=await send(oa,a,'GET','/purchases/'+orderId+'/payables');
    const credited=afterReturn.json().payables.find((x:{payableId:string})=>x.payableId===cartonsPayableId);
    assert.equal(credited.creditedMinor,'10000');
    assert.equal(credited.dueMinor,'490000');
    assert.equal(credited.lines.find((x:{receiptLineId:string})=>x.receiptLineId===cartonReceiptLine.receiptLineId).returnedBaseUnits,'12');
    assert.equal((await ownerDB.query('SELECT count(*)::int AS n FROM purchase_supplier_returns WHERE shop_id=$1',[a])).rows[0].n,1);
    assert.equal((await ownerDB.query("SELECT count(*)::int AS n FROM stock_movements WHERE shop_id=$1 AND kind='SUPPLIER_RETURN'",[a])).rows[0].n,1);
    const settleCartons=await send(oa,a,'POST','/purchase-payables/'+cartonsPayableId+'/payments',
      {amountMinor:490000,method:'CASH',reference:null},randomUUID());
    assert.equal(settleCartons.statusCode,201,settleCartons.body);
    assert.equal(settleCartons.json().remainingDueMinor,'0');
    // 039: paid Supplier return creates a claim, not negative AP or a fake bank refund.
    const paidReturn=await send(oa,a,'POST','/purchase-payables/'+cartonsPayableId+'/returns',
      {...returnBody,returnBaseUnits:'1'},randomUUID());
    assert.equal(paidReturn.statusCode,201,paidReturn.body);
    assert.equal(paidReturn.json().apOffsetMinor,'0');
    assert.equal(paidReturn.json().refundReceivableMinor,'833');
    assert.equal(paidReturn.json().remainingDueMinor,'0');
    assert.equal(paidReturn.json().receivedMoney,false);
    const payableId=receiptPair[0].json().payableId as string;
    assert.equal((await send(cashier,a,'GET','/purchases/'+orderId+'/payables')).statusCode,403);
    assert.equal((await send(cashier,a,'POST','/purchase-payables/'+payableId+'/payments',{
      amountMinor:100000,method:'MANUAL_BANK',reference:'TRX-1'
    },randomUUID())).statusCode,403);
    const payBody={amountMinor:100000,method:'MANUAL_BANK',reference:'manual-reference'};
    const paymentKey=randomUUID();
    const payPair=await Promise.all([
      send(oa,a,'POST','/purchase-payables/'+payableId+'/payments',payBody,paymentKey),
      send(oa,a,'POST','/purchase-payables/'+payableId+'/payments',payBody,paymentKey)
    ]);
    assert.deepEqual(payPair.map(x=>x.statusCode).sort(),[200,201],payPair.map(x=>x.body).join('\n'));
    assert.equal(payPair[0].json().paymentId,payPair[1].json().paymentId);
    assert.equal(payPair[0].json().recordedOnly,true);
    assert.equal(payPair[0].json().remainingDueMinor,'300000');
    assert.equal((await send(oa,a,'POST','/purchase-payables/'+payableId+'/payments',
      {...payBody,amountMinor:2},paymentKey)).statusCode,409);
    assert.equal((await send(oa,a,'POST','/purchase-payables/'+payableId+'/payments',
      {...payBody,amountMinor:300001},randomUUID())).statusCode,422);
    const settled=await send(oa,a,'POST','/purchase-payables/'+payableId+'/payments',
      {amountMinor:300000,method:'CASH',reference:null},randomUUID());
    assert.equal(settled.statusCode,201,settled.body);
    assert.equal(settled.json().remainingDueMinor,'0');
    assert.equal((await send(oa,a,'POST','/purchase-payables/'+payableId+'/payments',
      {...payBody,amountMinor:1},randomUUID())).statusCode,422);
    assert.equal((await ownerDB.query('SELECT count(*)::int AS n FROM purchase_supplier_payments WHERE shop_id=$1',[a])).rows[0].n,3);
    assert.equal((await ownerDB.query('SELECT count(*)::int AS n FROM expenses WHERE shop_id=$1',[a])).rows[0].n,0);
    await runtimeDB.query('BEGIN');
    try{
      await runtimeDB.query("SELECT set_config('app.shop_id',$1,true)",[b]);
      assert.equal((await runtimeDB.query('SELECT count(*)::int AS n FROM purchase_receipts WHERE shop_id=$1',[a])).rows[0].n,0,
        'other tenant cannot see receiving records');
      assert.equal((await runtimeDB.query('SELECT count(*)::int AS n FROM purchase_supplier_returns WHERE shop_id=$1',[a])).rows[0].n,0,
        'other tenant cannot see vendor returns');
    }finally{await runtimeDB.query('ROLLBACK').catch(()=>undefined);}
    // G04: Optional walk-in cash sale contains NO invented customer identity.
    const walkinBody={customer:null,lines:[{
      description:'Walk-in QA no catalog',quantity:'1',unitPriceMinor:12500
    }],payments:[{method:'CASH',amountMinor:12500}]};
    assert.equal((await send(oa,a,'GET','/walk-in-policy')).json().enabled,false);
    assert.equal((await send(cashier,a,'PUT','/walk-in-policy',{enabled:true})).statusCode,403);
    assert.equal((await send(oa,b,'PUT','/walk-in-policy',{enabled:true})).statusCode,403);
    assert.equal((await send(oa,a,'POST','/bills',walkinBody,randomUUID())).statusCode,403,
      'walk-in default OFF must fail closed');
    const enable=await send(oa,a,'PUT','/walk-in-policy',{enabled:true});
    assert.equal(enable.statusCode,200,enable.body);
    assert.equal(enable.json().enabled,true);
    assert.equal((await send(cashier,a,'GET','/walk-in-policy')).json().enabled,true);
    assert.equal((await send(ob,b,'GET','/walk-in-policy')).json().enabled,false);
    const oldCustomers=Number((await ownerDB.query('SELECT COUNT(*)::int AS n FROM customers WHERE shop_id=$1',[a])).rows[0].n);
    const walkKey=randomUUID();
    const walkPair=await Promise.all([
      send(cashier,a,'POST','/bills',walkinBody,walkKey),
      send(cashier,a,'POST','/bills',walkinBody,walkKey)
    ]);
    assert.deepEqual(walkPair.map(x=>x.statusCode).sort(),[200,201],walkPair.map(x=>x.body).join('\n'));
    assert.equal(walkPair[0].json().id,walkPair[1].json().id);
    assert.equal(Number((await ownerDB.query('SELECT COUNT(*)::int AS n FROM customers WHERE shop_id=$1',[a])).rows[0].n),oldCustomers);
    const anonymous=await ownerDB.query('SELECT customer_id,customer_name,customer_phone,customer_address,total_minor,paid_minor FROM invoices WHERE shop_id=$1 AND id=$2',
      [a,walkPair[0].json().id]);
    assert.equal(anonymous.rowCount,1);
    for(const field of ['customer_id','customer_name','customer_phone','customer_address'])
      assert.equal(anonymous.rows[0][field],null,'no fake directory history or name');
    assert.equal(anonymous.rows[0].total_minor,anonymous.rows[0].paid_minor,'walk-in always paid in full');
    assert.equal((await send(oa,a,'PUT','/walk-in-policy',{enabled:false})).statusCode,200);
    assert.equal((await send(cashier,a,'POST','/bills',walkinBody,randomUUID())).statusCode,403);
    assert.equal((await send(cashier,a,'POST','/bills',{
      ...walkinBody,customer:{name:'',phone:''}
    },randomUUID())).statusCode,422,
      'blank fake customer is still invalid');
    await ownerDB.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[a,oa.id]);
    assert.equal((await send(oa,a,'POST','/suppliers',{...supp,name:'Blocked New Supplier'})).statusCode,403);
  }finally{
    await app.close();await ownerDB.end();await runtimeDB.end();
  }
});
