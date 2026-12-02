/** Disposable real React/Chromium -> same-origin Fastify -> PG18 Pharmacy QA. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from '@playwright/test';
import type {FastifyInstance} from 'fastify';
import type {Pool,PoolClient} from 'pg';

export async function runOriginalPharmacyBrowserQa(x:{
  app:FastifyInstance;pool:Pool;shop:string;product:string;locA:string;token:string;
}):Promise<void>{
  if(process.env.NODE_ENV==='production'||process.env.SERVE_WEB!=='true'||
    process.env.AGENT4_PHARMACY_REAL_BROWSER_QA!=='YES'||!/^55[0-9]{3}$/.test(process.env.G16_QA_PORT??''))
    throw Error('AGENT4_REAL_BROWSER_DISPOSABLE_ONLY');
  await x.app.listen({host:'127.0.0.1',port:0});
  const addr=x.app.server.address();
  const port=typeof addr==='object'&&addr?addr.port:Number(process.env.G16_QA_PORT)+1;
  const {config}=await import('../src/config.js');
  process.env.APP_ORIGIN='http://127.0.0.1:'+port;
  config.appOrigin=process.env.APP_ORIGIN;
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const scoped=async<T>(f:(tx:PoolClient)=>Promise<T>):Promise<T>=>{
    const tx=await x.pool.connect();
    try{await tx.query('BEGIN');await tx.query("SELECT set_config('app.shop_id',$1,true)",[x.shop]);
      const result=await f(tx);await tx.query('COMMIT');return result;
    }catch(e){await tx.query('ROLLBACK');throw e;}finally{tx.release();}
  };
  try{
    const context=await browser.newContext({viewport:{width:1280,height:900}});
    try{
      await context.addCookies([{name:'ozzyl_session',value:x.token,url:'http://127.0.0.1:'+port}]);
      const page=await context.newPage(),errors:string[]=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto('http://127.0.0.1:'+port+'/app/orders',{waitUntil:'domcontentloaded'});
      await page.locator('.tracked-toolbar input').waitFor({state:'visible',timeout:25000});
      const created=process.env.AGENT4_PHARMACY_CHECKOUT_FORM_QA==='YES'
        ? await (async()=>{
          // The *existing production React* Billing Counter -> TrackedCheckout form
          // creates the tracked original order. Do not substitute a browser fetch.
          await page.goto('http://127.0.0.1:'+port+'/app/billing',{waitUntil:'domcontentloaded'});
          const source=page.locator('select[aria-label="Sale location"]');
          if(process.env.A00_232_PHARMACY_REAL_REACT_QA==='YES'){
           try{await source.waitFor({state:'visible',timeout:25000});}
           catch(error){
            console.log('A00_232_PHARMACY_REAL_REACT_MISSING_SOURCE_DEBUG',JSON.stringify({
             url:page.url(),
             body:(await page.locator('body').innerText().catch(()=>'' )).slice(0,1900),
             alerts:await page.locator('[role=alert]').allInnerTexts().catch(()=>[]),
             pageErrors:errors.slice(0,8)
            }));
            throw error;
           }
          }
          await source.waitFor({state:'visible',timeout:25000});
          await source.locator('option[value="'+x.locA+'"]').waitFor({state:'attached',timeout:25000});
          await source.selectOption(x.locA);
          const item=page.locator('[data-testid="billing-item-row"]').first();
          await item.waitFor({state:'visible',timeout:25000});
          const product=item.locator('select');
          await product.locator('option[value="'+x.product+'"]').waitFor({state:'attached',timeout:25000});
          await product.selectOption(x.product);
          await item.locator('.pos-quantity-field input').fill('2');
          await page.locator('button.tracked-option-button').click();
          const modal=page.locator('.tracked-checkout-modal');
          await modal.waitFor({state:'visible',timeout:25000});
          await modal.locator('.customer-picker input[autocomplete="tel"]').fill('01876543219');
          await modal.locator('.customer-picker input[autocomplete="name"]').fill('AGENT4_REAL_CHROME_BUYER');
          const fields=modal.locator('fieldset');
          await fields.nth(0).locator('input[type="radio"]').nth(1).check();
          await fields.nth(1).locator('input[type="radio"]').nth(1).check();
          const date=new Date(Date.now()+6*3600000+86400000).toISOString().slice(0,10);
          await fields.nth(1).locator('input[type="date"]').first().fill(date);
          const submit=page.waitForResponse(r=>r.url().endsWith('/api/shops/'+x.shop+'/orders')&&r.request().method()==='POST',{timeout:30000});
          await modal.locator('form.tracked-checkout-form button[type="submit"]').click();
          const response=await submit;
          const body=await response.text();
          assert.equal(response.status(),201,body);
          const posted=JSON.parse(response.request().postData()??'{}') as {
            customer?:{name?:string;phone?:string};
            lines?:Array<{productId?:string;quantity?:string}>;
            sourceLocationId?:string;handoverMethod?:string;
            expectedDeliveryOn?:string;initialPayments?:unknown[];
          };
          assert.deepEqual([posted.customer?.name,posted.customer?.phone],
            ['AGENT4_REAL_CHROME_BUYER','01876543219']);
          assert.deepEqual(posted.lines?.map(line=>[line.productId,line.quantity]),[[x.product,'2']]);
          assert.equal(posted.sourceLocationId,x.locA,'React checkout must preserve exact original G16 source');
          assert.equal(posted.handoverMethod,'PICKUP_LATER');
          assert.equal(posted.expectedDeliveryOn,date);
          assert.deepEqual(posted.initialPayments,[],'Due checkout must never fabricate a collection');
          console.log('AGENT4_REAL_REACT_CHECKOUT_FORM_PASS',
            'Billing Counter → Credit/Delivery → customer/DUE/PICKUP_LATER → original POST');
          await modal.locator('.tracked-complete').waitFor({state:'visible',timeout:25000});
          await page.goto('http://127.0.0.1:'+port+'/app/orders',{waitUntil:'domcontentloaded'});
          await page.locator('.tracked-toolbar input').waitFor({state:'visible',timeout:25000});
          return {status:response.status(),body};
        })()
        : await page.evaluate(async({shopId,productId,sourceLocationId,requestKey})=>{
        const date=new Date(Date.now()+6*3600000+86400000).toISOString().slice(0,10);
        const response=await fetch('/api/shops/'+shopId+'/orders',{
          method:'POST',credentials:'same-origin',
          headers:{'content-type':'application/json','x-ozzyl-client':'1','idempotency-key':requestKey},
          body:JSON.stringify({
            customer:{name:'AGENT4_REAL_CHROME_BUYER',phone:'01876543219'},
            lines:[{description:'Synthetic location pharmacy QA',
              quantity:'2',unitPriceMinor:100,productId,requiresDelivery:true}],
            sourceLocationId,handoverMethod:'PICKUP_LATER',expectedDeliveryOn:date,
            initialPayments:[],deliveryNote:null
          })
        });
        return {status:response.status,body:await response.text()};
      },{shopId:x.shop,productId:x.product,sourceLocationId:x.locA,requestKey:randomUUID()});
      assert.equal(created.status,201,created.body);
      const payload=JSON.parse(created.body),invoiceId=payload.order.invoiceId as string;
      assert.match(invoiceId,/^[0-9a-f-]{36}$/);
      const claims=await scoped(tx=>tx.query<{qty:string}>(
        "SELECT reserved_base::text qty FROM pharmacy_g16_batch_claims c JOIN pharmacy_batches b ON b.shop_id=c.shop_id AND b.id=c.batch_id WHERE c.shop_id=$1 AND b.batch_number='AGENT4-REAL-BROWSER-LOT' AND c.invoice_line_id IN(SELECT id FROM invoice_lines WHERE shop_id=$1 AND invoice_id=$2)",
        [x.shop,invoiceId]));
      assert.deepEqual(claims.rows,[{qty:'2'}]);

      await page.locator('.tracked-toolbar input').fill('AGENT4_REAL_CHROME_BUYER');
      await page.locator('.tracked-toolbar button[type=submit]').click();
      const row=page.locator('.tracked-list-item').filter({hasText:'AGENT4_REAL_CHROME_BUYER'});
      try{await row.waitFor({state:'visible',timeout:15000});}
      catch(e){
        const api=await page.evaluate(async shopId=>{
          const r=await fetch('/api/shops/'+shopId+'/orders?q=AGENT4_REAL_CHROME_BUYER&page=1&limit=25');
          return {status:r.status,body:(await r.text()).slice(0,1800)};
        },x.shop);
        console.log('AGENT4_BROWSER_ORDER_LIST_DEBUG',JSON.stringify({
          api,pageText:(await page.locator('.tracked-page').innerText()).slice(0,1600),
          alerts:await page.locator('[role=alert]').allInnerTexts()
        }));
        throw e;
      }
      await row.click();
      const detail=page.locator('.tracked-order-detail');
      await detail.getByText('AGENT4_REAL_CHROME_BUYER').first().waitFor({state:'visible',timeout:25000});
      const before=await scoped(tx=>tx.query<{n:number}>(
        "SELECT stock_on_hand::int n FROM catalog_products WHERE shop_id=$1 AND id=$2",
        [x.shop,x.product]));
      const deliver=detail.locator('.tracked-action-panel').filter({hasText:'পণ্য ডেলিভারি'});
      await deliver.waitFor({state:'visible',timeout:25000});
      await deliver.locator('input[type=number]').first().fill('2');
      const posted=page.waitForResponse(r=>r.url().includes('/api/shops/'+x.shop+'/orders/'+invoiceId+'/handovers')&&r.request().method()==='POST',{timeout:25000});
      await deliver.getByRole('button',{name:'পণ্য হস্তান্তর করুন'}).click();
      const response=await posted;
      assert.ok(response.status()>=200&&response.status()<300,await response.text());
      const proof=await scoped(tx=>tx.query<{pieces:string;outstanding:string;saleMovements:number}>(
        "SELECT COALESCE(SUM(e.pieces),0)::text pieces,(SELECT COALESCE(SUM(c.reserved_base),0)::text FROM pharmacy_g16_batch_claims c JOIN invoice_lines l ON l.shop_id=c.shop_id AND l.id=c.invoice_line_id WHERE l.shop_id=$1 AND l.invoice_id=$2) outstanding,COUNT(DISTINCT m.id)::int \"saleMovements\" FROM pharmacy_batch_events e JOIN stock_movements m ON m.shop_id=e.shop_id AND m.id=e.stock_movement_id JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id WHERE e.shop_id=$1 AND l.invoice_id=$2 AND e.kind='SALE'",
        [x.shop,invoiceId]));
      assert.deepEqual(proof.rows,[{pieces:'2',outstanding:'0',saleMovements:1}]);
      const after=await scoped(tx=>tx.query<{n:number}>(
        "SELECT stock_on_hand::int n FROM catalog_products WHERE shop_id=$1 AND id=$2",
        [x.shop,x.product]));
      assert.equal(after.rows[0].n,before.rows[0].n-2);
      const returnBtn=detail.getByRole('button',{name:'পণ্যভিত্তিক আংশিক রিটার্ন'});
      await returnBtn.waitFor({state:'visible',timeout:25000});
      assert.equal(await returnBtn.isEnabled(),true,'Existing tracked order return must be available');
      await returnBtn.click();
      const dialog=page.locator('.retail-partial-dialog');
      await dialog.waitFor({state:'visible',timeout:25000});
      const originalLine=dialog.locator('.retail-partial-line').filter({hasText:'Synthetic location pharmacy QA'});
      await originalLine.locator('.retail-partial-line-fields input').first().fill('2');
      await originalLine.locator('input[type=checkbox]').first().check();
      const source=dialog.getByLabel('ফেরত গ্রহণের মূল লোকেশন');
      if(await source.count()===0){
        const details=await page.evaluate(async({shopId,id})=>{
          const r=await fetch('/api/shops/'+shopId+'/orders/'+id);
          const j=await r.json();
          return {status:r.status,partial:j.g16PartialReturnEnabled,partialLocation:j.g16PartialReturnLocation,fullLocation:j.g16FullReturnLocation,
            errors:j.code??null};
        },{shopId:x.shop,id:invoiceId});
        console.log('AGENT4_BROWSER_RETURN_SOURCE_DEBUG',JSON.stringify({
          details,rendered:(await dialog.innerText()).slice(0,2200),
          markup:(await dialog.locator('.retail-partial-line').first().innerHTML()).slice(0,1500)
        }));
      }
      await source.waitFor({state:'visible',timeout:25000});
      await source.selectOption(x.locA);
      await dialog.locator('textarea[aria-label]').first().fill('Synthetic witnessed original medicine batch return in real Chromium QA');
      const preview=page.waitForResponse(r=>r.url().includes('/api/shops/'+x.shop+'/orders/'+invoiceId+'/returns/preview')&&r.request().method()==='POST',{timeout:25000});
      await dialog.locator('form[aria-label] button[type=submit]').click();
      const quoted=await preview;
      assert.equal(quoted.status(),200,await quoted.text());
      const financeConfirm=dialog.locator('input[type=checkbox]').last();
      await financeConfirm.check();
      const returned=page.waitForResponse(r=>r.url().includes('/api/shops/'+x.shop+'/orders/'+invoiceId+'/returns')&&!r.url().endsWith('/preview')&&r.request().method()==='POST',{timeout:25000});
      await dialog.locator('form.retail-refund-actions button[type=submit]').click();
      const postedReturn=await returned;
      assert.equal(postedReturn.status(),201,await postedReturn.text());
      await dialog.getByText('Original Batch-এর Quarantine stock-এ গেছে',{exact:false}).waitFor({state:'visible',timeout:25000});
      const returnFacts=await scoped(tx=>tx.query<{status:string;held:string;saleable:string;saleCogs:number;returnCogs:number;unknown:number}>(
        "SELECT i.status,b.quarantined_pieces::text held,b.saleable_pieces::text saleable,(SELECT count(*) FILTER(WHERE m.kind='SALE')::int FROM stock_movements m JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id) \"saleCogs\",(SELECT count(*) FILTER(WHERE m.kind='RETURN')::int FROM stock_movements m JOIN cogs_stock_events c ON c.shop_id=m.shop_id AND c.stock_movement_id=m.id JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id) \"returnCogs\",(SELECT count(*)::int FROM cogs_stock_events c JOIN stock_movements m ON m.shop_id=c.shop_id AND m.id=c.stock_movement_id JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id WHERE l.shop_id=i.shop_id AND l.invoice_id=i.id AND c.unknown_reason IS NOT NULL) unknown FROM invoices i JOIN pharmacy_batches b ON b.shop_id=i.shop_id AND b.batch_number='AGENT4-REAL-BROWSER-LOT' WHERE i.shop_id=$1 AND i.id=$2",
        [x.shop,invoiceId]));
      // Original inspected customer return quarantines the entire remaining original lot:
      // 3 unsold + 2 returned. It must never silently reopen 3 pieces for sale.
      assert.deepEqual(returnFacts.rows,[{status:'REFUNDED',held:'5',saleable:'0',saleCogs:1,returnCogs:1,unknown:0}]);
      const costParity=await scoped(tx=>tx.query<{sold:string;restored:string}>(
        `SELECT COALESCE(SUM(c.cost_minor) FILTER(WHERE m.kind='SALE'),0)::text sold,
          COALESCE(SUM(c.cost_minor) FILTER(WHERE m.kind='RETURN'),0)::text restored
          FROM cogs_stock_events c JOIN stock_movements m
          ON m.shop_id=c.shop_id AND m.id=c.stock_movement_id
          JOIN invoice_lines l ON l.shop_id=m.shop_id AND l.id=m.invoice_line_id
          WHERE l.shop_id=$1 AND l.invoice_id=$2`,[x.shop,invoiceId]));
      assert.equal(costParity.rows[0].sold,costParity.rows[0].restored);
      assert.ok(BigInt(costParity.rows[0].sold)>0n);
      const request=postedReturn.request();
      const replayKey=request.headers()['idempotency-key'];
      assert.match(replayKey??'',/^[a-zA-Z0-9_-]{16,100}$/);
      const originalReturn=JSON.parse(await postedReturn.text());
      const replay=await page.evaluate(async({shopId,invoice,body,idem})=>{
        const response=await fetch('/api/shops/'+shopId+'/orders/'+invoice+'/returns',{
          method:'POST',headers:{'content-type':'application/json','x-ozzyl-client':'1',
            'idempotency-key':idem},body
        });
        return {status:response.status,record:await response.json()};
      },{shopId:x.shop,invoice:invoiceId,body:request.postData()!,idem:replayKey!});
      assert.equal(replay.status,200,JSON.stringify(replay.record));
      assert.equal(replay.record.returnId,originalReturn.returnId);
      const duplicateCount=await scoped(tx=>tx.query<{n:number}>(
        'SELECT COUNT(*)::int n FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2',
        [x.shop,invoiceId]));
      assert.equal(duplicateCount.rows[0].n,1);
      assert.deepEqual(errors,[]);
    }finally{await context.close();}
  }finally{await browser.close();}
}
