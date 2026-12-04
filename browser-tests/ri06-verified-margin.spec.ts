import {test,expect} from '@playwright/test';
import {summarizeVerifiedDailyMonthly,serializeVerifiedMarginsCsv}
  from '../src/retail/ri06-daily-monthly-service.js';

const url='/browser-tests/ri06-verified-margin-harness.html';
test.beforeEach(async({page})=>{
  await page.route('**/api/shops/*/retail/cogs/verified-margin?**',async route=>{
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      shopId:'10000000-0000-4000-8000-000000000001',
      reportWindowBasis:'INVOICE_ISSUED_AT_DHAKA_DAY',
      returnBasis:'LIFETIME_RECORDED_AS_OF_SNAPSHOT',collectionIncluded:false,
      windowDays:30,page:1,limit:20,totalInvoices:'0',
      verifiedInvoicesOnPage:0,unknownInvoicesOnPage:0,unknownReasonsOnPage:{},
      verifiedOnlyTotalsOnPage:{netRevenueMinor:'0',netPhysicalCogsMinor:'0',grossMarginMinor:'0'},
      fullPageGrossMarginMinor:'0',
      productCoverageBasis:'VERIFIED_INVOICES_CURRENT_PAGE_ONLY',
      productCountOnPage:0,productPreviewTruncated:false,productMarginsOnPage:[],
      invoices:[],auditedNetProfit:false,coverageBasis:'CURRENT_PAGE_ONLY'
    })});
  });
});
test('RI06 owner preview: UNKNOWN not zero, 30/60/90, page-only coverage and 390px',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const observed:string[]=[];
  await page.route('**/api/shops/*/retail/cogs/verified-margin?**',async route=>{
    const params=new URL(route.request().url()).searchParams;
    observed.push(params.toString());
    const second=params.get('page')==='2';
    const normal={
      invoiceId:second?'invoice-3':'invoice-1',invoiceNumber:second?'1003':'1001',
      issuedAt:'2026-11-11T01:00:00.000Z',status:'POSTED',coverage:'KNOWN',
      netRevenueMinor:'9000',netPhysicalCogsMinor:'4500',grossMarginMinor:'4500',
      grossMarginRateBps:'5000',auditedNetProfit:false
    };
    const unknown={
      invoiceId:'invoice-2',invoiceNumber:'1002',issuedAt:'2026-11-10T01:00:00.000Z',
      status:'POSTED',coverage:'MISSING_SALE_COGS',
      netRevenueMinor:null,netPhysicalCogsMinor:null,grossMarginMinor:null,
      grossMarginRateBps:null,auditedNetProfit:false
    };
    const invoices=second?[normal]:[normal,unknown];
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      shopId:'10000000-0000-4000-8000-000000000001',
      reportWindowBasis:'INVOICE_ISSUED_AT_DHAKA_DAY',
      returnBasis:'LIFETIME_RECORDED_AS_OF_SNAPSHOT',collectionIncluded:false,
      windowDays:Number(params.get('days')||30),
      page:Number(params.get('page')||1),limit:20,totalInvoices:'41',
      verifiedInvoicesOnPage:1,unknownInvoicesOnPage:second?0:1,
      unknownReasonsOnPage:second?{}:{MISSING_SALE_COGS:1},
      verifiedOnlyTotalsOnPage:{netRevenueMinor:'9000',netPhysicalCogsMinor:'4500',grossMarginMinor:'4500'},
      fullPageGrossMarginMinor:second?'4500':null,
      productCoverageBasis:'VERIFIED_INVOICES_CURRENT_PAGE_ONLY',
      productCountOnPage:1,productPreviewTruncated:false,
      productMarginsOnPage:[{productId:'product-a',
        historicalLineDescription:'Shampoo',lineCount:1,
        netRevenueMinor:'9000',netPhysicalCogsMinor:'4500',grossMarginMinor:'4500'}],
      invoices,auditedNetProfit:false,coverageBasis:'CURRENT_PAGE_ONLY'
    })});
  });
  await page.goto(url);
  await expect(page.getByRole('heading',{name:'গ্রস মার্জিন যাচাই'})).toBeVisible();
  await expect(page.getByText('তথ্য অসম্পূর্ণ',{exact:true})).toHaveCount(3);
  await expect(page.locator('.ri06-margin-summary').last()).toContainText('পৃষ্ঠার সব বিলের গ্রস মার্জিন: তথ্য অসম্পূর্ণ');
  await expect(page.getByText('শুধু এই পৃষ্ঠার প্রমাণিত বিলের উপ-মোট:')).toBeVisible();
  await expect(page.getByText('এটি পুরো ৩০/৬০/৯০ দিনের মোট নয়; অসম্পূর্ণ বিলকে শূন্য খরচ ধরা হয়নি।')).toBeVisible();
  await expect(page.getByText(/সময় নির্বাচন বিল ইস্যুর ঢাকা তারিখ অনুযায়ী/)).toBeVisible();
  await expect(page.getByRole('cell',{name:'ক্রয়মূল্যের প্রমাণ অসম্পূর্ণ'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'পণ্যভিত্তিক প্রমাণিত গ্রস মার্জিন — এই পৃষ্ঠা'})).toBeVisible();
  await expect(page.getByText('Shampoo')).toBeVisible();
  await expect(page.getByText('এটি নিট লাভ নয়।')).toBeVisible();
  await expect(page.getByText('পৃষ্ঠা 1')).toBeVisible();
  await page.locator('.ri06-margin-actions select').selectOption('60');
  await expect.poll(()=>observed.some(q=>new URLSearchParams(q).get('days')==='60')).toBe(true);
  await page.locator('.ri06-margin-actions select').selectOption('90');
  await expect.poll(()=>observed.some(q=>new URLSearchParams(q).get('days')==='90')).toBe(true);
  await page.getByRole('button',{name:'পরের পৃষ্ঠা'}).click();
  await expect(page.getByText('পৃষ্ঠা 2')).toBeVisible();
  await expect(page.getByText('#1003')).toBeVisible();
  const width=await page.evaluate(()=>({
    viewport:window.innerWidth,scroll:document.documentElement.scrollWidth
  }));
  expect(width.scroll).toBeLessThanOrEqual(width.viewport);
  await page.setViewportSize({width:320,height:700});
  const narrow=await page.evaluate(()=>({
    viewport:window.innerWidth,scroll:document.documentElement.scrollWidth
  }));
  expect(narrow.scroll).toBeLessThanOrEqual(narrow.viewport);
});

