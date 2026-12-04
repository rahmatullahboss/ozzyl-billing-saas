import {test,expect} from '@playwright/test';
const shopId='10000000-0000-4000-8000-000000000001';
const session={user:{id:'10000000-0000-4000-8000-000000000002',name:'Fixture Owner',email:'fixture@example.invalid',hasPassword:true,googleConnected:false},shops:[{id:shopId,name:'UI QA',role:'OWNER',activeUntil:'2099-01-01T00:00:00Z',createdAt:'2026-01-01T00:00:00Z',trialDaysGranted:15,subscriptionMode:'ONGOING',subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],isPlatformAdmin:false};
test('feature-gated EMI and Branch Management preserve desktop/mobile layouts and billing isolation',async({page})=>{
  await page.route('**/api/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    const respond=(json:unknown)=>route.fulfill({json});
    if(route.request().method()!=='GET')return route.fulfill({status:405,json:{message:'Synthetic fixture is read-only'}});
    if(path==='/api/me')return respond(session);
    if(path.endsWith('/walk-in-policy'))return respond({enabled:false});
    if(path.endsWith('/showroom-emi'))return respond({items:[],hasNext:false});
    if(path.endsWith('/showroom-emi/report'))return respond({dueTodayMinor:0,upcoming30Minor:0,overdueMinor:0,receivableMinor:0,aging:{days1To7Minor:0,days8To30Minor:0,days31To60Minor:0,days61PlusMinor:0}});
    if(path.endsWith('/branches'))return respond({branches:[]});
    if(path.endsWith('/inventory-locations'))return respond({locations:[],transferDestinations:[]});
    if(path.endsWith('/inventory-transfers'))return respond({transfers:[],originRecoveries:[]});
    if(path.endsWith('/staff'))return respond({staff:[]});
    if(path.endsWith('/products'))return respond({products:[]});
    return route.fulfill({status:404,json:{message:'No fixture needed for this read'}});
  });
  const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
  for(const width of [1366,390])for(const mode of ['light','dark']){
    await page.setViewportSize({width,height:850});
    await page.goto('/app/emi');
    await page.evaluate(value=>localStorage.setItem('ozzyl.pos.theme.v1',value),mode);
    await page.reload();
    await expect(page.locator('.emi-page .emi-kpis')).toBeVisible();
    await expect(page.locator('.emi-page .emi-list')).toBeVisible();
    const emiCard=page.locator('.emi-kpis>div').first();
    expect(await emiCard.evaluate(el=>parseFloat(getComputedStyle(el).paddingLeft))).toBeGreaterThanOrEqual(10);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await page.goto('/app/branches');
    const branch=page.locator('.g16-workspace');
    await expect(branch.locator('.g16-grid')).toBeVisible();
    await expect(branch.locator('.g16-panel').first()).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({path:'test-results/admin-v2-branches-'+mode+'-'+width+'.png',animations:'disabled'});
    await page.goto('/app/billing');
    await expect(page.locator('.app.oz-admin-v2')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});
