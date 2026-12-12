import{test,expect}from'@playwright/test';
const csv='source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor\nHMS,101,Example,Generic,500 mg,Tablet,Company,10 tablets,1200\n';
const candidate={schema_version:1,input_sha256:'1'.repeat(64),preview_digest:'2'.repeat(64),counts:{PRICE_CHANGED:1,NEW_REFERENCE_PRICE:0,UNCHANGED:0,IDENTITY_CHANGED:0,UNKNOWN_REFERENCE:0},publishable:true,applied:false,results:[{source:'HMS',source_key:'101',identity:{brand_name:'Example',generic_name:'Generic',strength:'500 mg',dosage_form:'Tablet',manufacturer:'Company',pack_size:'10 tablets'},previous_mrp_minor:'1000',proposed_mrp_minor:'1200',status:'PRICE_CHANGED',expected_reference_digest:'3'.repeat(64)}]};
async function choose(page:import('@playwright/test').Page){await page.locator('input[type=file]').setInputFiles({name:'prices.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});await page.getByRole('button',{name:/Preview changes|মূল্য যাচাই করুন/}).click();}
test('360px preview, explicit approval, exact retry, history readback',async({page})=>{
 const writes:any[]=[];
 await page.route('**/api/platform/medicine-prices/preview',route=>route.fulfill({json:candidate}));
 await page.route('**/api/platform/medicine-prices/publish',async route=>{writes.push(route.request().postDataJSON());if(writes.length===1)return route.abort('failed');return route.fulfill({json:{publicationId:writes[0].publicationId,changedCount:1,replayed:true,referenceOnly:true}});});
 await page.route('**/api/platform/medicine-prices/history?*',route=>route.fulfill({json:{items:[{id:writes[0]?.publicationId,evidence_reference:'Approved source 01',changed_count:1,proposed_count:1,recorded_at:'2026-12-11T00:00:00Z'}],total:1,limit:20,offset:0}}));
 await page.goto('/browser-tests/ops04-price-center-fixture.html');await choose(page);
 const publish=page.getByRole('button',{name:/Approve and publish|অনুমোদন ও প্রকাশ/});
 await expect(publish).toBeDisabled();
 await expect(page.getByText('৳10.00',{exact:true})).toBeVisible();await expect(page.getByText('৳12.00',{exact:true})).toBeVisible();
 await page.getByLabel(/Authorized source evidence|অনুমোদিত উৎসের রেফারেন্স/).fill('Approved source 01');
 await page.getByLabel(/I verified the new prices|উৎস ব্যবহারের অনুমতি/).check();await publish.click();
 await page.getByRole('button',{name:/Retry same request|একই অনুরোধ আবার চেষ্টা/}).click();
 await expect(page.getByText(/Published:|প্রকাশ সফল:/)).toBeVisible();
 expect(writes).toHaveLength(2);expect(writes[0]).toEqual(writes[1]);expect(writes[0].expected).toEqual([{source:'HMS',source_key:'101',previous_mrp_minor:'1000'}]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('identity mismatch cannot be published',async({page})=>{
 await page.route('**/api/platform/medicine-prices/preview',route=>route.fulfill({json:{...candidate,publishable:false,counts:{...candidate.counts,PRICE_CHANGED:0,IDENTITY_CHANGED:1},results:candidate.results.map(x=>({...x,status:'IDENTITY_CHANGED'}))}}));
 await page.goto('/browser-tests/ops04-price-center-fixture.html');await choose(page);
 await expect(page.getByText(/Publication blocked|প্রকাশ করা যাবে না/)).toBeVisible();
 await expect(page.getByRole('button',{name:/Approve and publish|অনুমোদন ও প্রকাশ/})).toBeDisabled();
});
test('mobile lookup shows exact reference price and record timestamp, not sale authorization',async({page})=>{
 const medicine={id:'qa-record',source:'HMS',sourceKey:'101',brandName:'Example',genericName:'Generic',strength:'500 mg',dosageForm:'Tablet',manufacturer:'Company',packSize:'10 tablets',mrpMinor:'1200',referenceUpdatedAt:'2026-12-11T00:00:00Z',sourceVerified:false};
 await page.route('**/api/shops/*/pharmacy/medicines?*',route=>route.fulfill({json:{medicines:[medicine],externalCandidates:[],catalogHasData:true,fallbackStatus:'not_needed',saleAllowed:false}}));
 await page.goto('/browser-tests/ops04-price-center-fixture.html?lookup=1');
 await page.getByRole('searchbox').fill('Ex');
 await expect(page.getByText('৳12.00',{exact:true})).toBeVisible();
 await expect(page.getByText(/উৎসের প্যাক|Source pack/)).toContainText('10 tablets');
 await expect(page.getByText(/রেকর্ড পরিবর্তন|Record updated/)).toBeVisible();
 await expect(page.getByText(/ব্যাচের MRP বা বর্তমান বাজারমূল্যের নিশ্চয়তা নয়|Not a verified batch MRP/)).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('empty reference catalog distinguishes unimported data from unmatched medicine',async({page})=>{
 await page.route('**/api/shops/*/pharmacy/medicines?*',route=>route.fulfill({json:{medicines:[],externalCandidates:[],catalogHasData:false,fallbackStatus:'disabled',saleAllowed:false}}));
 await page.goto('/browser-tests/ops04-price-center-fixture.html?lookup=1');
 await page.getByRole('searchbox').fill('Ex');
 await expect(page.getByText(/রেফারেন্স ডাটাবেজে এখনো কোনো ওষুধ import করা হয়নি|The reference catalog has not been populated yet/)).toBeVisible();
});

test('mobile batch quote shows split total, requires fresh preview and never posts stock',async({page})=>{
 let requests=0;
 await page.route('**/api/shops/*/pharmacy/price-quote?*',route=>{
  requests++;expect(route.request().method()).toBe('GET');
  expect(new URL(route.request().url()).searchParams.get('quantity')).toBe('6');
  return route.fulfill({json:{productId:'qa-product',locationId:'qa-location',factor:'1',configuredPriceMinor:'1200',totalMinor:'6200',unknownMrpQuantity:'0',requiresManualReview:false,advisoryOnly:true,saleAllowed:false,lines:[{quantity:'5',unitPriceMinor:'1000',batchIds:['old']},{quantity:'1',unitPriceMinor:'1200',batchIds:['new']}]}});
 });
 await page.goto('/browser-tests/ops04-price-center-fixture.html?quote=1');
 await page.getByRole('spinbutton').fill('6');
 await page.getByRole('button',{name:/Preview price/}).click();
 await expect(page.getByText(/Suggested total: ৳62.00/)).toBeVisible();
 await expect(page.getByText('5 × ৳10.00')).toBeVisible();
 await page.getByRole('button',{name:/Preview price/}).click();
 await expect.poll(()=>requests).toBe(2);
 await expect(page.getByText(/Suggested total: ৳62.00/)).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.getByRole('spinbutton').fill('7');
 await expect(page.getByText(/Suggested total/)).toHaveCount(0);
});

test('owner reference mapping and GRN price review on 360px mobile',async({page})=>{
 const shop='00000000-0000-4000-8000-000000000001',product='00000000-0000-4000-8000-000000000002',
       reference='00000000-0000-4000-8000-000000000003',eventId='00000000-0000-4000-8000-000000000004';
 let linked=false,requests:Record<string,any>[]=[];
 const medicine={id:reference,source:'HMS',sourceKey:'qa-medicine',brandName:'Example',genericName:'Generic',
   strength:'500 mg',dosageForm:'Tablet',manufacturer:'Manufacturer',packSize:'10 pcs',mrpMinor:'1100'};
 await page.route('**/api/shops/*/pharmacy/reference-links?*',route=>route.fulfill({json:{
  productId:product,productName:'Example',bindingEventId:linked?eventId:null,bound:linked,saleAllowed:false,
  reference:linked?{...medicine,referenceMrpMinor:'1100',priceBaseUnits:'10',evidenceReference:'QA physical package 01'}:null}}));
 await page.route('**/api/shops/*/pharmacy/price-suggestions?*',route=>route.fulfill({json:{
  truncated:false,saleAllowed:false,publicationAuthorized:false,
  suggestions:linked?[{productId:product,batchId:'00000000-0000-4000-8000-000000000005',batchNumber:'LOT-01',
    expiresOn:'2027-10-01',source:'HMS',sourceKey:'qa-medicine',brandName:'Example',
    referencePriceBaseUnits:'10',referenceMrpMinor:'1100',printedMrpMinor:'1200',printedMrpBaseUnits:'10',
    status:'PRICE_DIFFERENCE_REVIEW',proposedReferenceMrpMinor:'1200'}]:[]}}));
 await page.route('**/api/shops/*/pharmacy/medicines?*',route=>route.fulfill({json:{medicines:[medicine],externalCandidates:[],fallbackStatus:'not_needed',saleAllowed:false}}));
 await page.route('**/api/shops/*/pharmacy/reference-links',async route=>{
  expect(route.request().method()).toBe('POST');
  expect(route.request().headers()['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
  const body=route.request().postDataJSON();requests.push(body);expect(body.confirmed).toBe(true);
  if(body.action==='LINK'){
    expect(body.referencePriceBaseUnits).toBe('10');
    expect(body.expectedReference.manufacturer).toBe('Manufacturer');
    expect(body.expectedBindingEventId).toBe(null);linked=true;
  }else{expect(body.action).toBe('UNLINK');expect(body.expectedBindingEventId).toBe(eventId);linked=false;}
  return route.fulfill({json:{eventId,action:body.action,replayed:false,referenceOnly:true}});
 });
 await page.goto('/browser-tests/ops04-price-center-fixture.html?suggestions=1');
 await expect(page.getByText('Not linked')).toBeVisible();
 await page.getByPlaceholder(/Brand \/ generic/).fill('Ex');
 await page.getByRole('listitem').filter({hasText:'Manufacturer'}).click();
 await page.getByPlaceholder('e.g. 10').fill('10');
 await page.getByPlaceholder(/Physical pack/).fill('QA physical package 01');
 await page.getByLabel(/I checked the exact medicine/).check();
 await page.getByRole('button',{name:'Link selected reference'}).click();
 await expect(page.getByText(/Current mapping:/)).toContainText('Example');
 await expect(page.getByText('LOT-01')).toBeVisible();
 await expect(page.getByText('Price differs — manual review')).toBeVisible();
 await expect(page.getByText(/cannot change the selling price/)).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByPlaceholder(/Physical pack/).fill('QA source correction 01');
 await page.getByLabel(/I checked the exact medicine/).check();
 await page.getByRole('button',{name:'Unlink current mapping'}).click();
 await expect(page.getByText('Not linked')).toBeVisible();
 await expect(page.getByText('LOT-01')).toHaveCount(0);
 expect(requests.map(x=>x.action)).toEqual(['LINK','UNLINK']);
});


test('360px pharmacy FEFO quote applies exact two-price draft, no automatic posting',async({page})=>{
 let calls=0;
 const q={productId:'qa-product',locationId:'qa-location',sellingUnitId:null,factor:'1',configuredPriceMinor:'1200',
   totalMinor:'6200',unknownMrpQuantity:'0',requiresManualReview:false,requiresPriceChange:true,mixedPrice:true,
   advisoryOnly:true,saleAllowed:false,quoteDigest:'a'.repeat(64),
   lines:[{quantity:'5',unitPriceMinor:'1000',batchIds:['old']},{quantity:'1',unitPriceMinor:'1200',batchIds:['new']}],
   allocations:[{batchId:'old',expiresOn:'2027-02-01',quantity:'5',baseUnits:'5',ceilingMinor:'1000',suggestedUnitPriceMinor:'1000'},
    {batchId:'new',expiresOn:'2027-03-01',quantity:'1',baseUnits:'1',ceilingMinor:'1200',suggestedUnitPriceMinor:'1200'}]};
 await page.route('**/api/shops/*/pharmacy/price-quote?*',route=>{
   calls++;const url=new URL(route.request().url());
   expect(route.request().method()).toBe('GET');
   expect(url.searchParams.get('requestedUnitPriceMinor')).toBe('1200');
   expect(url.searchParams.get('quantity')).toBe('6');
   return route.fulfill({json:q});
 });
 await page.goto('/browser-tests/ops04-bill-draft-fixture.html');
 await page.getByText('Pharmacy ব্যাচের মূল্য যাচাই (Owner)').click();
 await page.getByRole('button',{name:'FEFO ব্যাচের দাম দেখুন'}).click();
 await expect(page.getByRole('button',{name:'প্রস্তাবিত দাম ও লাইন ড্রাফটে বসান'})).toBeVisible();
 await page.getByRole('button',{name:'প্রস্তাবিত দাম ও লাইন ড্রাফটে বসান'}).click();
 await expect(page.getByTestId('draft-lines').getByRole('listitem')).toHaveText(['5 · 10.00','1 · 12.00']);
 expect(calls).toBe(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('unknown batch MRP has no auto-apply control and changing quantity invalidates quote',async({page})=>{
 await page.route('**/api/shops/*/pharmacy/price-quote?*',route=>route.fulfill({json:{
  productId:'qa-product',locationId:'qa-location',sellingUnitId:null,factor:'1',configuredPriceMinor:'1200',
  totalMinor:'7200',unknownMrpQuantity:'6',requiresManualReview:true,requiresPriceChange:false,mixedPrice:false,
  advisoryOnly:true,saleAllowed:false,quoteDigest:'b'.repeat(64),
  lines:[{quantity:'6',unitPriceMinor:'1200',batchIds:['unknown']}],
  allocations:[{batchId:'unknown',expiresOn:'2027-02-01',quantity:'6',baseUnits:'6',ceilingMinor:null,suggestedUnitPriceMinor:'1200'}]
 }}));
 await page.goto('/browser-tests/ops04-bill-draft-fixture.html');
 await page.getByText('Pharmacy ব্যাচের মূল্য যাচাই (Owner)').click();
 await page.getByRole('button',{name:'FEFO ব্যাচের দাম দেখুন'}).click();
 await expect(page.getByText(/কিছু ব্যাচের MRP অজানা/)).toBeVisible();
 await expect(page.getByRole('button',{name:'প্রস্তাবিত দাম ও লাইন ড্রাফটে বসান'})).toHaveCount(0);
 await page.getByTestId('draft-quantity').fill('7');
 await expect(page.getByText(/সম্ভাব্য মোট:/)).toHaveCount(0);
});

test('360px Pharmacy readiness shows blockers without writing or offering activation',async({page})=>{
 let reads=0;
 const checks=[
  'DEPLOYMENT_FLAG','GLOBAL_APPROVAL','APPROVED_HMS_SOURCE','REFERENCE_CATALOG',
  'VERIFIED_OTC_PRODUCTS','INDEPENDENT_OPERATOR','G16_AUTHORITY','LOCATION_STOCK'
 ].map(id=>({id,state:id==='APPROVED_HMS_SOURCE'?'EXTERNAL_REVIEW_REQUIRED':'BLOCKED'}));
 await page.route('**/api/shops/*/pharmacy/activation-readiness',route=>{
  expect(route.request().method()).toBe('GET');reads++;
  return route.fulfill({json:{shopId:'00000000-0000-4000-8000-000000000001',
   mode:'READ_ONLY_ACTIVATION_DIAGNOSTICS',saleAllowed:false,
   activationAuthorized:false,noWrites:true,checks,
   counts:{referenceRows:0,reviewedOtcProducts:0,independentlyApprovedOperators:0,provenancedSellableLots:0}}});
 });
 await page.goto('/browser-tests/ops04-price-center-fixture.html?readiness=1');
 await expect(page.getByText('Pharmacy dispensing: বন্ধ / অননুমোদিত')).toBeVisible();
 await expect(page.getByText(/HMS উৎসের লাইসেন্স ও অনুমোদন/)).toBeVisible();
 await expect(page.getByText(/HMS রেফারেন্স: 0/)).toBeVisible();
 await expect(page.getByRole('button',{name:'আবার যাচাই করুন'})).toBeVisible();
 await page.getByRole('button',{name:'আবার যাচাই করুন'}).click();
 await expect.poll(()=>reads).toBe(2);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('Owner-only readiness failure never shows a false green activation',async({page})=>{
 await page.route('**/api/shops/*/pharmacy/activation-readiness',route=>route.fulfill({status:403,json:{code:'PHARMACY_OWNER_REQUIRED'}}));
 await page.goto('/browser-tests/ops04-price-center-fixture.html?readiness=1');
 await expect(page.getByText(/শুধু অনুমোদিত দোকানমালিক/)).toBeVisible();
 await expect(page.getByText(/Pharmacy dispensing: বন্ধ/)).toHaveCount(0);
});

