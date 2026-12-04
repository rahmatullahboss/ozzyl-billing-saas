import {test,expect} from '@playwright/test';
import {categories as expenseCategories,list as expenseList,report as expenseReport} from './fixtures/expense-responses.js';


test('stock, warranty, staff and audit are readable, operable and scoped away from billing',async({page})=>{
  test.setTimeout(110000);
  const stock={id:'stock-fixture',name:'Sample product',sku:'QA-01',barcodeCode:'QA-01',active:true,unitCode:'PCS',stockOnHand:2,minStockPieces:5,trackStock:true,lowStockEnabled:true};
  await page.route('**/api/**',async route=>{
    const url=new URL(route.request().url()),path=url.pathname;
    const send=(json:unknown)=>route.fulfill({json});
    if(route.request().method()!=='GET')return route.fulfill({status:405,json:{message:'Read-only synthetic QA fixture'}});
    if(path==='/api/me')return send(session);
    if(path.endsWith('/walk-in-policy'))return send({enabled:false});
    if(path.endsWith('/stock-alerts'))return send({count:1,alerts:[stock]});
    if(path.endsWith('/stock-alert-settings'))return send({total:1,products:[stock]});
    if(path.endsWith('/warranty/serial-capability'))return send({enabled:false});
    if(path.includes('/warranty/policies'))return send({policies:[]});
    if(path.includes('/warranty/coverages'))return send({coverages:[]});
    if(path.endsWith('/warranty/claims'))return send({claims:[]});
    if(path.endsWith('/audit-events/filters'))return send({actors:[{id:'qa-actor',name:'Fixture Owner'}],actions:['BILL_POSTED']});
    if(path.endsWith('/audit-events'))return send({events:[{id:'qa-event',createdAt:'2026-12-04T01:05:00Z',actor:{id:'qa-actor',name:'Fixture Owner'},action:'BILL_POSTED',targetId:'qa-invoice',summary:'Test transaction audit',reason:null,ipAddress:null}],total:1,hasNext:false});
    if(path.endsWith('/staff-lifecycle'))return send({staff:[{id:'qa-user',displayName:'Synthetic Cashier',email:'qa@example.invalid',status:'ACTIVE',role:'CASHIER',googleConnected:false}]});
    if(path.endsWith('/staff'))return send({staff:[]});
    return route.fulfill({status:404,json:{message:'No fixture for this read'}});
  });
  const errors:string[]=[];page.on('pageerror',err=>errors.push(err.message));
  for(const width of [1366,390]){
    for(const mode of ['light','dark']){
      await page.setViewportSize({width,height:850});
      await page.goto('/app/stock');
      await page.evaluate(m=>localStorage.setItem('ozzyl.pos.theme.v1',m),mode);
      await page.reload();
      const stockPage=page.locator('.stock-intelligence');
      await expect(stockPage.locator('.stock-intelligence-item')).toContainText('Sample product');
      const stockTabs=stockPage.locator('.stock-intelligence-tabs button');
      await stockTabs.nth(1).click();
      await expect(stockPage.locator('.stock-intelligence-search')).toBeVisible();
      await stockTabs.nth(2).click();
      await expect(stockPage.locator('.stock-intelligence-form')).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      await page.goto('/app/warranty');
      const warranty=page.locator('.warranty-workspace');
      await expect(warranty.locator('.warranty-tabs button').first()).toBeVisible();
      await warranty.locator('.warranty-tabs button').nth(1).click();
      await expect(warranty.locator('.warranty-search')).toBeVisible();
      await warranty.locator('.warranty-tabs button').nth(2).click();
      await expect(warranty.locator('.warranty-actions')).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      await page.goto('/app/staff');
      await expect(page.locator('.retail-staff-row')).toContainText('Synthetic Cashier');
      const staffTabs=page.locator('.retail-staff-tabs button');
      await staffTabs.nth(2).click();
      await expect(page.locator('.retail-staff-muted')).toBeVisible();
      await staffTabs.first().click();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      await page.goto('/app/audit');
      const audit=page.locator('.oz-audit');
      await expect(audit.locator('tbody tr')).toContainText('Test transaction audit');
      await expect(audit.locator('.oz-audit-filters')).toBeVisible();
      const table=audit.locator('.oz-audit-scroll');
      if(width===390)expect(await table.evaluate(el=>getComputedStyle(el).overflowX)).toBe('visible');
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({path:'test-results/admin-v2-audit-'+mode+'-'+width+'.png',animations:'disabled'});
      await page.goto('/app/billing');
      await expect(page.locator('.app.oz-admin-v2')).toHaveCount(0);
    }
  }
  expect(errors).toEqual([]);
});

