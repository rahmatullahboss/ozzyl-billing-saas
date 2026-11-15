import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {packedSaleBaseQuantity} from '../shared/sale-unit-contract.js';
import {normalizeRetailScan} from '../shared/barcode-standards.js';

test('exact integer multi-UOM and distinct internal barcode',()=>{
  assert.equal(packedSaleBaseQuantity('1',120),120);
  assert.equal(packedSaleBaseQuantity('2',12),24);
  for(const value of ['0','0.5','-1','1.1','100000000','1e3'])
    assert.throws(()=>packedSaleBaseQuantity(value,12));
  assert.throws(()=>packedSaleBaseQuantity('9999999',120));
  assert.match(normalizeRetailScan('u0123456789abcdef')??'',/^U[0-9A-F]{16}$/);
});

test('real PG18 Owner-defined Box+Piece, price and barcode, one stock, invoice snapshot, replay and void',{
  skip:process.env.SALE_UNIT_PG_QA!=='YES',timeout:95000
},async()=>{
  const {config}=await import('../src/config.js');
  const ownerUrl=new URL(config.ownerUrl),appUrl=new URL(config.databaseUrl);
  assert.equal(ownerUrl.hostname,'127.0.0.1');
  assert.equal(ownerUrl.port,'55492');
  assert.match(ownerUrl.pathname,/^\/ozzyl_multi_uom_qa_/);
  assert.equal(ownerUrl.pathname,appUrl.pathname);
  assert.equal(config.production,false);
  const {buildApp}=await import('../src/app.js');
  const {sessionTokenHash,cookieName}=await import('../src/auth.js');
  const admin=new pg.Client({connectionString:ownerUrl.toString()});
  await admin.connect();
  const app=await buildApp();await app.ready();
  const salt=randomUUID().replaceAll('-','').slice(0,9);
  try{
    const createUser=async(id:string)=>{
      const token=randomUUID()+randomUUID();
      await admin.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'TEST',now())",
        [id,'uom-'+salt+'-'+id.slice(0,6)+'@example.invalid','Owner '+salt]);
      await admin.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '2 hours')",
        [sessionTokenHash(token),id]);
      return cookieName+'='+token;
    };
    const ownerId=randomUUID(),foreignId=randomUUID(),cashierId=randomUUID();
    const ownerCookie=await createUser(ownerId),foreignCookie=await createUser(foreignId);
    const cashierCookie=await createUser(cashierId);
    const shopId=randomUUID(),foreignShop=randomUUID();
    for(const [id,actor,slug] of [[shopId,ownerId,'a'],[foreignShop,foreignId,'b']]){
      await admin.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '30 days')",
        [id,'uom-'+salt+'-'+slug,'Unit Shop',actor]);
      await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",
        [id,actor]);
    }
    await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",
      [shopId,cashierId]);
    const product=await admin.query(
      "INSERT INTO catalog_products(shop_id,name,sku,unit_price_minor,active,track_stock,stock_on_hand,unit_code) VALUES($1,$2,$3,1500,true,true,240,'PCS') RETURNING id",
      [shopId,'Biscuit '+salt,'BIS-'+salt]);
    const productId=product.rows[0].id as string;
    const send=async(cookie:string,shop:string,method:'GET'|'POST'|'PATCH',route:string,body?:object,idem?:string)=>
      app.inject({method,url:'/api/shops/'+shop+route,headers:{
        cookie,'x-ozzyl-client':'1',...(idem?{'idempotency-key':idem}:{})
      },...(body===undefined?{}:{payload:body})});
    const unitRoute='/products/'+productId+'/sale-units';
    const body={label:'Box',baseUnitsPerUnit:12,unitPriceMinor:15000,wholesalePriceMinor:14400};
    assert.equal((await send(cashierCookie,shopId,'POST',unitRoute,body,randomUUID())).statusCode,403);
    assert.equal((await send(ownerCookie,foreignShop,'GET',unitRoute)).statusCode,403);
    assert.equal((await send(ownerCookie,shopId,'POST',unitRoute,body)).statusCode,422);
    const idem=randomUUID();
    const created=await send(ownerCookie,shopId,'POST',unitRoute,body,idem);
    assert.equal(created.statusCode,201,created.body);
    const unit=created.json().unit as {id:string;barcodeCode:string};
    assert.match(unit.barcodeCode,/^U[0-9A-F]{16}$/);
    const replay=await send(ownerCookie,shopId,'POST',unitRoute,body,idem);
    assert.equal(replay.statusCode,200,replay.body);
    assert.equal(replay.json().unit.id,unit.id);
    assert.equal((await send(ownerCookie,shopId,'POST',unitRoute,{...body,label:'Different'},idem)).statusCode,409);
    const cashierUnits=await send(cashierCookie,shopId,'GET',unitRoute);
    assert.equal(cashierUnits.statusCode,200,cashierUnits.body);
    assert.equal(cashierUnits.json().units[0].wholesalePriceMinor,undefined,
      'cashier must not see wholesale owner price');
    const scan=await send(cashierCookie,shopId,'GET','/products/scan/'+unit.barcodeCode);
    assert.equal(scan.statusCode,200,scan.body);
    assert.equal(scan.json().saleUnit.baseUnitsPerUnit,12);
    assert.equal(scan.json().saleUnit.unitPriceMinor,15000);
    assert.equal((await send(foreignCookie,foreignShop,'GET','/products/scan/'+unit.barcodeCode)).statusCode,404);
    const customer={name:'Sale Unit Buyer',phone:'01712345678',address:null};
    const oneBox={description:'Biscuit '+salt,productId,quantity:'1',unitPriceMinor:15000,saleUnitId:unit.id};
    const fivePcs={description:'Biscuit '+salt,productId,quantity:'5',unitPriceMinor:1500};
    const saleBody={customer,lines:[oneBox,fivePcs],payments:[{method:'CASH',amountMinor:22500}]};
    const badPrice=await send(cashierCookie,shopId,'POST','/bills',
      {...saleBody,lines:[{...oneBox,unitPriceMinor:14000},fivePcs],payments:[{method:'CASH',amountMinor:21500}]},randomUUID());
    assert.equal(badPrice.statusCode,409,badPrice.body);
    const fractional=await send(cashierCookie,shopId,'POST','/bills',
      {...saleBody,lines:[{...oneBox,quantity:'0.5'},fivePcs],
        payments:[{method:'CASH',amountMinor:15000}]},randomUUID());
    assert.ok(fractional.statusCode>=400,fractional.body);
    const key=randomUUID();
    const posted=await send(cashierCookie,shopId,'POST','/bills',saleBody,key);
    assert.equal(posted.statusCode,201,posted.body);
    const billId=posted.json().id as string;
    const second=await send(cashierCookie,shopId,'POST','/bills',saleBody,key);
    assert.equal(second.statusCode,200,second.body);
    assert.equal(second.json().id,billId);
    const after=await admin.query('SELECT stock_on_hand::int AS n FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopId,productId]);
    assert.equal(after.rows[0].n,223,'1 Box + 5 pieces decrements exactly 17 PCS');
    const snapshots=await admin.query(
      'SELECT quantity::text,unit_price_minor::int,sale_unit_label,sale_unit_factor::int,sale_base_units::int FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 ORDER BY line_no',
      [shopId,billId]);
    assert.equal(snapshots.rows[0].sale_unit_label,'Box');
    assert.equal(snapshots.rows[0].sale_unit_factor,12);
    assert.equal(snapshots.rows[0].sale_base_units,12);
    assert.equal(snapshots.rows[1].sale_unit_label,null);
    const receipt=await send(cashierCookie,shopId,'GET','/bills/'+billId+'/receipt');
    assert.equal(receipt.statusCode,200,receipt.body);
    assert.equal(receipt.json().lines[0].saleUnitLabel,'Box');
    const reversed=await send(ownerCookie,shopId,'POST','/bills/'+billId+'/void',
      {reason:'Multi unit QA validated full rollback'});
    assert.equal(reversed.statusCode,200,reversed.body);
    const stock=await admin.query('SELECT stock_on_hand::int AS n FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopId,productId]);
    assert.equal(stock.rows[0].n,240,'void restores originally recorded 17 physical units');
    const movements=await admin.query(
      "SELECT kind,delta_pieces::int FROM stock_movements WHERE shop_id=$1 AND product_id=$2 AND kind IN('SALE','VOID')",
      [shopId,productId]);
    assert.equal(movements.rows.filter(x=>x.kind==='SALE').reduce((n,x)=>n+x.delta_pieces,0),-17);
    assert.equal(movements.rows.filter(x=>x.kind==='VOID').reduce((n,x)=>n+x.delta_pieces,0),17);
    // A full recorded refund must use the originally posted stock movements,
    // never re-evaluate the current UOM factor or current price.
    const refundedSale=await send(cashierCookie,shopId,'POST','/bills',saleBody,randomUUID());
    assert.equal(refundedSale.statusCode,201,refundedSale.body);
    const refundBody={confirmed:true,reason:'Whole box full refund verification',
      method:'MANUAL_BANK',expectedAmountMinor:22500};
    const refunded=await send(ownerCookie,shopId,'POST','/bills/'+refundedSale.json().id+'/refund',
      refundBody,randomUUID());
    assert.equal(refunded.statusCode,201,refunded.body);
    assert.equal(refunded.json().amountMinor,22500);
    assert.equal((await admin.query('SELECT stock_on_hand::int AS n FROM catalog_products WHERE shop_id=$1 AND id=$2',
      [shopId,productId])).rows[0].n,240,'refund restores full 17 base pieces');
    // Wholesale price is distinct, requires an authenticated Owner and
    // excludes stacked G11 tier pricing; cashier cannot choose wholesale.
    const wholesaleLine={...oneBox,unitPriceMinor:14400,saleUnitPriceMode:'WHOLESALE'};
    const wholesaleBody={customer,lines:[wholesaleLine],
      payments:[{method:'CASH',amountMinor:14400}]};
    const cashierDenied=await send(cashierCookie,shopId,'POST','/bills',wholesaleBody,randomUUID());
    assert.equal(cashierDenied.statusCode,403,cashierDenied.body);
    const wholesale=await send(ownerCookie,shopId,'POST','/bills',wholesaleBody,randomUUID());
    assert.equal(wholesale.statusCode,201,wholesale.body);
    const wholesaleId=wholesale.json().id as string;
    assert.equal((await admin.query(
      'SELECT sale_unit_price_mode AS mode,sale_base_units::int AS base FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2',
      [shopId,wholesaleId])).rows[0].mode,'WHOLESALE');
    assert.equal((await admin.query(
      'SELECT stock_on_hand::int AS n FROM catalog_products WHERE shop_id=$1 AND id=$2',
      [shopId,productId])).rows[0].n,228,'wholesale one-box sale removes 12 base units');
    const wholeVoid=await send(ownerCookie,shopId,'POST','/bills/'+wholesaleId+'/void',
      {reason:'Wholesale packed invoice QA reversal'});
    assert.equal(wholeVoid.statusCode,200,wholeVoid.body);
    assert.equal((await admin.query(
      'SELECT stock_on_hand::int AS n FROM catalog_products WHERE shop_id=$1 AND id=$2',
      [shopId,productId])).rows[0].n,240);
    // Factor is never changed by price revision, invoice immutable even after unit disable.
    const disabled=await send(ownerCookie,shopId,'PATCH',unitRoute+'/'+unit.id,{active:false},randomUUID());
    assert.equal(disabled.statusCode,200,disabled.body);
    assert.equal((await send(cashierCookie,shopId,'GET','/products/scan/'+unit.barcodeCode)).statusCode,404);
    assert.equal((await admin.query('SELECT sale_unit_factor::int AS n FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2 AND line_no=1',[shopId,billId])).rows[0].n,12);
  }finally{await app.close();await admin.end();}
});
