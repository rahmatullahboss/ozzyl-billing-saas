import {test,expect} from '@playwright/test';
test('actual branch workspace mounts historical valuation and separates unknown split custody cost',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const calls:string[]=[];
 await page.route('**/api/shops/shop/**',async route=>{
  const u=new URL(route.request().url()),p=u.pathname;
  if(p.endsWith('/branches'))return route.fulfill({json:{branches:[{id:'branch',code:'BR',name:'Branch',active:true,revision:'1'}]}});
  if(p.endsWith('/inventory-locations'))return route.fulfill({json:{locations:[]}});
  if(p.endsWith('/inventory-transfers'))return route.fulfill({json:{transfers:[]}});
  if(p.endsWith('/grants'))return route.fulfill({json:{grants:[]}});
  if(p.endsWith('/reports/branch-summary'))return route.fulfill({json:{authority:{mode:'ACTIVE'},stockByKind:[],transfers:{openCount:'0',outboundInTransitBase:'0',inboundInTransitBase:'0'},finance:null}});
  if(p.endsWith('/reports/branch-margin'))return route.fulfill({status:409,json:{code:'SYNTHETIC_MARGIN_UNAVAILABLE'}});
  if(p.endsWith('/historical-shop-valuation')){calls.push(u.search);return route.fulfill({json:{state:'TOO_LARGE',totalProducts:'51',scanLimit:50,products:[]}});}
  if(p.endsWith('/historical-valuation')){calls.push(u.search);return route.fulfill({json:{productId:'product',productName:'Synthetic PCS',unitCode:'PCS',completeDay:true,physicalBase:'6',exactAssetMinor:'241'}});}
  if(p.endsWith('/historical-branch-valuation')){calls.push(u.search);return route.fulfill({json:{status:'SPLIT_POOL',reason:'BRANCH_COST_POOL_NOT_INDEPENDENT',branchPhysicalBase:'4',branchReservedBase:'1',unlocatedPhysicalBase:'0',exactAssetMinor:null,indicativeShare:{numeratorMinor:'964',denominator:'6'}}});}
  return route.fulfill({status:404,json:{code:'SYNTHETIC_UNUSED'}});
 });
 await page.goto('/browser-tests/g16-historical-valuation-harness.html');
 await page.getByLabel('Finance period start').fill('2026-11-19');
 await page.getByLabel('Finance period end').fill('2026-11-20');
 await page.getByRole('button',{name:'হিসাব দেখুন',exact:true}).click();
 const panel=page.locator('.g16-panel').filter({has:page.getByRole('heading',{name:/ঐতিহাসিক মজুত মূল্য/})});
 await expect(panel).toBeVisible();
 await panel.getByLabel('Historical valuation product').selectOption('product');
 await panel.getByRole('button',{name:'মজুত মূল্য যাচাই করুন',exact:true}).click();
 await expect(panel.getByText('যাচাইকৃত মজুত মূল্য ৳2.41')).toBeVisible();
 await expect(panel.getByText(/শাখার প্রকৃত cost pool অজানা/)).toBeVisible();
 await expect(panel.getByText(/964 \/ 6 minor units/)).toBeVisible();
 await panel.getByRole('button',{name:'দোকানের মজুত মূল্য একত্রে যাচাই করুন'}).click();
 await expect(panel.getByText(/51 পণ্য/)).toBeVisible();
 expect(calls).toHaveLength(3);expect(calls[1]).toContain('branchId=branch');
 await page.getByRole('button',{name:'তারিখ ফিল্টার সরান'}).click();
 await expect(panel).not.toBeVisible();
});
