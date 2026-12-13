import {test,expect} from '@playwright/test';
test('review multiple drafts, approve exact saved rows, no duplicate writes',async({page})=>{
 let calls=0;
 const rows:any[]=['Alpha','Beta'].map((employeeName,i)=>({employeeId:'emp-'+i,employeeName,employeeStatus:'active',joinDate:'2026-01-01',currentBaseMinor:100000*(i+1),effectiveBaseMinor:i===0?155000:null,salaryEffectiveMonth:i===0?'2026-10':null,record:null}));
 await page.route('**/api/shops/**/hr/payroll/**',async route=>{
 const req=route.request();if(req.method()==='GET')return route.fulfill({json:{shopId:'shop-a',period:'2026-12',rows,nextEmployeeId:null}});
 const v=req.postDataJSON();calls++;expect(v.items).toHaveLength(2);
 const records=v.items.map((item:any)=>{
 const row=rows.find(r=>r.employeeId===item.employeeId);expect(item.expectedRevision).toBe(row.record?.revision??0);
 const a=v.mode==='APPROVE'?row.record:item;const base=a.baseSalaryMinor,earnings=a.additionalEarningsMinor,deductions=a.deductionsMinor;expect(base).toBe(item.employeeId==='emp-0'?155000:200000);
 row.record={...item,id:item.employeeId+'-'+calls,shopId:'shop-a',revision:item.expectedRevision+1,status:v.mode==='APPROVE'?'APPROVED':'DRAFT',baseSalaryMinor:base,additionalEarningsMinor:earnings,deductionsMinor:deductions,grossMinor:base+earnings,netMinor:base+earnings-deductions};
 return row.record;
 });return route.fulfill({json:{shopId:'shop-a',period:v.period,mode:v.mode,records}});
 });
 await page.goto('/browser-tests/hr-payroll-batch-fixture.html');
 await page.getByRole('button',{name:'Bulk payroll',exact:true}).click();
 await page.getByLabel('Bulk payroll month').fill('2026-12');
 await page.getByRole('button',{name:'Load payroll month'}).click();
 await page.getByRole('checkbox',{name:'Select Alpha'}).check();await page.getByRole('checkbox',{name:'Select Beta'}).check();
 await page.getByLabel('Batch review reason').fill('Reviewed monthly salaries');
 await expect(page.getByRole('button',{name:'Review batch'})).toBeDisabled();
 await page.getByRole('button',{name:'Use effective (2026-10)',exact:true}).click();await expect(page.getByLabel('Alpha base')).toHaveValue('1550.00');await page.getByRole('button',{name:'Use current',exact:true}).nth(1).click();
 await page.getByLabel('Alpha earnings').fill('50.25');
 await page.getByRole('button',{name:'Review batch'}).click();await page.getByRole('button',{name:'Confirm batch'}).click();
 await expect(page.getByRole('status')).toContainText('2 জন কর্মীর Payroll Draft');
 await page.getByLabel('Approve saved drafts').check();await page.getByRole('button',{name:'Select all drafts on this page'}).click();
 await page.getByLabel('Batch review reason').fill('Owner checked draft totals');
 await page.getByRole('button',{name:'Review batch'}).click();await page.getByRole('button',{name:'Confirm batch'}).click();
 await expect(page.getByRole('status')).toContainText('অনুমোদিত ও লক');
 await expect(page.getByRole('checkbox',{name:'Select Alpha'})).toBeDisabled();expect(calls).toBe(2);
});