test('management workspaces retain customer editing, expense navigation and supplier lists on narrow and wide screens',async({page})=>{
  test.setTimeout(90000);
  const customer={id:'qa-customer',name:'Fixture Customer',phone:'01700000000',address:'Synthetic address',active:true,createdAt:'2026-12-01T00:00:00Z',updatedAt:'2026-12-01T00:00:00Z'};
  await page.route('**/api/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    const fulfill=(json:unknown)=>route.fulfill({json});
    if(route.request().method()!=='GET')return route.fulfill({status:405,json:{message:'Read-only UI fixture'}});
    if(path==='/api/me')return fulfill(session);
    if(path.endsWith('/walk-in-policy'))return fulfill({enabled:false});
    if(path.endsWith('/customers'))return fulfill({customers:[customer],total:1,page:1,limit:25});
    if(path.endsWith('/expense-categories'))return fulfill({categories:expenseCategories});
    if(path.endsWith('/expenses'))return fulfill(expenseList);
    if(path.endsWith('/expense-report')||path.endsWith('/expenses/report')||path.endsWith('/reports/expenses'))return fulfill(expenseReport);
    if(path.endsWith('/suppliers'))return fulfill({suppliers:[{id:'fixture-supplier',name:'Fixture Supplier',phone:'01700000001',active:true}]});
    if(path.endsWith('/purchases'))return fulfill({orders:[]});
    if(path.endsWith('/products'))return fulfill({products:[]});
    if(path.endsWith('/warranty/serial-capability'))return fulfill({enabled:false});
    return route.fulfill({status:404,json:{message:'No synthetic data for this endpoint'}});
  });
  for(const width of [1366,390]){
    await page.setViewportSize({width,height:840});
    await page.goto('/app/customers');
    const customers=page.locator('.customer-management');
    await expect(customers.locator('.customer-directory-row')).toContainText('Fixture Customer');
    await customers.locator('.customer-edit').click();
    await expect(customers.locator('.customer-editor input').filter({hasNot:page.locator('button')}).first()).toBeVisible();
    await expect(customers.locator('.customer-editor input[value="Fixture Customer"]')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await page.goto('/app/expenses');
    const expenses=page.locator('.expense-management');
    await expect(expenses.locator('.expense-metric-grid')).toBeVisible();
    await expenses.locator('.expense-tabs button').nth(1).click();
    await expect(expenses.locator('.expense-history')).toContainText('নভেম্বরের দোকান ভাড়া');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await page.goto('/app/purchases');
    const purchases=page.locator('.supplier-purchases');
    await purchases.locator('.purchase-tabs button').nth(1).click();
    await expect(purchases.locator('.purchase-list')).toContainText('Fixture Supplier');
    await expect(purchases.locator('.purchase-form')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test('dashboard prioritizes recent bills, reports prioritize totals, settings index navigates without overflow',async({page})=>{
  test.setTimeout(90000);
  const bill={id:'fixture-bill',number:'1001',issuedAt:'2026-12-04T01:00:00Z',totalMinor:12000,status:'POSTED'};
  await page.route('**/api/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    const fulfill=(json:unknown)=>route.fulfill({json});
    if(route.request().method()!=='GET')return route.fulfill({status:405,json:{message:'Read-only UI fixture'}});
    if(path==='/api/me')return fulfill(session);
    if(path.endsWith('/walk-in-policy'))return fulfill({enabled:false});
    if(path.endsWith('/reports'))return fulfill({from:'2026-11-28',to:'2026-12-04',count:1,totalMinor:12000,voidCount:0,refundCount:0,grossIssuedMinor:12000,collectedMinor:10000,outstandingMinor:2000,byDay:[{date:'2026-12-04',count:1,totalMinor:12000}],byCashier:[{name:'Fixture Owner',count:1,totalMinor:12000}],byPayment:[{method:'CASH',totalMinor:10000}],bills:[bill]});
    if(path.endsWith('/onboarding'))return fulfill({profileReady:true,productsReady:true,firstInvoiceReady:true,cashierReady:true});
    if(path.endsWith('/retail/categories'))return fulfill({categories:[]});
    if(path.endsWith('/commerce/capabilities'))return fulfill({schemaReady:true,capabilities:[]});
    if(path.endsWith('/commerce/capabilities/history'))return fulfill({events:[]});
    return route.fulfill({status:404,json:{message:'No synthetic data for this endpoint'}});
  });
  const errors:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));
  for(const language of ['bn','en']){
    for(const mode of ['light','dark']){
      await page.setViewportSize({width:language==='bn'?390:1366,height:840});
      await page.goto('/app/dashboard');
      await page.evaluate(({language,mode})=>{localStorage.setItem('ozzyl.billing.ui.language',language);localStorage.setItem('ozzyl.pos.theme.v1',mode);},{language,mode});
      await page.reload();
      await expect(page.locator('.saas-recent')).toContainText('#1001');
      expect(await page.locator('.saas-recent').evaluate(el=>el.compareDocumentPosition(document.querySelector('.insight-dashboard')!)&Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({path:'test-results/admin-v2-dashboard-'+language+'-'+mode+'.png',animations:'disabled'});
      await page.goto('/app/reports');
      await expect(page.locator('.admin-report-summary')).toBeVisible();
      await expect(page.locator('.admin-report-bills')).toContainText('#1001');
      const charts=page.locator('.admin-report-charts');
      await expect(charts.locator('.insight-dashboard')).toBeVisible();
      await charts.locator('summary').click();
      await expect(charts.locator('.insight-dashboard')).toBeHidden();
      await expect(page.locator('.admin-report-bills')).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      await page.goto('/app/settings');
      const index=page.locator('.admin-settings-index');
      await expect(index).toBeVisible();
      await index.locator('a[href="#settings-login"]').click();
      await expect(page.locator('#settings-login')).toBeInViewport();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    }
  }
  expect(errors).toEqual([]);
});

test('online store uses focused sections, preserves settings draft and keeps controls within viewport',async({page})=>{
  await page.route('**/api/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(route.request().method()!=='GET')return route.fulfill({status:405,json:{message:'Read-only UI fixture'}});
    if(path==='/api/me')return route.fulfill({json:session});
    if(path.endsWith('/walk-in-policy'))return route.fulfill({json:{enabled:false}});
    if(path.endsWith('/storefront/settings'))return route.fulfill({json:{slug:'fixture-shop',enabled:true,autoPublish:false,tagline:'Fixture description'}});
    if(path.endsWith('/storefront/products'))return route.fulfill({json:{products:[{id:'fixture-product',name:'Fixture product',sku:'QA-01',active:true,unitCode:'PCS',published:true,availablePieces:12}],hasMore:false,page:1,totalCount:1,publishedCount:1}});
    if(path.endsWith('/storefront/requests'))return route.fulfill({json:{requests:[]}});
    if(path.endsWith('/storefront/courier'))return route.fulfill({json:{provider:'STEADFAST',autoBook:false,configured:false,steadfastConfigured:false,pathaoConfigured:false,pathaoStoreId:null,pathaoEnvironment:null,pathaoLiveEnabled:false}});
    if(path.endsWith('/storefront/courier/shipments'))return route.fulfill({json:{shipments:[]}});
    if(path.endsWith('/storefront/domain'))return route.fulfill({json:null});
    return route.fulfill({status:404,json:{message:'No synthetic data for this endpoint'}});
  });
  for(const width of [1366,390]){
    await page.setViewportSize({width,height:840});
    await page.goto('/app/online-store');
    const root=page.locator('.oz-admin-online');
    await expect(root.getByText('Fixture product',{exact:true})).toBeVisible();
    const tabs=root.locator('.oz-admin-online-tabs');
    const settings=tabs.getByRole('button',{name:'স্টোর সেটিংস'});
    const products=tabs.getByRole('button',{name:'প্রকাশিত পণ্য'});
    const orders=tabs.getByRole('button',{name:'অনলাইন অর্ডার'});
    const integrations=tabs.getByRole('button',{name:'কুরিয়ার ও ডোমেইন'});
    const tagline=root.getByLabel('স্টোরের সংক্ষিপ্ত পরিচিতি');
    await expect(tagline).toBeHidden();
    await expect(root.locator('.oz-integration-root')).toBeHidden();
    await settings.click();
    await expect(tagline).toBeVisible();
    await tagline.fill('Unsaved QA draft');
    await orders.click();
    await expect(root.getByText('এখনো কোনো অনলাইন অর্ডার নেই।')).toBeVisible();
    await integrations.click();
    await expect(root.locator('.oz-integration-root')).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await settings.click();
    await expect(tagline).toHaveValue('Unsaved QA draft');
    await products.click();
    await expect(root.getByText('Fixture product',{exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({path:'test-results/admin-v2-store-'+width+'.png',animations:'disabled'});
  }
});

const shopId='10000000-0000-4000-8000-000000000001';
const session={user:{id:'10000000-0000-4000-8000-000000000002',name:'Fixture Owner',email:'fixture@example.invalid',hasPassword:true,googleConnected:false},shops:[{id:shopId,name:'UI QA',role:'OWNER',activeUntil:'2099-01-01T00:00:00Z',createdAt:'2026-01-01T00:00:00Z',trialDaysGranted:15,subscriptionMode:'ONGOING',subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],isPlatformAdmin:false};

test('non-billing shell, separated catalog analysis, gross margin inset and POS isolation',async({page})=>{
  // Fully synthetic browser fixtures. No DB, production session, payment or stock write.
  await page.route('**/api/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    const fulfill=(json:unknown)=>route.fulfill({json});
    if(route.request().method()!=='GET')return route.fulfill({status:405,json:{message:'Read-only UI fixture'}});
    if(path==='/api/me')return fulfill(session);
    if(path.endsWith('/walk-in-policy')||path.endsWith('/tax-policy'))return fulfill({enabled:false});
    if(path.endsWith('/products'))return fulfill({products:[]});
    if(path.endsWith('/staff'))return fulfill({staff:[]});
    if(path.endsWith('/retail/categories'))return fulfill({categories:[]});
    if(path.endsWith('/retail/cogs/verified-margin'))return fulfill({
      shopId,reportWindowBasis:'INVOICE_ISSUED_AT_DHAKA_DAY',
      returnBasis:'LIFETIME_RECORDED_AS_OF_SNAPSHOT',collectionIncluded:false,
      windowDays:30,page:1,limit:20,totalInvoices:'1',
      verifiedInvoicesOnPage:0,unknownInvoicesOnPage:1,unknownReasonsOnPage:{MISSING_SALE_COGS:1},
      verifiedOnlyTotalsOnPage:{netRevenueMinor:'0',netPhysicalCogsMinor:'0',grossMarginMinor:'0'},
      fullPageGrossMarginMinor:null,productCoverageBasis:'VERIFIED_INVOICES_CURRENT_PAGE_ONLY',
      productCountOnPage:0,productPreviewTruncated:false,productMarginsOnPage:[],
      invoices:[{invoiceId:'invoice-1',invoiceNumber:'1',issuedAt:'2026-11-11T01:00:00Z',status:'POSTED',coverage:'MISSING_SALE_COGS',netRevenueMinor:null,netPhysicalCogsMinor:null,grossMarginMinor:null,grossMarginRateBps:null,auditedNetProfit:false}],
      auditedNetProfit:false,coverageBasis:'CURRENT_PAGE_ONLY'
    });
    return route.fulfill({status:404,json:{message:'No synthetic data for this endpoint'}});
  });
  for(const mode of ['light','dark'] as const){
    for(const width of [1366,390]){
      await page.setViewportSize({width,height:840});
      await page.goto('/app/catalog');
      await page.evaluate(theme=>localStorage.setItem('ozzyl.pos.theme.v1',theme),mode);
      await page.reload();
      await expect(page.locator('.app.oz-admin-v2')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-ozzyl-theme',mode);
      await expect(page.locator('.ri06-margin')).toHaveCount(0);
      const formPanel=page.locator('.catalog-form-panel');
      const toggle=formPanel.locator('.catalog-form-toggle');
      await expect(toggle).toBeVisible();
      if(await toggle.getAttribute('aria-expanded')==='true')await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded','false');
      const listLayout=await page.locator('.catalog-list-panel').evaluate(el=>{
        const parent=el.parentElement!.getBoundingClientRect(), box=el.getBoundingClientRect();
        return {unused:parent.width-box.width, scroll:getComputedStyle(el.querySelector('.catalog-list')!).overflowY};
      });
      expect(listLayout.unused).toBeLessThanOrEqual(2);
      expect(listLayout.scroll).toBe('visible');
      const insights=page.locator('.catalog-workspace-tabs').getByRole('button',{name:/পণ্য ও লাভের বিশ্লেষণ|Product & margin insights/});
      await insights.click();
      await expect(insights).toHaveAttribute('aria-pressed','true');
      const margin=page.locator('.ri06-margin');
      await expect(margin).toBeVisible();
      await expect(margin.getByText('তথ্য অসম্পূর্ণ',{exact:true})).toHaveCount(3);
      const layout=await margin.evaluate(el=>{
        const card=el.getBoundingClientRect(),title=el.querySelector('h2')!.getBoundingClientRect();
        return {left:title.left-card.left,top:title.top-card.top,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};
      });
      expect(layout.left).toBeGreaterThanOrEqual(12);
      expect(layout.top).toBeGreaterThanOrEqual(12);
      expect(layout.overflow).toBeLessThanOrEqual(1);
      await margin.scrollIntoViewIfNeeded();
      await page.screenshot({path:'test-results/admin-v2-margin-'+mode+'-'+width+'.png',animations:'disabled'});
      await page.locator('.catalog-workspace-tabs button').first().click();
      await expect(margin).toHaveCount(0);
      await page.goto('/app/billing');
      await expect(page.locator('.app.billing-fullscreen')).toBeVisible();
      await expect(page.locator('.app.oz-admin-v2')).toHaveCount(0);
      await expect(page.locator('.admin-nav-label')).toHaveCount(0);
      expect(await page.locator('.app').evaluate(el=>getComputedStyle(el).getPropertyValue('--admin-space-4').trim())).toBe('');
    }
  }
});

test('Owner reorder advice opens canonical Purchase form without a write or inferred supplier/pack/price',async({page})=>{
  const productId='10000000-0000-4000-8000-000000000009';
  const writes:string[]=[];
  let mode:'MATCH'|'ID_MISMATCH'|'UNIT_MISMATCH'='MATCH';
  await page.route('**/api/**',async route=>{
    const request=route.request(),url=new URL(request.url()),path=url.pathname;
    const send=(data:unknown)=>route.fulfill({status:200,json:data});
    if(request.method()!=='GET'){
      writes.push(request.method()+' '+path);
      return route.fulfill({status:405,json:{message:'No financial writes in the planning fixture'}});
    }
    if(path==='/api/me')return send(session);
    if(path.endsWith('/walk-in-policy')||path.endsWith('/tax-policy'))return send({enabled:false});
    if(path.endsWith('/retail/product-intelligence'))return send({
      asOf:'2026-12-04T03:00:00Z',timezone:'Asia/Dhaka',from:'2026-11-05',to:'2026-12-04',
      windowDays:30,observedWindow:'CURRENT_DAY_INCLUSIVE',
      demandBasis:'PHYSICAL_STOCK_MOVEMENTS_NET_OF_RESTOCK',
      scope:'ACTIVE_TRACKED_ONLY',page:1,pageSize:20,total:1,pages:1,
      assumptions:{minimumHistoryDays:30,coverageDays:30,leadTimeDays:7,
        safetyDays:3,verifiedSupplierLeadTime:false},
      products:[{
        productId,name:'Synthetic Inventory',sku:'QA',unitCode:'PCS',
        createdAt:'2026-09-01T00:00:00Z',ageDays:65,observedDays:30,
        onHandBase:'10',reservedBase:'2',availableBase:'8',
        grossDemandQuantity:'20.000',returnedQuantity:'0.000',
        netSoldQuantity:'20',netSoldBase:'20',avgDailyDemand:'0.6667',daysOfCover:'12.00',
        classification:'NORMAL',dataQuality:'VERIFIED',
        reorder:{targetBase:'27',suggestedBase:'19',targetQuantity:'27',suggestedQuantity:'19'}
      }]
    });
    if(path.endsWith('/products'))return send({products:[{
      id:mode==='ID_MISMATCH'?'10000000-0000-4000-8000-000000000010':productId,
      name:'Synthetic Inventory',sku:'QA',active:true,trackStock:true,
      unitCode:mode==='UNIT_MISMATCH'?'KG':'PCS',
      stockOnHand:10,unitPriceMinor:500
    }]});
    if(path.endsWith('/suppliers'))return send({suppliers:[{
      id:'10000000-0000-4000-8000-000000000011',
      name:'Supplier QA',phone:null,contact:null,address:null,active:true
    }]});
    if(path.endsWith('/purchases'))return send({orders:[]});
    if(path.endsWith('/warranty/serial-capability'))return send({enabled:false});
    if(path.endsWith('/staff'))return send({staff:[]});
    return route.fulfill({status:404,json:{message:'No fixture read'}});
  });
  for(const scenario of ['MATCH','ID_MISMATCH','UNIT_MISMATCH'] as const){
    mode=scenario;
    const valid=scenario==='MATCH';
    await page.setViewportSize({width:390,height:844});
    await page.goto('/app/catalog');
    await page.locator('.catalog-workspace-tabs').getByRole('button',
      {name:'পণ্য ও লাভের বিশ্লেষণ'}).click();
    await expect(page.getByText('Synthetic Inventory').first()).toBeVisible();
    await page.getByRole('button',{name:'ক্রয়ের খসড়ায় নিন'}).click();
    await expect(page).toHaveURL(/\/app\/purchases$/);
    await expect(page.locator('.purchase-plan-handoff')).toContainText('19');
    const productSelect=page.getByLabel('পণ্য নির্বাচন');
    if(valid){
      await expect(productSelect).toHaveValue(productId);
    }else{
      await expect(productSelect).toHaveValue('');
      await expect(page.locator('.purchase-plan-handoff [role="alert"]')).toBeVisible();
    }
    await expect(page.getByLabel('Purchase Supplier')).toHaveValue('');
    if(valid){
      await expect(page.getByLabel('প্যাকেটের নাম')).toHaveValue('');
      await expect(page.getByLabel('প্যাকেটের ভেতর পরিমাণ')).toHaveValue('');
    }else{
      // No catalog match means the untouched canonical form retains its
      // historical generic pack defaults; no suggested product was inserted.
      await expect(page.getByLabel('প্যাকেটের নাম')).toHaveValue('কার্টন');
    }
    await expect(page.locator('.purchase-line input[inputmode="decimal"]')).toHaveValue('');
    expect(await page.evaluate(()=>
      document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    expect(writes).toEqual([]);
    if(valid){
      await page.goBack();
      await expect(page).toHaveURL(/\/app\/catalog$/);
      await page.goForward();
      await expect(page).toHaveURL(/\/app\/purchases$/);
      await expect(page.locator('.purchase-plan-handoff')).toHaveCount(0);
      expect(writes).toEqual([]);
    }
  }
});