test('RI06 owner preview handles forbidden API response without showing a report',async({page})=>{
  await page.route('**/api/shops/*/retail/cogs/verified-margin?**',async route=>{
    await route.fulfill({status:403,contentType:'application/json',
      body:JSON.stringify({code:'OWNER_ONLY',message:'শুধু মালিক দেখতে পারবেন'})});
  });
  await page.goto(url);
  await expect(page.getByRole('alert')).toContainText('শুধু মালিক দেখতে পারবেন');
  await expect(page.getByText('এই পৃষ্ঠায়:')).toHaveCount(0);
});

test('RI06 inconsistent API snapshot fails closed instead of claiming profit',async({page})=>{
  await page.route('**/api/shops/*/retail/cogs/verified-margin?**',async route=>{
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      shopId:'10000000-0000-4000-8000-000000000001',
      windowDays:30,page:1,limit:20,totalInvoices:'1',
      verifiedInvoicesOnPage:0,unknownInvoicesOnPage:1,
      reportWindowBasis:'INVOICE_ISSUED_AT_DHAKA_DAY',
      returnBasis:'LIFETIME_RECORDED_AS_OF_SNAPSHOT',collectionIncluded:false,
      unknownReasonsOnPage:{MISSING_SALE_COGS:1},
      verifiedOnlyTotalsOnPage:{netRevenueMinor:'0',netPhysicalCogsMinor:'0',grossMarginMinor:'0'},
      fullPageGrossMarginMinor:'999999',
      invoices:[{invoiceId:'a',invoiceNumber:'1001',coverage:'MISSING_SALE_COGS'}],
      auditedNetProfit:false,coverageBasis:'CURRENT_PAGE_ONLY'
    })});
  });
  await page.goto(url);
  await expect(page.getByRole('alert')).toContainText('রিপোর্টের হিসাব ও যাচাইয়ের তথ্য মেলেনি');
  await expect(page.locator('table')).toHaveCount(0);
});

