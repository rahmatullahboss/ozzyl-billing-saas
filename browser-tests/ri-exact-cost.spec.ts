import {test,expect} from '@playwright/test';
const shop='10000000-0000-4000-8000-000000000001';
const product='10000000-0000-4000-8000-000000000002';
const receipt='10000000-0000-4000-8000-000000000003';
const href='/browser-tests/ri-exact-cost-harness.html';
const coverage={
  page:1,limit:20,total:'1',verifiedProfit:false,items:[{
    productId:product,name:'Original GRN Item',unitCode:'PCS',
    onHandBase:'2',valuedOnHandBase:'2',coverage:'KNOWN',
    unknownBase:'0',knownAssetMinor:'2000',version:'8',
    canApproveOpening:false,reason:null
  }]
};
const proof=(status='UNKNOWN_PHYSICAL_COST')=>({
  productId:product,shopId:shop,limit:50,netProfitMinor:null,
  providerSettlementIncluded:false,costWriterChanged:false,
  originalReceiptCostIsNotReturnCost:true,exactSaleLotAttributionCertified:false,
  moreHistoricalMovementsAvailable:false,recordedEventPageExhausted:true,
  events:[{
    movementId:product,productId:product,movementKind:'SUPPLIER_RETURN',
    movementBase:'-1',invoiceLineId:null,recordedAt:'2026-11-16T03:00:00Z',
    status,originalReceiptLineId:receipt,originalReceiptBase:'3',
    originalReceiptCostMinor:'3000',verifiedPhysicalCostMinor:null,
    underlyingUnknownReason:'MISSING_COST_EVIDENCE',
    originalSources:[],exactSaleLotAttributed:false,
    supplierCreditIsNotCost:true,providerSettlementIncluded:false,
    netProfitMinor:null
  }]
});
test.beforeEach(async({page})=>{
  await page.route('**/api/shops/*/retail/cogs/coverage?**',async route=>
    route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(coverage)}));
});
test('Owner can inspect original receipt, supplier-return COGS UNKNOWN and mobile viewport',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  let calls=0;
  await page.route('**/api/shops/*/retail/cogs/physical-evidence?**',async route=>{
    calls++;
    expect(new URL(route.request().url()).searchParams.get('productId')).toBe(product);
    await route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify(proof())});
  });
  await page.goto(href);
  await expect(page.getByRole('heading',{name:'স্টকের ক্রয়মূল্য ও COGS'})).toBeVisible();
  expect(calls).toBe(0,'No historical source scan without Owner click');
  await page.getByRole('button',{name:'মূল Receipt/COGS প্রমাণ'}).click();
  await expect(page.getByRole('heading',{name:'মূল Receipt ও Physical COGS Audit'})).toBeVisible();
  await expect(page.getByText('Physical stock cost UNKNOWN')).toBeVisible();
  await expect(page.getByText('যাচাইকৃত physical COGS/recovered cost: UNKNOWN')).toBeVisible();
  await expect(page.getByText(new RegExp(receipt))).toBeVisible();
  expect(calls).toBe(1);
  for(const width of [390,320]){
    await page.setViewportSize({width,height:760});
    const sizes=await page.evaluate(()=>({
      viewport:window.innerWidth,scroll:document.documentElement.scrollWidth
    }));
    expect(sizes.scroll).toBeLessThanOrEqual(sizes.viewport);
  }
});
test('Owner panel refuses forged UNKNOWN with numeric cost',async({page})=>{
  await page.route('**/api/shops/*/retail/cogs/physical-evidence?**',async route=>{
    const record=proof();record.events[0].verifiedPhysicalCostMinor='1000';
    return route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify(record)});
  });
  await page.goto(href);
  await page.getByRole('button',{name:'মূল Receipt/COGS প্রমাণ'}).click();
  await expect(page.getByRole('alert')).toContainText('Receipt/COGS প্রমাণের তথ্য অসংগত');
  await expect(page.getByRole('heading',{name:'মূল Receipt ও Physical COGS Audit'})).toHaveCount(0);
});
