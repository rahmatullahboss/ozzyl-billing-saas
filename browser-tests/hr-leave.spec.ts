import {test,expect} from '@playwright/test';
const id='88888888-8888-4888-8888-888888888888';
const employee=(shop:string)=>({id:'employee-'+shop,shopId:shop,name:'Worker '+shop,status:'active',joinDate:'2026-01-01'});
const leave=(shop:string)=>({id,shopId:shop,employeeId:employee(shop).id,fromDate:'2026-12-12',toDate:'2026-12-13',leaveType:'CASUAL',reason:null,status:'PENDING'});
test('create exact acknowledgement and approve, then read approved calendar-day usage',async({page})=>{
 let rows:ReturnType<typeof leave>[]=[];let writes=0;
 await page.route('**/api/shops/**/hr/**',async route=>{
  const url=new URL(route.request().url()),method=route.request().method();
  if(url.pathname.endsWith('/employees'))return route.fulfill({json:[employee('shop-a')]});
  if(method==='GET')return route.fulfill({json:rows});
  if(url.pathname.endsWith('/decision')){writes++;rows=rows.map(r=>({...r,status:route.request().postDataJSON().status}));return route.fulfill({json:rows[0]});}
  writes++;rows=[leave('shop-a')];return route.fulfill({json:rows[0]});
 });
 await page.goto('/browser-tests/hr-leave-fixture.html');
 await page.getByRole('combobox',{name:'Employee',exact:true}).selectOption('employee-shop-a');
 await page.getByLabel('From',{exact:true}).fill('2026-12-12');
 await page.getByLabel('To',{exact:true}).fill('2026-12-13');
 await page.getByRole('button',{name:'Create request'}).click();
 await expect(page.getByRole('button',{name:'APPROVED',exact:true})).toBeEnabled();
 await page.getByRole('button',{name:'APPROVED',exact:true}).click();
 await page.getByRole('button',{name:'Confirm',exact:true}).click();
 await expect(page.getByText('সিদ্ধান্ত সংরক্ষিত হয়েছে।')).toBeVisible();
 await page.getByRole('combobox',{name:'Status',exact:true}).selectOption('APPROVED');
 await expect(page.getByRole('cell',{name:'APPROVED',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Show approved leave usage'}).click();
 await page.getByRole('region',{name:'Approved leave usage preview'}).getByRole('combobox',{name:'Employee',exact:true}).selectOption('employee-shop-a');
 await page.getByLabel('Calendar year').fill('2026');
 await expect(page.getByRole('row').filter({hasText:'Total'})).toContainText('2');
 expect(writes).toBe(2);
});
test('wrong-tenant create acknowledgement retains form and never automatically resubmits',async({page})=>{
 let writes=0;
 await page.route('**/api/shops/**/hr/**',async route=>{
  if(route.request().url().endsWith('/employees'))return route.fulfill({json:[employee('shop-a')]});
  if(route.request().method()==='GET')return route.fulfill({json:[]});
  writes++;return route.fulfill({json:leave('shop-b')});
 });
 await page.goto('/browser-tests/hr-leave-fixture.html');
 await page.getByRole('combobox',{name:'Employee',exact:true}).selectOption('employee-shop-a');
 await page.getByLabel('From',{exact:true}).fill('2026-12-12');
 await page.getByLabel('To',{exact:true}).fill('2026-12-13');
 await page.getByRole('button',{name:'Create request'}).click();
 await expect(page.getByRole('alert')).toContainText('ফলাফল নিশ্চিত করা যায়নি');
 await expect(page.getByLabel('From',{exact:true})).toHaveValue('2026-12-12');
 await expect(page.getByRole('button',{name:'Create request'})).toBeDisabled();
 expect(writes).toBe(1);
});
test('delayed old-shop response cannot overwrite new shop',async({page})=>{
 let release!:()=>void;const gate=new Promise<void>(r=>{release=r;});
 let reached!:()=>void;const entered=new Promise<void>(r=>{reached=r;});
 await page.route('**/api/shops/**/hr/**',async route=>{
  const shop=route.request().url().includes('/shop-a/')?'shop-a':'shop-b';
  if(shop==='shop-a'){reached();await gate;}
  return route.fulfill({json:route.request().url().endsWith('/employees')?[employee(shop)]:[leave(shop)]});
 });
 await page.goto('/browser-tests/hr-leave-fixture.html');
 await entered;
 await page.getByRole('button',{name:'QA switch shop'}).click();
 await expect(page.getByRole('cell',{name:'Worker shop-b'})).toBeVisible();
 release();
 await expect(page.getByRole('cell',{name:'Worker shop-b'})).toBeVisible();
 await expect(page.getByRole('cell',{name:'Worker shop-a'})).toHaveCount(0);
});