test('G14 contradictory per-product totals fail closed in UI',async({page})=>{
  await page.route('**/api/shops/*/retail/cogs/verified-margin?**',async route=>{
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      shopId:'10000000-0000-4000-8000-000000000001',
      windowDays:30,page:1,limit:20,totalInvoices:'1',
      verifiedInvoicesOnPage:1,unknownInvoicesOnPage:0,
      reportWindowBasis:'INVOICE_ISSUED_AT_DHAKA_DAY',
      returnBasis:'LIFETIME_RECORDED_AS_OF_SNAPSHOT',collectionIncluded:false,
      unknownReasonsOnPage:{},
      verifiedOnlyTotalsOnPage:{netRevenueMinor:'9000',netPhysicalCogsMinor:'4500',grossMarginMinor:'4500'},
      fullPageGrossMarginMinor:'4500',
      productCoverageBasis:'VERIFIED_INVOICES_CURRENT_PAGE_ONLY',
      productCountOnPage:1,productPreviewTruncated:false,
      productMarginsOnPage:[{productId:'product-a',historicalLineDescription:'Shampoo',
        lineCount:1,netRevenueMinor:'9000',netPhysicalCogsMinor:'0',grossMarginMinor:'9000'}],
      invoices:[{invoiceId:'a',invoiceNumber:'1001',issuedAt:'2026-11-11T01:00:00.000Z',
        status:'POSTED',coverage:'KNOWN',netRevenueMinor:'9000',
        netPhysicalCogsMinor:'4500',grossMarginMinor:'4500',grossMarginRateBps:'5000',
        auditedNetProfit:false}],
      auditedNetProfit:false,coverageBasis:'CURRENT_PAGE_ONLY'
    })});
  });
  await page.goto(url);
  await expect(page.getByRole('alert')).toContainText('রিপোর্টের হিসাব ও যাচাইয়ের তথ্য মেলেনি');
  await expect(page.locator('table')).toHaveCount(0);
});

test('G14 comparison fetch is opt-in and displays only verified same-snapshot periods',async({page})=>{
  let scans=0,corruptRate=false;
  const period=(kind:'CURRENT'|'PREVIOUS',days:number,invoices:number,margin:string)=>({
    period:kind,days,invoices,verifiedInvoices:invoices,unknownInvoices:0,
    unknownReasons:{},coverage:'COMPLETE',
    verifiedOnlyRevenueMinor:margin,verifiedOnlyCogsMinor:'0',
    verifiedOnlyGrossMarginMinor:margin,fullPeriodGrossMarginMinor:margin
  });
  await page.route('**/api/shops/*/retail/cogs/verified-margin-comparison',async route=>{
    scans++;
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      reportState:'COMPLETE_SCAN',asOf:'2026-11-11T12:00:00.000Z',
      asOfDhakaDate:'2026-11-11',totalInvoices:'6',scannedInvoices:6,
      scanLimit:1000,monetaryTotalsAvailable:true,auditedNetProfit:false,
      shopScope:'CURRENT_AUTHORIZED_SHOP',
      periodBasis:'INVOICE_ISSUED_AT_DHAKA_DAY',
      returnBasis:'LIFETIME_RECORDED_AS_OF_SNAPSHOT',
      historicalMonthEndSnapshot:false,collectionIncluded:false,
      comparisons:[
        {days:30,current:period('CURRENT',30,1,'200'),
          previous:period('PREVIOUS',30,1,'100'),verifiedGrossMarginChangeMinor:'100',
          grossMarginChangeBps:corruptRate?'9999':'10000',comparisonAvailability:'VERIFIED_BOTH'},
        {days:60,current:period('CURRENT',60,2,'300'),
          previous:period('PREVIOUS',60,2,'300'),verifiedGrossMarginChangeMinor:'0',
          grossMarginChangeBps:'0',comparisonAvailability:'VERIFIED_BOTH'},
        {days:90,current:period('CURRENT',90,3,'400'),
          previous:period('PREVIOUS',90,3,'400'),verifiedGrossMarginChangeMinor:'0',
          grossMarginChangeBps:'0',comparisonAvailability:'VERIFIED_BOTH'}
      ]
    })});
  });
  await page.goto(url);
  expect(scans).toBe(0);
  await page.getByRole('button',{name:'৩০/৬০/৯০ দিনের তুলনা যাচাই করুন'}).click();
  await expect(page.getByText('১৮০ দিনে 6টি বিল পরীক্ষা হয়েছে।',{exact:false})).toBeVisible();
  await expect(page.locator('.ri06-margin-comparison table')).toHaveCount(1);
  await expect(page.getByText('৳২.00')).toBeVisible();
  expect(scans).toBe(1);
  // Same otherwise-valid response with a forged margin percentage must be
  // redacted on refetch; no stale trusted comparison table may remain visible.
  corruptRate=true;
  await page.getByRole('button',{name:'৩০/৬০/৯০ দিনের তুলনা যাচাই করুন'}).click();
  await expect(page.locator('.ri06-margin-comparison').getByRole('alert'))
    .toContainText('সময়সীমার তুলনার তথ্য মেলেনি');
  await expect(page.locator('.ri06-margin-comparison table')).toHaveCount(0);
  expect(scans).toBe(2);
});
test('G14 over-limit report does not present partial financial comparisons',async({page})=>{
  await page.route('**/api/shops/*/retail/cogs/verified-margin-comparison',async route=>{
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      reportState:'TOO_LARGE',asOf:'2026-11-11T12:00:00.000Z',
      asOfDhakaDate:'2026-11-11',totalInvoices:'1001',scanLimit:1000,
      comparisons:null,monetaryTotalsAvailable:false,auditedNetProfit:false
    })});
  });
  await page.goto(url);
  await page.getByRole('button',{name:'৩০/৬০/৯০ দিনের তুলনা যাচাই করুন'}).click();
  await expect(page.getByText(/নিরাপদ সীমা 1000টি হওয়ায় কোনো আংশিক মোট/)).toBeVisible();
  await expect(page.locator('.ri06-margin-comparison table')).toHaveCount(0);
});
test('G14 contradictory comparison coverage is rejected before rendering money',async({page})=>{
  await page.route('**/api/shops/*/retail/cogs/verified-margin-comparison',async route=>{
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      reportState:'COMPLETE_SCAN',asOf:'2026-11-11T12:00:00.000Z',
      asOfDhakaDate:'2026-11-11',totalInvoices:'1',scannedInvoices:1,
      scanLimit:1000,monetaryTotalsAvailable:true,auditedNetProfit:false,
      comparisons:[30,60,90].map(days=>({
        days,current:{invoices:1,verifiedInvoices:0,unknownInvoices:1,
          fullPeriodGrossMarginMinor:'100'},previous:{invoices:0,
          verifiedInvoices:0,unknownInvoices:0,fullPeriodGrossMarginMinor:'0'},
        verifiedGrossMarginChangeMinor:'100',grossMarginChangeBps:'10000'
      }))
    })});
  });
  await page.goto(url);
  await page.getByRole('button',{name:'৩০/৬০/৯০ দিনের তুলনা যাচাই করুন'}).click();
  await expect(page.locator('.ri06-margin-comparison').getByRole('alert')).toContainText('সময়সীমার তুলনার তথ্য মেলেনি');
  await expect(page.locator('.ri06-margin-comparison table')).toHaveCount(0);
});

