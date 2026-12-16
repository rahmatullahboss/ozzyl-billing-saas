import {test,expect,type Page} from '@playwright/test';
const pageUrl='/browser-tests/rest09h-readiness-fixture.html';
const base='/api/shops/00000000-0000-4000-8000-000000000001';
const setting={enabled:false,version:0,deploymentReady:true,restaurantPostingEnabled:false,kitchenRoutingEnabled:false};
const finance={version:0,preparedEnabled:false,refundEnabled:false,restaurantEnabled:false,g16Active:false,
 platformPreparedAvailable:true,platformRefundAvailable:true};
async function mock(page:Page,opts:{ready?:boolean;malformed?:boolean}={}){
 const requests:string[]=[];
 await page.route('**/api/shops/*/**',route=>{
  const method=route.request().method(),path=new URL(route.request().url()).pathname;
  requests.push(method+' '+path);
  if(method!=='GET')return route.fulfill({status:405,json:{code:'NO_MUTATION_ALLOWED'}});
  if(path===base+'/restaurant-setting')return route.fulfill({json:{...setting,enabled:!!opts.ready,version:opts.ready?1:0}});
  if(path===base+'/restaurant-finance-activation')
   return route.fulfill({json:opts.malformed?{...finance,g16Active:'on'}:
    {...finance,restaurantEnabled:!!opts.ready,g16Active:!!opts.ready}});
  if(path===base+'/restaurant/floors')return route.fulfill({json:{
   floors:[{id:'floor1',active:true}],tables:[{id:'table1',floorId:'floor1',active:true}]}});
  if(path===base+'/restaurant/recipes')return route.fulfill({json:{recipes:[{menuProductId:'menu1'}]}});
  if(path===base+'/restaurant/ingredient-locations')
   return route.fulfill({json:{g16Mode:'ACTIVE',g16RuntimeEnabled:true,locations:[{id:'loc1'}]}});
  if(path===base+'/restaurant/menu-catalog')
   return route.fulfill({json:{menuProducts:[{id:'menu1',recipeMapped:true}],hasMore:false}});
  return route.fulfill({status:404,json:{code:'NOT_FOUND'}});
 });
 await page.goto(pageUrl);
 await expect(page.getByRole('heading',{name:/Restaurant Setup Readiness/})).toBeVisible();
 await expect(page.getByRole('button',{name:'পুনরায় যাচাই'})).toBeEnabled();
 return requests;
}
test('no merchant yet: missing Restaurant, other setup blocked; no POSTs',async({page})=>{
 const requests=await mock(page);
 await expect(page.getByRole('listitem').filter({hasText:'Restaurant/Cafe চালু'})).toContainText('সেটআপ বাকি');
 await expect(page.getByRole('listitem').filter({hasText:'Published Recipe Mapping'})).toContainText('আগের ধাপ বাকি');
 await expect(page.getByRole('listitem').filter({hasText:'G16 Stock Authority'})).toContainText('সেটআপ বাকি');
 await expect(page.getByText(/Merchant Financial UAT অপরীক্ষিত/)).toBeVisible();
 await page.getByRole('button',{name:'Catalog / Food Menu খুলুন'}).click();
 await expect(page.locator('#nav-status')).toHaveText('catalog');
 await page.getByRole('button',{name:'G16 Branch / Stock / GL Setup'}).click();
 await expect(page.locator('#nav-status')).toHaveText('branches');
 expect(requests.every(x=>x.startsWith('GET '))).toBe(true);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('full prerequisite evidence shows readiness without enabling money or stock',async({page})=>{
 const requests=await mock(page,{ready:true});
 const list=page.getByRole('listitem');
 await expect(list).toHaveCount(6);
 for(const name of ['Restaurant/Cafe চালু','G16 Stock Authority','Saleable Source Location',
 'Recipe-linked Catalog Menu Product','Published Recipe Mapping','সক্রিয় ফ্লোর ও টেবিল'])
  await expect(list.filter({hasText:name})).toContainText('প্রস্তুত');
 await expect(page.getByText(/Prepared Ingredient Posting: সেটআপ বাকি/)).toBeVisible();
 await expect(page.getByText(/Merchant Financial UAT অপরীক্ষিত/)).toBeVisible();
 await page.getByRole('button',{name:'পুনরায় যাচাই'}).click();
 await expect(list).toHaveCount(6);
 expect(requests.every(x=>x.startsWith('GET '))).toBe(true);
});
test('Owner verified changes refresh all dependencies automatically, without any POST',async({page})=>{
 const options={ready:false,malformed:false};
 const requests=await mock(page,options);
 await expect(page.getByRole('listitem').filter({hasText:'Restaurant/Cafe চালু'}))
  .toContainText('সেটআপ বাকি');
 options.ready=true;
 await page.getByRole('button',{name:'Simulate verified Owner setup'}).click();
 await expect(page.getByRole('listitem').filter({hasText:'Restaurant/Cafe চালু'}))
  .toContainText('প্রস্তুত');
 await expect(page.getByRole('listitem').filter({hasText:'Recipe-linked Catalog Menu Product'}))
  .toContainText('প্রস্তুত');
 await expect(page.getByText(/Prepared Ingredient Posting: সেটআপ বাকি/)).toBeVisible();
 options.malformed=true;
 await page.getByRole('button',{name:'Simulate verified Owner setup'}).click();
 await expect(page.getByRole('listitem').filter({hasText:'G16 Stock Authority'}))
  .toContainText('যাচাই হয়নি');
 expect(requests.length).toBeGreaterThan(6);
 expect(requests.every(x=>x.startsWith('GET '))).toBe(true);
});
test('forged Owner authority state stays unverified, never auto activates a Shop',async({page})=>{
 const requests=await mock(page,{ready:true,malformed:true});
 await expect(page.getByRole('listitem').filter({hasText:'G16 Stock Authority'})).toContainText('যাচাই হয়নি');
 await expect(page.getByText(/Prepared Ingredient Posting: যাচাই হয়নি/)).toBeVisible();
 expect(requests.every(x=>x.startsWith('GET '))).toBe(true);
});
