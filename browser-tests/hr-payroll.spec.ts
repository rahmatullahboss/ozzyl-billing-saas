import {test,expect} from '@playwright/test';
import {leaveBalance,type LeaveQuotas} from '../shared/hr-leave-entitlement.js';
const base={id:'emp-a',shopId:'shop-a',name:'Synthetic employee',joinDate:'2026-01-01',status:'active',roleTitle:'Cashier',department:'Sales',phone:'01700000000'};
test('salary uses taka, exact expected base and nonposting preview',async({page})=>{
 let emp:{[key:string]:any}={...base,baseSalaryMinor:1000000};let writes=0;
 await page.route('**/api/shops/**/hr/**',async route=>{
  const path=new URL(route.request().url()).pathname,method=route.request().method();
  if(path.endsWith('/attendance'))return route.fulfill({json:[]});
  if(method==='GET')return route.fulfill({json:[emp]});
  expect(method).toBe('PATCH');expect(path).toContain('/employees/emp-a');
  const body=route.request().postDataJSON();expect(body).toEqual({baseSalaryMinor:1200050,expectedBaseSalaryMinor:1000000});
  emp={...emp,baseSalaryMinor:body.baseSalaryMinor};writes++;return route.fulfill({json:emp});
 });
 await page.goto('/browser-tests/hr-payroll-fixture.html');
 await page.getByRole('button',{name:'Edit current salary'}).click();
 await page.getByLabel('Current monthly base salary (৳)').fill('12000.50');
 await page.getByRole('button',{name:'Save salary'}).click();
 await expect(page.getByText('Current base: ৳12000.50')).toBeVisible();
 await page.getByRole('button',{name:/Payroll preview/}).click();
 await page.getByLabel('Payroll month').fill('2026-12');
 await page.getByLabel('Additional earnings (৳)').fill('500.25');
 await page.getByLabel('Deductions (৳)').fill('100.75');
 await expect(page.getByText(/Estimated net ৳12400.00/)).toBeVisible();
 await page.getByLabel('Tax withholding (৳)').fill('200.00');
 await page.getByLabel('Statutory contribution (৳)').fill('50.00');
 await page.getByLabel('Advance recovery (৳)').fill('150.00');
 await expect(page.getByText(/Estimated net ৳12000.00/)).toBeVisible();
 await page.getByLabel('Advance recovery (৳)').fill('99999');
 await expect(page.getByRole('alert')).toContainText('কর্তন মোট আয়ের বেশি');
 await expect(page.getByText(/Estimated net/)).toHaveCount(0);
 expect(writes).toBe(1);
});
test('annual policy persists exact quota, unknown and negative balance',async({page})=>{
 let policy:any=null;let writes=0;const used={CASUAL:2,SICK:3,UNPAID:1,OTHER:0};
 await page.route('**/api/shops/**/hr/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/employees'))return route.fulfill({json:[base]});
  if(path.endsWith('/attendance'))return route.fulfill({json:[]});
  if(route.request().method()==='PUT'){
   const b=route.request().postDataJSON();expect(b.expectedRevision).toBe(0);
   expect(b.quotas).toEqual({CASUAL:10,SICK:1,UNPAID:null,OTHER:0});
   policy={...b,id:'policy-a',shopId:'shop-a',revision:1};writes++;return route.fulfill({json:policy});
  }
  return route.fulfill({json:{shopId:'shop-a',employeeId:'emp-a',year:2026,policy,balances:leaveBalance(2026,(policy?.quotas??null) as LeaveQuotas|null,used),pendingRequestCount:1,basis:'CALENDAR_DAYS',postingAllowed:false}});
 });
 await page.goto('/browser-tests/hr-payroll-fixture.html');
 await page.getByRole('button',{name:'Annual leave balance',exact:true}).click();
 await page.getByRole('combobox',{name:'Entitlement employee'}).selectOption('emp-a');
 await page.getByLabel('Entitlement year').fill('2026');
 await page.getByRole('button',{name:'Load balance'}).click();
 await page.getByLabel('CASUAL quota').fill('10');await page.getByLabel('SICK quota').fill('1');await page.getByLabel('OTHER quota').fill('0');
 await page.getByLabel('Entitlement change reason').fill('Annual quota');
 await page.getByRole('button',{name:'Save entitlement'}).click();
 await expect(page.getByText('বার্ষিক Leave entitlement সংরক্ষিত হয়েছে।')).toBeVisible();
 await expect(page.getByRole('row').filter({has:page.getByRole('rowheader',{name:'SICK',exact:true})})).toContainText('-2');
 expect(writes).toBe(1);
});