test('RI06 Owner daily/monthly report is opt-in, rejects UNKNOWN as profit and exports CSV',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const rows=[
    {invoiceId:'a',issuedAt:'2026-11-15T08:00:00Z',coverage:'KNOWN' as const,
      netRevenueMinor:'1000',netPhysicalCogsMinor:'400',grossMarginMinor:'600'},
    {invoiceId:'b',issuedAt:'2026-10-31T17:59:59Z',coverage:'KNOWN' as const,
      netRevenueMinor:'500',netPhysicalCogsMinor:'200',grossMarginMinor:'300'},
    {invoiceId:'c',issuedAt:'2026-10-31T18:00:00Z',coverage:'MISSING_SALE_COGS' as const,
      netRevenueMinor:null,netPhysicalCogsMinor:null,grossMarginMinor:null}
  ];
  const server={
    ...summarizeVerifiedDailyMonthly(rows,'2026-11-15','2026-11-15T13:00:00.000Z',90),
    totalInvoices:'3',scanLimit:1000,scannedInvoices:3,monetaryTotalsAvailable:true
  };
  let scans=0,csvCalls=0;
  await page.route('**/api/shops/*/retail/cogs/verified-daily-monthly?**',async route=>{
    const query=new URL(route.request().url()).searchParams;
    if(query.get('format')==='monthly-csv'){
      csvCalls++;
      return route.fulfill({status:200,contentType:'text/csv',
        body:serializeVerifiedMarginsCsv(server,'MONTHLY')});
    }
    scans++;
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(server)});
  });
  await page.goto(url);
  await expect(page.getByRole('heading',{name:'দিন ও মাসভিত্তিক প্রমাণিত গ্রস মার্জিন'})).toBeVisible();
  expect(scans).toBe(0,'No 180-day scan without explicit Owner click');
  await page.getByRole('button',{name:'দিন/মাস রিপোর্ট যাচাই করুন'}).click();
  await expect(page.getByText('সম্পূর্ণ সময়ের গ্রস মার্জিন: UNKNOWN')).toBeVisible();
  await expect(page.getByText('প্রমাণিত বিলের উপ-মোট: ৳৯.00')).toBeVisible();
  await expect(page.getByText('মাসভিত্তিক',{exact:true})).toBeVisible();
  expect(scans).toBe(1);
  await page.getByRole('button',{name:'মাসভিত্তিক CSV'}).click();
  await expect.poll(()=>csvCalls).toBe(1);
  const width=await page.evaluate(()=>({
    viewport:window.innerWidth,scroll:document.documentElement.scrollWidth
  }));
  expect(width.scroll).toBeLessThanOrEqual(width.viewport);
});

