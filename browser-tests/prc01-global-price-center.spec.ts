import {test,expect,type Page} from '@playwright/test';
const shop='00000000-0000-4000-8000-000000000001';
const a='00000000-0000-4000-8000-000000000101',b='00000000-0000-4000-8000-000000000102',c='00000000-0000-4000-8000-000000000103';
const items=[
 {productId:a,name:'Biscuit',sku:'B-01',unitCode:'PCS',currentPriceMinor:'10000',catalogCostMinor:'9500',
  latestGrnUnitCostMinor:'9500',previousGrnUnitCostMinor:'8000',costBasis:'LATEST_RECEIPT',purchaseTrend:'INCREASE',
  regulated:false,unitVersion:1,suggestedPriceMinor:'11875',grossMarginBps:500,belowTarget:true,costUnknown:false},
 {productId:b,name:'Medicine',sku:'M-01',unitCode:'PCS',currentPriceMinor:'1000',catalogCostMinor:null,
  latestGrnUnitCostMinor:null,previousGrnUnitCostMinor:null,costBasis:'UNKNOWN',purchaseTrend:'NO_RECEIPT',
  regulated:true,unitVersion:1,suggestedPriceMinor:null,grossMarginBps:null,belowTarget:false,costUnknown:true},
 {productId:c,name:'Bottle',sku:'B-02',unitCode:'PCS',currentPriceMinor:'7000',catalogCostMinor:null,
  latestGrnUnitCostMinor:null,previousGrnUnitCostMinor:null,costBasis:'UNKNOWN',purchaseTrend:'NO_RECEIPT',
  regulated:false,unitVersion:1,suggestedPriceMinor:null,grossMarginBps:null,belowTarget:false,costUnknown:true}
];
async function setup(page:Page){
 await page.route('**/api/shops/*/retail/price-center?*',route=>route.fulfill({json:{items,hasMore:false,nextOffset:null,targetMarginBps:2000,readOnly:true}}));
 await page.route('**/api/shops/*/retail/price-center/history?*',route=>route.fulfill({json:{items:[{productId:a,productName:'Biscuit',unitCode:'PCS',
  oldPriceMinor:'10000',newPriceMinor:'11875',reason:'LEGACY_PRODUCT_PRICE_SYNC',actorUserId:null,recordedAt:'2026-12-11T12:00:00Z',version:2}],
  hasMore:false,nextOffset:null}}));
 await page.goto('/browser-tests/prc01-global-price-center-fixture.html');
 await expect(page.getByText('Biscuit',{exact:true})).toBeVisible();
}
test('360px owner review uses exact margin suggestion, commit-only, repeat same request key',async({page})=>{
 let publish=0;const sent:{key:string;body:any}[]=[];
 await setup(page);
 await page.route('**/api/shops/*/retail/price-center/preview',route=>{
  const b=route.request().postDataJSON();expect(b.reason).toMatch(/supplier/i);expect(b.rows).toHaveLength(1);
  expect(b.rows[0]).toEqual({productId:a,oldPriceMinor:'10000',expectedCostPriceMinor:'9500',expectedUnitVersion:1,newPriceMinor:'11875'});
  return route.fulfill({json:{previewDigest:'d'.repeat(64),reason:b.reason,rows:[{productId:a,name:'Biscuit',unitCode:'PCS',
   oldPriceMinor:'10000',newPriceMinor:'11875',oldCostMinor:'9500',unitVersion:1}],changedCount:1,approvalRequired:true,
    applied:false,existingInvoicesUnchanged:true}});
 });
 await page.route('**/api/shops/*/retail/price-center/publish',route=>{
  publish++;sent.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON()});
  if(publish===1)return route.abort('failed');
  return route.fulfill({json:{changedCount:1,replayed:true,previewDigest:'d'.repeat(64)}});
 });
 const medicine=page.getByRole('checkbox',{name:/Medicine/});
 await expect(medicine).toBeDisabled();
 await page.getByRole('button',{name:/Use suggestion|প্রস্তাব নিন/}).first().click();
 await expect(page.getByRole('checkbox',{name:/Biscuit/})).toBeChecked();
 await expect(page.getByLabel(/New price Biscuit|নতুন মূল্য Biscuit/)).toHaveValue('118.75');
 await page.getByPlaceholder(/supplier increase and approved margin|নতুন ক্রয়মূল্য/).fill('New supplier prices and margin reviewed');
 const preview=page.getByRole('button',{name:/Preview price changes|পরিবর্তন Preview/});
 await preview.click();
 await expect(page.getByText(/Review before approval|অনুমোদনের আগে যাচাই/)).toBeVisible();
 await expect(page.getByRole('button',{name:/Owner approve and publish|Owner অনুমোদন/})).toBeDisabled();
 await page.getByLabel(/I verified these prices and explicitly approve|সব মূল্য ও পরিবর্তনের কারণ/).check();
 await page.getByRole('button',{name:/Owner approve and publish|Owner অনুমোদন/}).click();
 await expect(page.getByRole('button',{name:/Retry exact request|একই অনুরোধ Retry/})).toBeVisible();
 await page.getByRole('button',{name:/Retry exact request|একই অনুরোধ Retry/}).click();
 await expect(page.getByText(/Approved price updates: 1|অনুমোদিত নতুন মূল্য সংরক্ষণ হয়েছে: 1/)).toBeVisible();
 expect(sent).toHaveLength(2);
 expect(sent[0]).toEqual(sent[1]);
 expect(sent[0].body.confirmed).toBe(true);
 expect(sent[0].key).toMatch(/^[0-9a-f-]{36}$/);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('CSV batch price import goes through exact server preview and history is a real read',async({page})=>{
 await setup(page);
 let received:any;
 await page.route('**/api/shops/*/retail/price-center/preview',route=>{
  received=route.request().postDataJSON();
  return route.fulfill({json:{previewDigest:'b'.repeat(64),reason:received.reason,rows:received.rows.map((r:any)=>({
   productId:r.productId,name:'Biscuit',unitCode:'PCS',oldPriceMinor:r.oldPriceMinor,newPriceMinor:r.newPriceMinor,
   oldCostMinor:r.expectedCostPriceMinor,unitVersion:r.expectedUnitVersion
  })),changedCount:received.rows.length,approvalRequired:true,applied:false,existingInvoicesUnchanged:true}});
 });
 const file='product_id,old_price_minor,old_cost_minor,unit_version,new_price_minor\n'+a+',10000,9500,1,11900\n';
 await page.locator('input[type=file]').setInputFiles({name:'approved-price.csv',mimeType:'text/csv',buffer:Buffer.from(file)});
 await expect(page.getByText(/CSV selected: 1|CSV নির্বাচন: 1/)).toBeVisible();
 await page.getByPlaceholder(/supplier increase and approved margin|নতুন ক্রয়মূল্য/).fill('Pricing review approved by owner');
 await page.getByRole('button',{name:/Preview price changes|পরিবর্তন Preview/}).click();
 await expect(page.getByText(/Review before approval|অনুমোদনের আগে যাচাই/)).toBeVisible();
 expect(received.rows).toEqual([{productId:a,oldPriceMinor:'10000',expectedCostPriceMinor:'9500',expectedUnitVersion:1,newPriceMinor:'11900'}]);
 await page.getByRole('button',{name:/Price history|মূল্যের ইতিহাস/}).click();
 await expect(page.getByText('LEGACY_PRODUCT_PRICE_SYNC')).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('bad CSV is rejected, unknown cost remains visibly unknown and no auto approval',async({page})=>{
 await setup(page);
 await page.locator('input[type=file]').setInputFiles({name:'unsafe.csv',mimeType:'text/csv',buffer:Buffer.from('product_id,old_price_minor,old_cost_minor,unit_version,new_price_minor\n'+a+',10000,=9500,1,11900\n')});
 await expect(page.getByRole('alert')).toContainText('PRICE_CENTER_CSV_VALUES');
 await expect(page.getByText(/CSV selected:|CSV নির্বাচন:/)).toHaveCount(0);
 await expect(page.getByRole('checkbox',{name:/Medicine/})).toBeDisabled();
 await expect(page.getByText(/Unknown|অজানা/).first()).toBeVisible();
});
