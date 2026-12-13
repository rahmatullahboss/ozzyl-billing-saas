import {test,expect} from '@playwright/test';
const day='2026-12-12';
const employee=(shop:string)=>({id:'emp-'+shop,shopId:shop,name:'Worker '+shop,status:'active',joinDate:'2026-01-01',department:'Sales',roleTitle:'Cashier'});
test('day shift save and weekly readback plus leave and attendance review',async({page})=>{
 let rows:any[]=[];let writes=0;
 await page.route('**/api/shops/**/hr/**',async route=>{
  const url=new URL(route.request().url()),method=route.request().method();
  if(url.pathname.endsWith('/employees'))return route.fulfill({json:[employee('shop-a')]});
  if(url.pathname.endsWith('/attendance'))return route.fulfill({json:[{id:'attendance-a',shopId:'shop-a',employeeId:'emp-shop-a',attendanceDate:day,status:'ABSENT',note:null}]});
  if(url.pathname.endsWith('/leaves'))return route.fulfill({json:[{id:'leave-a',shopId:'shop-a',employeeId:'emp-shop-a',fromDate:day,toDate:day,leaveType:'SICK',status:'APPROVED'}]});
  if(method==='GET')return route.fulfill({json:{items:rows,truncated:false}});
  writes++;const b=route.request().postDataJSON();const saved={...b,id:'row-'+writes,shopId:'shop-a',revision:b.expectedRevision+1};rows=[saved];return route.fulfill({json:saved});
 });
 await page.goto('/browser-tests/hr-roster-fixture.html');
 await page.getByLabel('Start date').fill(day);
 await page.getByRole('button',{name:'Select & Save'}).click();
 await page.getByRole('combobox',{name:'Shift',exact:true}).selectOption('NIGHT');
 await page.getByRole('button',{name:'Save shift'}).click();
 await expect(page.getByText('Duty Shift সংরক্ষিত হয়েছে।',{exact:false})).toBeVisible();
 await expect(page.getByRole('cell',{name:'20:00–08:00 (+1 day)',exact:true})).toBeVisible();
 await page.getByRole('button',{name:/Compare attendance/}).click();
 await expect(page.getByText(/পরিকল্পিত শিফট, কিন্তু ABSENT/)).toBeVisible();
 await page.getByRole('button',{name:/Compare approved leave/}).click();
 await expect(page.getByText(/অনুমোদিত ছুটির দিনেও Shift/)).toBeVisible();
 await page.getByRole('combobox',{name:'View',exact:true}).selectOption('NEXT_SEVEN');
 await expect(page.getByRole('button',{name:'20:00–08:00 (+1 day)'})).toBeVisible();
 expect(writes).toBe(1);
});
test('shop change discards stale response and old form',async({page})=>{
 let release!:()=>void;const gate=new Promise<void>(r=>{release=r;});
 let reached!:()=>void;const entered=new Promise<void>(r=>{reached=r;});
 await page.route('**/api/shops/**/hr/**',async route=>{
  const shop=route.request().url().includes('/shop-a/')?'shop-a':'shop-b';
  if(shop==='shop-a'){reached();await gate;}
  return route.fulfill({json:route.request().url().endsWith('/employees')?[employee(shop)]:{items:[],truncated:false}});
 });
 await page.goto('/browser-tests/hr-roster-fixture.html');
 await page.getByLabel('Start date').fill(day);await entered;
 await page.getByRole('button',{name:'QA switch shop'}).click();
 await page.getByLabel('Start date').fill(day);
 await expect(page.getByRole('rowheader',{name:'Worker shop-b'})).toBeVisible();
 release();
 await expect(page.getByRole('rowheader',{name:'Worker shop-a'})).toHaveCount(0);
});