test('RI06 daily/monthly browser rejects contradictory bucket money and hides tables',async({page})=>{
  const row={invoiceId:'x',issuedAt:'2026-11-15T08:00:00Z',coverage:'MISSING_SALE_COGS' as const,
    netRevenueMinor:null,netPhysicalCogsMinor:null,grossMarginMinor:null};
  const forged={
    ...summarizeVerifiedDailyMonthly([row],'2026-11-15','2026-11-15T13:00:00.000Z',90),
    totalInvoices:'1',scanLimit:1000,scannedInvoices:1,monetaryTotalsAvailable:true
  };
  forged.periodTotals.fullPeriodGrossMarginMinor='0';
  await page.route('**/api/shops/*/retail/cogs/verified-daily-monthly?**',async route=>
    route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(forged)}));
  await page.goto(url);
  await page.getByRole('button',{name:'দিন/মাস রিপোর্ট যাচাই করুন'}).click();
  await expect(page.getByRole('alert')).toContainText('দিন, মাস ও সম্পূর্ণ সময়সীমার হিসাব মেলেনি');
  await expect(page.locator('.ri06-calendar-panel table')).toHaveCount(0);
});


test('RI06 owner exports only the displayed page; UNKNOWN and CSV injection remain explicit',async({page})=>{
  await page.route('**/api/shops/*/retail/cogs/verified-margin?**',async route=>{
    const known={
      invoiceId:'invoice-csv-1',invoiceNumber:'=1+1',issuedAt:'2026-11-17T05:00:00Z',
      status:'POSTED',coverage:'KNOWN',netRevenueMinor:'100',
      netPhysicalCogsMinor:'300',grossMarginMinor:'-200',
      grossMarginRateBps:'-20000',auditedNetProfit:false
    };
    const missing={
      invoiceId:'invoice-csv-2',invoiceNumber:'+SUM(1)',issuedAt:'2026-11-17T06:00:00Z',
      status:'POSTED',coverage:'MISSING_SALE_COGS',netRevenueMinor:null,
      netPhysicalCogsMinor:null,grossMarginMinor:null,grossMarginRateBps:null,auditedNetProfit:false
    };
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({
      shopId:'10000000-0000-4000-8000-000000000001',
      reportWindowBasis:'INVOICE_ISSUED_AT_DHAKA_DAY',
      returnBasis:'LIFETIME_RECORDED_AS_OF_SNAPSHOT',collectionIncluded:false,
      windowDays:30,page:1,limit:20,totalInvoices:'10001',
      verifiedInvoicesOnPage:1,unknownInvoicesOnPage:1,
      unknownReasonsOnPage:{MISSING_SALE_COGS:1},
      verifiedOnlyTotalsOnPage:{netRevenueMinor:'100',netPhysicalCogsMinor:'300',grossMarginMinor:'-200'},
      fullPageGrossMarginMinor:null,
      productCoverageBasis:'VERIFIED_INVOICES_CURRENT_PAGE_ONLY',productCountOnPage:1,
      productPreviewTruncated:false,
      productMarginsOnPage:[{productId:'product-csv-1',
        historicalLineDescription:'At loss',lineCount:1,
        netRevenueMinor:'100',netPhysicalCogsMinor:'300',grossMarginMinor:'-200'}],
      invoices:[known,missing],auditedNetProfit:false,coverageBasis:'CURRENT_PAGE_ONLY'
    })});
  });
  await page.goto(url);
  const exportButton=page.getByRole('button',{name:'এই পৃষ্ঠা CSV (পূর্ণ দোকান নয়)'});
  await expect(exportButton).toBeEnabled();
  const [download]=await Promise.all([page.waitForEvent('download'),exportButton.click()]);
  expect(download.suggestedFilename()).toBe('ozzyl-verified-margin-30d-page-1.csv');
  const path=await download.path();
  expect(path).not.toBeNull();
  const csv=await (await import('node:fs/promises')).readFile(path!,'utf8');
  expect(csv).toContain('CURRENT_PAGE_ONLY');
  expect(csv).toContain('NOT_FULL_SHOP_OR_PERIOD');
  expect(csv).toContain('10001');
  expect(csv).toContain('UNKNOWN');
  expect(csv).toMatch(/'=1\+1/);
  expect(csv).toMatch(/'\+SUM\(1\)/);
  expect(csv).toContain("'-200");
  expect(csv).not.toContain('FULL_SHOP_COMPLETE');
});
