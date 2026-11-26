import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';

/**
 * Disposable PG18 ONLY: original opening asset -> physical SALE -> inspected
 * partial RETURN, then source-backed Owner page and 30/60/90 period totals.
 * Real role/RLS/HTTP proof, not a mocked reporting adapter.
 */
test('Agent07 PG18: 2-shop source COGS, refund-adjusted margin and Owner-only comparison',
  {timeout:90000},async t=>{
  const {config}=await import('../src/config.js');
  const runtime=new URL(config.databaseUrl),ownerUrl=new URL(config.ownerUrl);
  if(process.env.AGENT07_G14_REAL_PG!=='1'||config.production||
     runtime.hostname!=='127.0.0.1'||ownerUrl.hostname!=='127.0.0.1'||
     runtime.port!=='55492'||ownerUrl.port!=='55492'||
     runtime.username!=='ozzyl_app'||ownerUrl.username!=='ozzyl_owner'||
     !/^\/ozzyl_agent07_margin_[0-9a-f]{16}$/.test(runtime.pathname)||
     ownerUrl.pathname!==runtime.pathname){
    t.skip('Requires guarded disposable PostgreSQL 18 database');
    return;
  }
  const owner=new pg.Client({connectionString:config.ownerUrl});
  await owner.connect();
  const {scopedTx,pool}=await import('../src/db.js');
  let app:Awaited<ReturnType<typeof import('../src/app.js')['buildApp']>>|undefined;
  t.after(async()=>{
    await app?.close().catch(()=>undefined);
    await pool.end().catch(()=>undefined);
    await owner.end().catch(()=>undefined);
  });
  const uuid=()=>randomUUID();
  const ownerA=uuid(),cashier=uuid(),ownerB=uuid(),shopA=uuid(),shopB=uuid();
  const productA=uuid(),productB=uuid(),invoiceA=uuid(),invoiceB=uuid();
  const lineA=uuid(),lineB=uuid(),partialReturnId=uuid();
  let acceptedPurchase:{receiptId:string;receiptLineId:string;payableId:string}|null=null;
  const cookies=new Map<string,string>();
  for(const [id,role] of [[ownerA,'owner-a'],[cashier,'cashier'],[ownerB,'owner-b']] as const){
    const token=uuid()+uuid();
    cookies.set(role,'ozzyl_session='+token);
    await owner.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
      VALUES($1,$2,$3,'QA',now())`,
      [id,'agent07-'+role+'-'+uuid()+'@example.invalid',role]);
    await owner.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
      VALUES($1,$2,now()+interval '1 day')`,
      [createHash('sha256').update(token).digest('hex'),id]);
  }
  for(const [shop,id,suffix] of [[shopA,ownerA,'a'],[shopB,ownerB,'b']] as const){
    await owner.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until)
      VALUES($1,$2,$3,$4,now()+interval '30 days')`,
      [shop,'agent07-margin-'+suffix+'-'+uuid().slice(0,12),'QA '+suffix,id]);
    await owner.query(`INSERT INTO memberships(shop_id,user_id,role,active)
      VALUES($1,$2,'OWNER',true)`,[shop,id]);
  }
  await owner.query(`INSERT INTO memberships(shop_id,user_id,role,active)
    VALUES($1,$2,'CASHIER',true)`,[shopA,cashier]);

  async function seededTenant<T>(shop:string,doWork:()=>Promise<T>):Promise<T>{
    await owner.query('BEGIN');
    try{
      await owner.query("SELECT set_config('app.shop_id',$1,true)",[shop]);
      const result=await doWork();
      await owner.query('COMMIT');
      return result;
    }catch(error){await owner.query('ROLLBACK').catch(()=>undefined);throw error;}
  }

  async function stockFixture(shop:string,product:string,actor:string,
    invoice:string,line:string,invoiceNo:number,qty:number,
    inventoryQty:number,openingCost:number,saleTotal:number,
    source:'APPROVED_OPENING'|'VERIFIED_RECEIPT'='APPROVED_OPENING'):Promise<void>{
    await seededTenant(shop,async()=>{
      await owner.query(`INSERT INTO catalog_products
        (id,shop_id,name,unit_price_minor,track_stock,stock_on_hand,unit_code)
        VALUES($1,$2,'Evidence-backed item '||substr($1::uuid::text,1,8),5000,true,$3,'PCS')`,
        [product,shop,source==='VERIFIED_RECEIPT'?0:inventoryQty]);
      if(source==='APPROVED_OPENING'){
        await owner.query(`INSERT INTO cogs_opening_evidence
          (shop_id,product_id,physical_base,approved_asset_minor,evidence_reference,approved_by)
          VALUES($1,$2,$3,$4,'Agent07 verified physical inventory opening', $5)`,
          [shop,product,inventoryQty,openingCost,actor]);
      }else{
        // Original purchase cost comes from a received and stock-posted
        // supplier order, NOT the editable catalog purchase price.
        const supplier=uuid(),order=uuid(),orderLine=uuid(),receipt=uuid(),receiptLine=uuid();
        assert.equal(openingCost%inventoryQty,0);
        await owner.query(`INSERT INTO retail_suppliers
          (id,shop_id,name,created_by) VALUES($1,$2,'Source verified supplier',$3)`,
          [supplier,shop,actor]);
        await owner.query(`INSERT INTO purchase_orders
          (id,shop_id,supplier_id,status,total_minor,created_by,confirmed_by,confirmed_at)
          VALUES($1,$2,$3,'ORDERED',$4,$5,$5,now())`,
          [order,shop,supplier,openingCost,actor]);
        await owner.query(`INSERT INTO purchase_order_lines
          (id,shop_id,purchase_order_id,product_id,line_no,product_name,
           sale_unit_code,package_label,base_units_per_pack,pack_quantity,
           ordered_base_units,unit_cost_minor,line_total_minor)
          VALUES($1,$2,$3,$4,1,'Verified purchased item','PCS','box',$5,1,$6,$7,$8)`,
          [orderLine,shop,order,product,inventoryQty,inventoryQty,openingCost,openingCost]);
        await owner.query(`INSERT INTO purchase_receipts
          (id,shop_id,order_id,received_by,total_minor)
          VALUES($1,$2,$3,$4,$5)`,
          [receipt,shop,order,actor,openingCost]);
        await owner.query(`INSERT INTO purchase_receipt_lines
          (id,shop_id,receipt_id,order_id,purchase_order_line_id,product_id,
           received_pack_quantity,received_base_units,received_cost_minor,stock_before,stock_after)
          VALUES($1,$2,$3,$4,$5,$6,1,$7,$8,0,$9)`,
          [receiptLine,shop,receipt,order,orderLine,product,inventoryQty,openingCost,inventoryQty]);
        const payable=uuid();
        await owner.query(`INSERT INTO purchase_payables
          (id,shop_id,receipt_id,order_id,supplier_id,original_amount_minor)
          VALUES($1,$2,$3,$4,$5,$6)`,
          [payable,shop,receipt,order,supplier,openingCost]);
        acceptedPurchase={receiptId:receipt,receiptLineId:receiptLine,payableId:payable};
        await owner.query(`UPDATE catalog_products SET stock_on_hand=$3
          WHERE shop_id=$1 AND id=$2`,[shop,product,inventoryQty]);
        await owner.query(`INSERT INTO stock_movements
          (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,
           after_pieces,reason,purchase_receipt_line_id)
          VALUES($1,$2,$3,'PURCHASE',$4,0,$4,'Original verified physical receipt',$5)`,
          [shop,product,actor,inventoryQty,receiptLine]);
      }
      await owner.query(`INSERT INTO invoices
        (id,shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor)
        VALUES($1,$2,$3,$4,'POSTED',$5,$5)`,
        [invoice,shop,invoiceNo,actor,saleTotal]);
      await owner.query(`INSERT INTO invoice_lines
        (id,shop_id,invoice_id,line_no,description,quantity,
         unit_price_minor,total_minor,product_id,requires_delivery)
         VALUES($1,$2,$3,1,'Original invoice physical item',$4,$5,$6,$7,false)`,
        [line,shop,invoice,qty,saleTotal/qty,saleTotal,product]);
      await owner.query(`UPDATE catalog_products SET stock_on_hand=$3
        WHERE shop_id=$1 AND id=$2`,[shop,product,inventoryQty-qty]);
      await owner.query(`INSERT INTO stock_movements
        (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,
         after_pieces,reason,invoice_line_id)
         VALUES($1,$2,$3,'SALE',$4,$5,$6,'Actual physical sale',$7)`,
        [shop,product,actor,-qty,inventoryQty,inventoryQty-qty,line]);
    });
  }
  await stockFixture(shopA,productA,ownerA,invoiceA,lineA,701,2,3,4500,10000);
  await stockFixture(shopB,productB,ownerB,invoiceB,lineB,702,1,2,2000,7000,'VERIFIED_RECEIPT');

  await seededTenant(shopA,async()=>{
    await owner.query(`INSERT INTO invoice_order_partial_returns
      (id,shop_id,invoice_id,actor_user_id,credit_minor,refund_minor,reason)
      VALUES($1,$2,$3,$4,5000,0,'Inspected partial physical return')`,
      [partialReturnId,shopA,invoiceA,ownerA]);
    await owner.query(`INSERT INTO invoice_order_partial_return_lines
      (shop_id,partial_return_id,invoice_id,invoice_line_id,quantity,
       unhanded_quantity,received_quantity,released_pieces,restocked_pieces,
       credit_minor,inspected,restockable)
      VALUES($1,$2,$3,$4,1,0,1,0,1,5000,true,true)`,
      [shopA,partialReturnId,invoiceA,lineA]);
    await owner.query(`UPDATE catalog_products SET stock_on_hand=2
      WHERE shop_id=$1 AND id=$2`,[shopA,productA]);
    await owner.query(`INSERT INTO stock_movements
      (shop_id,product_id,actor_user_id,kind,delta_pieces,before_pieces,
       after_pieces,reason,invoice_line_id,order_partial_return_id)
       VALUES($1,$2,$3,'RETURN',1,1,2,'Inspected restockable partial return',$4,$5)`,
      [shopA,productA,ownerA,lineA,partialReturnId]);
  });
  // Supplier credit/physical return is a new immutable event. It must
  // never rewrite the OLD invoice's already recognized sale-time COGS.
  assert.ok(acceptedPurchase);
  const source=acceptedPurchase as {receiptId:string;receiptLineId:string;payableId:string};
  await seededTenant(shopB,async()=>{
    const returnId=uuid();
    await owner.query(`INSERT INTO purchase_supplier_returns
      (id,shop_id,payable_id,receipt_id,purchase_receipt_line_id,
       product_id,returned_base_units,credit_minor,stock_before,stock_after,
       reason,recorded_by)
      VALUES($1,$2,$3,$4,$5,$6,1,1000,1,0,'Physical supplier adjustment', $7)`,
      [returnId,shopB,source.payableId,source.receiptId,
        source.receiptLineId,productB,ownerB]);
    await owner.query(`UPDATE catalog_products SET stock_on_hand=0
      WHERE shop_id=$1 AND id=$2`,[shopB,productB]);
    await owner.query(`INSERT INTO stock_movements
      (shop_id,product_id,actor_user_id,kind,delta_pieces,
       before_pieces,after_pieces,reason,purchase_supplier_return_id)
      VALUES($1,$2,$3,'SUPPLIER_RETURN',-1,1,0,
       'Actual returned remaining stock to supplier',$4)`,
      [shopB,productB,ownerB,returnId]);
  });
  const adjustment=await seededTenant(shopB,()=>owner.query<{
    kind:string;cost_minor:string|null;unknown_reason:string|null
  }>(`SELECT kind,cost_minor::text,unknown_reason FROM cogs_stock_events
      WHERE shop_id=$1 AND product_id=$2 AND kind='SUPPLIER_RETURN'`,[shopB,productB]));
  assert.equal(adjustment.rowCount,1);
  assert.equal(adjustment.rows[0].cost_minor,null);
  assert.equal(adjustment.rows[0].unknown_reason,'MISSING_COST_EVIDENCE');

  const readCosts=await seededTenant(shopA,()=>owner.query<{
    kind:string;cost_minor:string;unknown_reason:string|null
  }>(`SELECT kind,cost_minor::text,unknown_reason FROM cogs_stock_events
      WHERE shop_id=$1 AND invoice_line_id=$2
      AND kind IN ('SALE','RETURN') ORDER BY kind`,[shopA,lineA]));
  assert.equal(readCosts.rowCount,2);
  assert.deepEqual(Object.fromEntries(readCosts.rows.map(r=>[r.kind,r.cost_minor])),
    {SALE:'3000',RETURN:'1500'});
  assert.ok(readCosts.rows.every(x=>x.unknown_reason===null));

  app=await (await import('../src/app.js')).buildApp();
  await app.ready();
  const headers=(who:string)=>({
    ...(cookies.has(who)?{cookie:cookies.get(who)!}:{}),
    'x-ozzyl-client':'1'
  });
  const margin=(shop:string)=>'/api/shops/'+shop+'/retail/cogs/verified-margin?days=30&page=1&limit=20';
  const compare=(shop:string)=>'/api/shops/'+shop+'/retail/cogs/verified-margin-comparison';
  // Comparison is intentionally limited to 3 requests/IP/min. Simulate
  // separate browser clients instead of exhausting one shared test IP.
  const ipByRole:Record<string,string>={
    anonymous:'10.18.70.1',cashier:'10.18.70.2',
    'owner-a':'10.18.70.3','owner-b':'10.18.70.4'
  };
  const call=(role:string,url:string)=>app!.inject({method:'GET',url,
    headers:headers(role),remoteAddress:ipByRole[role]});

  const sourceProof=(shop:string,product:string)=>
    '/api/shops/'+shop+'/retail/cogs/physical-evidence?productId='+product+'&limit=30';
  assert.equal((await call('anonymous',sourceProof(shopA,productA))).statusCode,401);
  assert.equal((await call('cashier',sourceProof(shopA,productA))).statusCode,403);
  assert.equal((await call('owner-b',sourceProof(shopA,productA))).statusCode,403);
  assert.equal((await call('owner-a',sourceProof(shopB,productB))).statusCode,403);
  const originalA=await call('owner-a',sourceProof(shopA,productA));
  assert.equal(originalA.statusCode,200,originalA.body);
  const physicalA=originalA.json();
  assert.equal(physicalA.exactSaleLotAttributionCertified,false);
  const costSaleA=physicalA.events.find((e:{movementKind:string})=>e.movementKind==='SALE');
  const costReturnA=physicalA.events.find((e:{movementKind:string})=>e.movementKind==='RETURN');
  assert.equal(costSaleA?.status,'APPROVED_OPENING_SOURCE');
  assert.equal(costSaleA?.verifiedPhysicalCostMinor,'3000');
  assert.equal(costReturnA?.status,'INSPECTED_RETURN_COST_VERIFIED');
  assert.equal(costReturnA?.verifiedPhysicalCostMinor,'1500');
  assert.equal(costReturnA?.netProfitMinor,null);
  const originalB=await call('owner-b',sourceProof(shopB,productB));
  assert.equal(originalB.statusCode,200,originalB.body);
  const physicalB=originalB.json();
  const proofPurchase=physicalB.events.find((e:{movementKind:string})=>e.movementKind==='PURCHASE');
  const proofSaleB=physicalB.events.find((e:{movementKind:string})=>e.movementKind==='SALE');
  const proofReturnB=physicalB.events.find((e:{movementKind:string})=>e.movementKind==='SUPPLIER_RETURN');
  assert.equal(proofPurchase?.status,'ORIGINAL_RECEIPT_VERIFIED');
  assert.equal(proofPurchase?.originalReceiptLineId,source.receiptLineId);
  assert.equal(proofPurchase?.originalReceiptCostMinor,'2000');
  assert.equal(proofPurchase?.originalReceiptPackQuantity,'1.000');
  assert.equal(proofPurchase?.originalReceiptBasePerPack,'2');
  assert.equal(proofPurchase?.verifiedPhysicalCostMinor,null);
  assert.equal(proofSaleB?.status,'POOLED_WAC_SOURCE_VERIFIED');
  assert.equal(proofSaleB?.verifiedPhysicalCostMinor,'1000');
  assert.equal(proofReturnB?.status,'UNKNOWN_PHYSICAL_COST');
  assert.equal(proofReturnB?.originalReceiptLineId,source.receiptLineId);
  assert.equal(proofReturnB?.originalReceiptCostMinor,'2000');
  assert.equal(proofReturnB?.verifiedPhysicalCostMinor,null,
    'Supplier credit is NOT verified inventory cost');
  assert.equal(physicalB.providerSettlementIncluded,false);
  assert.equal(physicalB.netProfitMinor,null);

  for(const url of [margin(shopA),compare(shopA)]){
    assert.equal((await call('anonymous',url)).statusCode,401);
    assert.equal((await call('cashier',url)).statusCode,403);
    assert.equal((await call('owner-b',url)).statusCode,403);
  }
  assert.equal((await call('owner-a',margin(shopB))).statusCode,403);
  assert.equal((await call('owner-a',compare(shopB))).statusCode,403);

  const a=await call('owner-a',margin(shopA));
  assert.equal(a.statusCode,200,a.body);
  const rowA=a.json().invoices.find((r:{invoiceId:string})=>r.invoiceId===invoiceA);
  assert.equal(rowA?.coverage,'KNOWN');
  assert.equal(rowA?.netRevenueMinor,'5000');
  assert.equal(rowA?.originalPhysicalCogsMinor,'3000');
  assert.equal(rowA?.recoveredPhysicalCogsMinor,'1500');
  assert.equal(rowA?.netPhysicalCogsMinor,'1500');
  assert.equal(rowA?.grossMarginMinor,'3500');
  assert.equal(rowA?.netProfitMinor,null);
  assert.equal(a.json().verifiedOnlyTotalsOnPage.grossMarginMinor,'3500');
  assert.equal(a.json().productMarginsOnPage[0]?.grossMarginMinor,'3500');

  const b=await call('owner-b',margin(shopB));
  assert.equal(b.statusCode,200,b.body);
  assert.deepEqual([b.json().totalInvoices,b.json().verifiedInvoicesOnPage],
    ['1',1]);
  assert.equal(b.json().invoices[0].grossMarginMinor,'6000');

  const compareA=await call('owner-a',compare(shopA));
  assert.equal(compareA.statusCode,200,compareA.body);
  const resultA=compareA.json();
  assert.equal(resultA.reportState,'COMPLETE_SCAN');
  assert.equal(resultA.scannedInvoices,1);
  assert.equal(resultA.comparisons.length,3);
  assert.equal(resultA.comparisons[0].current.fullPeriodGrossMarginMinor,'3500');
  assert.equal(resultA.comparisons[1].current.fullPeriodGrossMarginMinor,'3500');
  assert.equal(resultA.comparisons[2].current.fullPeriodGrossMarginMinor,'3500');
  assert.equal(resultA.comparisons[0].previous.fullPeriodGrossMarginMinor,'0');
  assert.equal(resultA.comparisons[0].grossMarginChangeBps,null);
  assert.equal(resultA.auditedNetProfit,false);

  const verifiedPurchase=await seededTenant(shopB,()=>owner.query<{
    cost_minor:string;source_evidence:{kind:string;referenceId:string;sourceVersion:string}[]
  }>(`SELECT cost_minor::text,source_evidence FROM cogs_stock_events
      WHERE shop_id=$1 AND invoice_line_id=$2 AND kind='SALE'`,[shopB,lineB]));
  assert.equal(verifiedPurchase.rows[0]?.cost_minor,'1000');
  assert.ok(verifiedPurchase.rows[0]?.source_evidence.some(s=>
    s.kind==='VERIFIED_RECEIPT'&&s.referenceId.length>0&&s.sourceVersion.length>0));

  const compareB=await call('owner-b',compare(shopB));
  assert.equal(compareB.statusCode,200,compareB.body);
  assert.equal(compareB.json().scannedInvoices,1);
  assert.equal(compareB.json().comparisons[0].current.fullPeriodGrossMarginMinor,'6000');

  // Verified inventory asset is NOT the mutable catalog cost estimate.
  // A shop with one unproven stocked product must expose a NULL complete
  // valuation, while preserving the proven original opening/purchase asset.
  const unprovedProduct=uuid();
  await seededTenant(shopA,()=>owner.query(`INSERT INTO catalog_products
    (id,shop_id,name,unit_price_minor,cost_price_minor,track_stock,stock_on_hand)
    VALUES($1,$2,'Unproved opening',5000,9999,true,5)`,
    [unprovedProduct,shopA]));
  const today=new Date(Date.now()+6*3600_000).toISOString().slice(0,10);
  const insights=(shop:string)=>'/api/shops/'+shop+'/retail/analytics/insights?from='+today+'&to='+today;
  assert.equal((await call('cashier',insights(shopA))).statusCode,403);
  assert.equal((await call('owner-b',insights(shopA))).statusCode,403);
  const inventoryA=await call('owner-a',insights(shopA));
  assert.equal(inventoryA.statusCode,200,inventoryA.body);
  assert.equal(inventoryA.json().dailySales[0]?.salesMinor,'5000',
    'After partial return, retail net sales reconcile to original verified margin revenue');
  assert.equal(inventoryA.json().dailySales[0]?.salesMinor,rowA.netRevenueMinor,
    'Analytics-vs-COGS gross revenue source parity');
  const aCoverage=inventoryA.json().verifiedValuation;
  assert.equal(aCoverage.basis,'IMMUTABLE_OPENING_OR_ACCEPTED_RECEIPT');
  assert.equal(aCoverage.verifiedOnlyAssetMinor,'3000');
  assert.equal(aCoverage.completeAssetMinor,null);
  assert.equal(aCoverage.verifiedProducts,1);
  assert.equal(aCoverage.unknownProducts,1);
  assert.equal(aCoverage.unknownBaseUnits,'5');
  assert.equal(aCoverage.netProfitMinor,null);
  assert.ok(BigInt(inventoryA.json().valuation.knownCostValueMinor)>0n,
    'Editable catalog estimate may exist but is NOT verified source cost');
  await seededTenant(shopA,()=>owner.query(
    'UPDATE catalog_products SET cost_price_minor=1 WHERE shop_id=$1 AND id IN ($2,$3)',
    [shopA,productA,unprovedProduct]));
  const repricedInventory=await call('owner-a',insights(shopA));
  assert.equal(repricedInventory.statusCode,200,repricedInventory.body);
  assert.equal(repricedInventory.json().verifiedValuation.verifiedOnlyAssetMinor,'3000',
    'Editable catalog cost must not rewrite immutable physical cost');
  assert.equal(repricedInventory.json().verifiedValuation.completeAssetMinor,null);
  const inventoryB=await call('owner-b',insights(shopB));
  assert.equal(inventoryB.statusCode,200,inventoryB.body);
  assert.equal(inventoryB.json().verifiedValuation.completeAssetMinor,'0',
    'Verified empty inventory is known zero, unlike missing cost');
  assert.equal(inventoryB.json().verifiedValuation.unknownProducts,0);

  const buckets=(shop:string)=>
    '/api/shops/'+shop+'/retail/cogs/verified-daily-monthly?days=90';
  assert.equal((await call('cashier',buckets(shopA))).statusCode,403);
  assert.equal((await call('owner-b',buckets(shopA))).statusCode,403);
  assert.equal((await call('owner-a',buckets(shopB))).statusCode,403);
  const historyA=await call('owner-a',buckets(shopA));
  assert.equal(historyA.statusCode,200,historyA.body);
  assert.equal(historyA.json().periodTotals.fullPeriodGrossMarginMinor,'3500');
  assert.equal(historyA.json().periodTotals.fullPeriodNetPhysicalCogsMinor,'1500');
  assert.equal(historyA.json().monthly.length,1);
  assert.equal(historyA.json().daily.length,1);
  assert.equal(historyA.json().monthly[0].fullPeriodGrossMarginMinor,'3500');
  assert.equal(historyA.json().daily[0].fullPeriodGrossMarginMinor,'3500');
  assert.equal(historyA.json().auditedNetProfit,false);
  assert.equal(historyA.json().netProfitMinor,null);
  assert.equal(historyA.json().collectionIncluded,false);
  const historyB=await call('owner-b',buckets(shopB));
  assert.equal(historyB.statusCode,200,historyB.body);
  assert.equal(historyB.json().periodTotals.fullPeriodGrossMarginMinor,'6000',
    'Shop B supplier adjustment cannot rewrite original sale-time COGS');
  const csv=await call('owner-a',buckets(shopA)+'&format=monthly-csv');
  assert.equal(csv.statusCode,200,csv.body);
  assert.match(String(csv.headers['content-type']),/text\/csv/);
  assert.match(csv.body,/period,invoice_count,verified_count/);
  assert.match(csv.body,/,3500,3500\r?\n/);
  assert.doesNotMatch(csv.body,/Customer|Mobile|Phone|CASH|EXCHANGE_CREDIT/i);
  // An independent browser IP avoids the deliberate per-IP 3/min scan gate.
  const invalidBucket=await app!.inject({method:'GET',
    url:buckets(shopA)+'&format=raw-invoices',headers:headers('owner-a'),
    remoteAddress:'10.18.70.95'});
  assert.equal(invalidBucket.statusCode,422);

  const crossTenant=await scopedTx(shopA,tx=>tx.query(
    'SELECT id FROM cogs_stock_events WHERE shop_id=$1',[shopB]),
    {isolation:'REPEATABLE READ',readOnly:true});
  assert.equal(crossTenant.rowCount,0);
  // Canonical FULL cash refund uses stock kind REFUND (not inspected RETURN).
  // SQL 055 does not certify inventory asset restoration. A unique full
  // reversal can still prove original SALE cost, not a verified net margin.
  const lossProduct=uuid(),lossInvoice=uuid(),lossLine=uuid();
  await stockFixture(shopA,lossProduct,ownerA,lossInvoice,lossLine,703,
    1,2,4000,1000);
  const negativeBefore=await call('owner-a',margin(shopA));
  assert.equal(negativeBefore.statusCode,200,negativeBefore.body);
  const lossBefore=negativeBefore.json().invoices.find(
    (row:{invoiceId:string})=>row.invoiceId===lossInvoice);
  assert.equal(lossBefore?.coverage,'KNOWN');
  assert.equal(lossBefore?.originalPhysicalCogsMinor,'2000');
  assert.equal(lossBefore?.grossMarginMinor,'-1000',
    'Real negative margin must never be clipped to zero');
  await seededTenant(shopA,async()=>{
    const sourceSale=await owner.query<{id:string}>(`
      SELECT id FROM stock_movements
      WHERE shop_id=$1 AND invoice_line_id=$2 AND kind='SALE'`,[shopA,lossLine]);
    assert.equal(sourceSale.rowCount,1);
    await owner.query(`INSERT INTO refund_records
      (shop_id,invoice_id,actor_user_id,original_cashier_user_id,
       amount_minor,method,reason)
      VALUES($1,$2,$3,$3,1000,'CASH','Original full refund evidence')`,
      [shopA,lossInvoice,ownerA]);
    await owner.query(`UPDATE catalog_products SET stock_on_hand=2
      WHERE shop_id=$1 AND id=$2`,[shopA,lossProduct]);
    await owner.query(`INSERT INTO stock_movements
      (shop_id,product_id,actor_user_id,kind,delta_pieces,
       before_pieces,after_pieces,reason,invoice_line_id,reverses_id)
      VALUES($1,$2,$3,'REFUND',1,1,2,'Canonical full physical refund',$4,$5)`,
      [shopA,lossProduct,ownerA,lossLine,sourceSale.rows[0].id]);
    await owner.query(`UPDATE invoices SET status='REFUNDED'
      WHERE shop_id=$1 AND id=$2`,[shopA,lossInvoice]);
  });
  const refundProof=await call('owner-a',sourceProof(shopA,lossProduct));
  assert.equal(refundProof.statusCode,200,refundProof.body);
  const refundEvidence=refundProof.json().events.find(
    (evt:{movementKind:string})=>evt.movementKind==='REFUND');
  assert.equal(refundEvidence?.status,'ORIGINAL_SALE_REFUND_COST_VERIFIED');
  assert.equal(refundEvidence?.verifiedPhysicalCostMinor,'2000');
  assert.equal(refundEvidence?.inventoryAssetDeltaVerified,false);
  assert.ok(refundEvidence?.underlyingUnknownReason,
    'SQL 055 must not pretend full REFUND has verified inventory asset restoration');
  assert.equal(refundEvidence?.netProfitMinor,null);
  const afterFullRefund=await call('owner-a',margin(shopA));
  assert.equal(afterFullRefund.statusCode,200,afterFullRefund.body);
  const refunded=afterFullRefund.json().invoices.find(
    (row:{invoiceId:string})=>row.invoiceId===lossInvoice);
  assert.equal(refunded?.coverage,'INVALID_FINANCIAL_EVIDENCE',
    'Original full REFUND without reconciled return-credit evidence must fail closed');
  assert.equal(refunded?.grossMarginMinor,null);
  assert.equal(refunded?.netProfitMinor,null);

  // A real 1,200-invoice fixture exceeds the 1,000 hard scan ceiling.
  // Assess scoped count planning using native PostgreSQL 18, not simulated
  // source pages, and never publish a partial gross-margin total.
  await seededTenant(shopA,async()=>{
    await owner.query(`INSERT INTO invoices
      (shop_id,invoice_no,cashier_user_id,status,total_minor,paid_minor)
      SELECT $1,10000+g,$2,'POSTED',1,0
      FROM generate_series(1,1200) AS g`,[shopA,ownerA]);
  });
  const bulk=await call('owner-a',compare(shopA));
  assert.equal(bulk.statusCode,200,bulk.body);
  assert.equal(bulk.json().reportState,'TOO_LARGE');
  assert.equal(bulk.json().monetaryTotalsAvailable,false);
  assert.equal(bulk.json().comparisons,null);
  const expandedHistory=await app!.inject({method:'GET',
    url:buckets(shopA),headers:headers('owner-a'),
    remoteAddress:'10.18.70.97'});
  assert.equal(expandedHistory.statusCode,200,expandedHistory.body);
  assert.equal(expandedHistory.json().reportState,'TOO_LARGE');
  assert.equal(expandedHistory.json().periodTotals,null);
  const plan=await scopedTx(shopA,tx=>tx.query(`
    EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON)
    SELECT count(*) FROM invoices i
    WHERE i.shop_id=$1
      AND i.created_at >= (((transaction_timestamp() AT TIME ZONE
       'Asia/Dhaka')::date - 179)::timestamp AT TIME ZONE 'Asia/Dhaka')
      AND i.created_at < (((transaction_timestamp() AT TIME ZONE
       'Asia/Dhaka')::date + 1)::timestamp AT TIME ZONE 'Asia/Dhaka')
      AND i.created_at<=transaction_timestamp()`,[shopA]),
    {isolation:'REPEATABLE READ',readOnly:true});
  const queryPlan=plan.rows[0]['QUERY PLAN'][0] as {
    'Execution Time':number;'Planning Time':number;Plan:unknown
  };
  assert.ok(Number.isFinite(queryPlan['Execution Time']));
  assert.ok(queryPlan['Execution Time']>=0);
  console.log('RI06_DISPOSABLE_PG18_1200_PLUS_LIMIT',JSON.stringify({
    fixtureInvoices:1200,periodScan:'TOO_LARGE',costClaimed:false,
    // This is a one-shot isolated fixture timing, NOT production p95.
    isolatedExplainMs:queryPlan['Execution Time'],
    isolatedExplainPlan:queryPlan.Plan
  }));

  console.log('AGENT07_REAL_PG18_OWNER_CASHIER_TWO_SHOP_COGS_MARGIN_PASS');
});
