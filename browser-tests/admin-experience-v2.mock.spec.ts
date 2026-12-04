import {test,expect} from '@playwright/test';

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
