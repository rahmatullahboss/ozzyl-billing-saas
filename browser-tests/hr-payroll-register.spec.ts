import {test,expect} from '@playwright/test';
test('draft, exact approval readback and isolated print statement',async({page})=>{
 let row:any=null,writes=0;
 await page.route('**/api/shops/**/hr/payroll**',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(request.method()==='GET')return route.fulfill({json:{shopId:'shop-a',employeeId:'emp-a',period:'2026-12',record:row,canReopen:row?.status==='APPROVED'}});
  const v=request.postDataJSON(),approve=url.pathname.endsWith('/approve');
  expect(v.expectedRevision).toBe(row?.revision??0);
  if(approve){expect(Object.keys(v).sort()).toEqual(['employeeId','expectedRevision','period','reason','requestId'].sort());}
  const correction=url.pathname.endsWith('/correction');const amounts=approve||correction?row:v;
   if(correction){expect(v.approvedId).toBe(row.id);expect(v.confirmedUnlinked).toBe(true);}
  row={...v,id:'row-'+(++writes),shopId:'shop-a',revision:v.expectedRevision+1,status:approve?'APPROVED':'DRAFT',employeeName:'Synthetic employee',baseSalaryMinor:amounts.baseSalaryMinor,additionalEarningsMinor:amounts.additionalEarningsMinor,deductionsMinor:amounts.deductionsMinor,grossMinor:amounts.baseSalaryMinor+amounts.additionalEarningsMinor,netMinor:amounts.baseSalaryMinor+amounts.additionalEarningsMinor-amounts.deductionsMinor,createdAt:'2026-12-13T00:00:00Z',actorId:'owner-a',correctsId:correction?v.approvedId:null,paid:false,postingAllowed:false};
  return route.fulfill({json:row});
 });
 await page.goto('/browser-tests/hr-payroll-register-fixture.html');
 await page.getByRole('button',{name:'Monthly payroll register',exact:true}).click();
 await page.getByRole('combobox',{name:'Payroll employee'}).selectOption('emp-a');
 await page.getByLabel('Payroll register month').fill('2026-12');
 await page.getByRole('button',{name:'Load payroll'}).click();
 await page.getByRole('button',{name:'Use current base as suggestion'}).click();
 await page.getByLabel('Monthly earnings (৳)').fill('500.25');
 await page.getByLabel('Monthly deductions (৳)').fill('100.25');
 await page.getByLabel('Payroll review reason').fill('Reviewed monthly amounts');
 await page.getByRole('button',{name:'Save payroll draft'}).click();
 await expect(page.getByText('Status: DRAFT · Revision 1')).toBeVisible();
 await page.getByLabel('Payroll review reason').fill('Final review');
 await page.getByLabel('Monthly earnings (৳)').fill('501');
 await expect(page.getByRole('button',{name:'Approve and lock'})).toBeDisabled();
 await page.getByLabel('Monthly earnings (৳)').fill('500.25');
 await page.getByRole('button',{name:'Approve and lock'}).click();
 await page.getByRole('button',{name:'Confirm approval'}).click();
 await expect(page.getByText('Status: APPROVED · Revision 2')).toBeVisible();
 await expect(page.getByLabel('Reviewed base salary (৳)')).toBeDisabled();
 const [popup]=await Promise.all([page.waitForEvent('popup'),page.getByRole('button',{name:'Print approved statement'}).click()]);
 await expect(popup.getByRole('heading',{name:'Approved Payroll Statement'})).toBeVisible();
 await expect(popup.getByText('Synthetic shop',{exact:true})).toBeVisible();
 await expect(popup.getByText('BDT 10400.00',{exact:true})).toBeVisible();
 await expect(popup.getByText(/This statement does not certify payment/)).toBeVisible();
 expect(writes).toBe(2);
 await popup.close();await page.getByRole('button',{name:'Correct unlinked payroll'}).click();
 await page.getByLabel('Correction reason').fill('Correct reviewed salary');await page.getByRole('button',{name:'Confirm payroll correction'}).click();
 await expect(page.getByText('Status: DRAFT · Revision 3')).toBeVisible();await expect(page.getByLabel('Reviewed base salary (৳)')).toBeEnabled();expect(writes).toBe(3);
});