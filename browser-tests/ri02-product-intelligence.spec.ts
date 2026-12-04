import {test,expect} from '@playwright/test';

test('RI02 owner panel: Dhaka 30/60/90, reorder, pagination and 390px width',async({page})=>{
  test.skip(test.info().project.name!=='ri02-chrome',
    'Run this isolated component harness with ri02-product-intelligence.config.ts');
  page.on('pageerror',error=>console.error('RI02_CLIENT_EXCEPTION',error.stack));
  page.on('console',message=>{if(message.type()==='error')console.error('RI02_CLIENT_CONSOLE',message.text());});
  await page.setViewportSize({width:390,height:844});
  const queries:string[]=[];
  await page.route('**/api/shops/*/retail/product-intelligence?**',async route=>{
    const url=new URL(route.request().url()),qs=url.searchParams;
    queries.push(qs.toString());
    const next=qs.get('page')==='2';
    const unit={
      productId:next?'00000000-0000-4000-8000-000000000002':'00000000-0000-4000-8000-000000000001',
      name:next?'দ্বিতীয় পণ্য':'প্রথম পণ্য',sku:'QA-01',unitCode:'KG',createdAt:'2026-09-01T00:00:00Z',
      ageDays:70,observedDays:Number(qs.get('windowDays')||30),
      onHandBase:'1000',reservedBase:'250',availableBase:'750',
      grossDemandQuantity:'2',returnedQuantity:'0.5',netSoldQuantity:'1.5',
      netSoldBase:'1500',avgDailyDemand:'0.0500',daysOfCover:'15.00',
      classification:'NORMAL',dataQuality:'VERIFIED',
      reorder:{targetBase:'2000',suggestedBase:'1250',targetQuantity:'2',
        suggestedQuantity:'1.25'}
    };
    const report={
      asOf:'2026-11-10T04:00:00Z',timezone:'Asia/Dhaka',from:'2026-10-12',to:'2026-11-10',
      windowDays:Number(qs.get('windowDays')||30),observedWindow:'CURRENT_DAY_INCLUSIVE',
      demandBasis:'PHYSICAL_STOCK_MOVEMENTS_NET_OF_RESTOCK',scope:'ACTIVE_TRACKED_ONLY',
      page:Number(qs.get('page')||1),pageSize:20,total:21,pages:2,
      assumptions:{minimumHistoryDays:30,coverageDays:30,leadTimeDays:7,safetyDays:3,
        verifiedSupplierLeadTime:false},products:[unit]
    };
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(report)});
  });
  await page.goto('/browser-tests/ri02-product-intelligence-harness.html');
  await expect(page.getByRole('heading',{name:'পণ্য বিক্রির গতি ও স্টক'})).toBeVisible();
  await expect(page.getByText('প্রথম পণ্য')).toBeVisible();
  await expect(page.getByText('সম্ভাব্য প্রয়োজন:')).toBeVisible();
  await expect(page.getByText('0.75 কেজি')).toBeVisible();
  await expect(page.getByText('1.25 কেজি')).toBeVisible();
  const beforeScenarioRequests=queries.length;
  await page.getByLabel('আনুমানিক সরবরাহ সময় (দিন)').fill('14');
  await page.getByLabel('সুরক্ষা সময় (দিন)').fill('7');
  await expect(page.getByText('1.8 কেজি')).toBeVisible();
  expect(queries.length).toBe(beforeScenarioRequests,
    'Scenario must be local read-only arithmetic, not a server write');
  await page.getByLabel('আনুমানিক সরবরাহ সময় (দিন)').fill('91');
  await expect(page.getByRole('alert')).toContainText('সরবরাহ ০–৯০');
  await expect(page.getByText('1.8 কেজি')).toHaveCount(0);
  await page.getByRole('button',{name:'ডিফল্টে ফিরুন'}).click();
  await expect(page.getByText('1.25 কেজি')).toBeVisible();
  await page.getByLabel('বিক্রির সময়').selectOption('60');
  await expect.poll(()=>queries.some(q=>new URLSearchParams(q).get('windowDays')==='60')).toBe(true);
  await page.getByLabel('বিক্রির সময়').selectOption('90');
  await expect.poll(()=>queries.some(q=>new URLSearchParams(q).get('windowDays')==='90')).toBe(true);
  await page.getByRole('button',{name:'পরের'}).click();
  await expect(page.getByText('দ্বিতীয় পণ্য')).toBeVisible();
  const width=await page.evaluate(()=>({
    viewport:window.innerWidth,scroll:document.documentElement.scrollWidth
  }));
  expect(width.scroll).toBeLessThanOrEqual(width.viewport);
});
