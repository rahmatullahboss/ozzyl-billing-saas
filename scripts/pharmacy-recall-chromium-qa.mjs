/** Original receipt recall contacts on existing Web/Android shared component. Synthetic Chromium only. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
let server,browser;
const shop=randomUUID(),batch=randomUUID(),product=randomUUID(),loc=randomUUID();
const fake=(id)=>({invoiceId:id,invoiceNo:id.slice(0,6),invoiceStatus:'POSTED',
  issuedAt:'2026-11-22T04:00:00.000Z',firstSoldAt:'2026-11-22T04:00:00.000Z',
  customerName:'Synthetic Customer '+id.slice(0,6),customerPhone:'+8801700000000',
  originalSoldBase:'3',originalReturnedBase:'1',unreturnedBase:'2'});
const contacts=Array.from({length:51},()=>fake(randomUUID()));
try{
  server=await createServer({server:{host:'127.0.0.1',port:0,strictPort:true}});
  await server.listen();
  const address=server.httpServer.address();
  assert.equal(address.address,'127.0.0.1');
  browser=await chromium.launch({channel:'chrome',headless:true});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.route('**/api/shops/**',async route=>{
    const url=new URL(route.request().url());
    if(route.request().method()!=='GET')throw Error('No stock or money writes allowed in recall browser QA');
    const path=url.pathname;
    let response={};
    if(path.endsWith('/pharmacy/batches'))response={
      products:[{id:product,name:'Synthetic medicine',legal_class:'OTC',enabled:true,physical_base:'4',saleable_base:'4',quarantine_base:'0',provenanced_saleable_base:'4',in_transit_base:'0'}],
      batches:[{id:batch,product_id:product,batch_number:'RECALL-QA-LOT',expires_on:'2027-12-01',
        saleable_pieces:'4',quarantined_pieces:'0',custody_status:'SALEABLE',purchase_receipt_line_id:randomUUID(),
        recalled:false,source_location_id:loc,location_name:'QA Shelf',location_proven:true,days_to_expiry:300,
        location_hold_required:true,location_hold_ready:true,location_hold_kinds:['RECALL','QUARANTINE'],
        location_disposal_required:true,location_disposal_ready:false,current_locations:[],original_grn_cost:null}],
      holdReady:true,locationScoped:true,truncated:false};
    else if(path.endsWith('/pharmacy/operator-candidates'))response={operators:[]};
    else if(path.endsWith('/pharmacy/operator-verifications'))response={requests:[]};
    else if(path.endsWith('/pharmacy/supplier-lot-returns'))response={returns:[]};
    else if(path.endsWith('/pharmacy/lots/'+batch+'/actions'))response={actions:[],relocations:[]};
    else if(path.endsWith('/pharmacy/lots/'+batch+'/trace')){
      const offset=Number(url.searchParams.get('customerOffset')??0);
      response={events:[],nextOffset:null,transfers:[],transferNextOffset:null,
        affectedInvoices:contacts.slice(offset,offset+50),
        customerNextOffset:offset+50<contacts.length?offset+50:null,contactsAreNotNotifications:true};
    }else throw Error('Unexpected request '+path);
    await route.fulfill({status:200,contentType:'application/json',headers:{'cache-control':'private, no-store'},body:JSON.stringify(response)});
  });
  await page.goto('http://127.0.0.1:'+address.port+'/qa-thermal-single-source.html');
  await page.evaluate(async shopId=>{
    const {mountPharmacyRecallQA}=await import('/pharmacy-recall-qa-harness.tsx');
    mountPharmacyRecallQA(shopId);
  },shop);
  const list=page.locator('section[aria-label="Affected customer invoices"] li');
  await list.first().waitFor();
  assert.equal(await list.count(),50);
  assert.ok((await list.first().innerText()).includes('Not recorded as returned 2 pcs'));
  assert.ok((await page.locator('section[aria-label="Affected customer invoices"]').innerText()).includes('not proof that a customer was contacted'));
  await page.getByRole('button',{name:'Next affected invoices'}).click();
  await page.getByText('Synthetic Customer '+contacts[50].invoiceId.slice(0,6),{exact:false}).waitFor();
  assert.equal(await list.count(),1);
  assert.ok((await list.first().innerText()).includes(contacts[50].invoiceNo));
  await page.getByRole('button',{name:'Previous affected invoices'}).click();
  await page.getByText('Synthetic Customer '+contacts[0].invoiceId.slice(0,6),{exact:false}).waitFor();
  assert.equal(await list.count(),50);
  console.log('PHARMACY_RECALL_CHROMIUM_PASS owner-only synthetic recall contact presentation, 50+1 pagination, no request mutation, mobile viewport');
}finally{await browser?.close();await server?.close();}
