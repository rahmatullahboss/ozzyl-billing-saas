import {test,expect} from '@playwright/test';
test('deduction review, expense link, partial bank payment and readback',async({page})=>{
 let link:any=null,writes=0;
 const snapshot=()=>({shopId:'shop-a',payrollId:'payroll-a',employeeId:'emp-a',period:'2026-12',grossMinor:1050000,netMinor:1000000,deductionsMinor:50000,link,canLink:!link,categories:[{id:'cat-a',name:'Salary',active:true}],candidates:[],candidatesTruncated:false,glCertified:false,glBlocker:'EXPENSE_GL_ACCOUNT_MAPPING_NOT_READY'});
 await page.route('**/api/shops/**/hr/payroll/expense**',async route=>{
  const r=route.request();if(r.method()==='GET')return route.fulfill({json:snapshot()});
  const b=r.postDataJSON();writes++;
  if(r.url().endsWith('/payment')){
   expect(b.expectedPaidMinor).toBe(0);expect(b.confirmedExternalPayment).toBe(true);expect(b.payment.amountMinor).toBe(300025);expect(b.payment.reference).toBe('BANK-1');
   link.payments=[{id:'payment-a',expenseId:'expense-a',...b.payment}];link.expense={...link.expense,paidMinor:300025,dueMinor:699975,paymentStatus:'PARTIAL'};
   return route.fulfill({json:{payrollId:'payroll-a',expenseId:'expense-a',paymentId:'payment-a',snapshot:snapshot()}});
  }
  expect(b.deductionTreatment).toBe('NON_PAYABLE_REDUCTION');expect(b.confirmedNoExistingExpense).toBe(true);
  link={expense:{id:'expense-a',title:'Salary — 2026-12',categoryId:'cat-a',spentOn:b.spentOn,amountMinor:1000000,paidMinor:0,dueMinor:1000000,status:'ACTIVE',paymentStatus:'UNPAID'},payments:[],audit:[],deductionTreatment:b.deductionTreatment,reviewReason:b.reviewReason};
  return route.fulfill({json:{payrollId:'payroll-a',expenseId:'expense-a',snapshot:snapshot()}});
 });
 await page.goto('/browser-tests/hr-payroll-expense-fixture.html');
 await page.getByRole('button',{name:'Salary expense & payment'}).click();
 await page.getByRole('combobox',{name:'Expense category'}).selectOption('cat-a');
 await page.getByLabel('Accounting review reason').fill('Verified absence reduction');
 await page.getByRole('checkbox',{name:/আগে এই বেতন/}).check();
 await expect(page.getByRole('button',{name:'Create salary expense'})).toBeDisabled();
 await page.getByRole('checkbox',{name:/সব কর্তন/}).check();
 await page.getByRole('checkbox',{name:/আগে এই বেতন/}).check();
 await page.getByRole('button',{name:'Create salary expense'}).click();
 await expect(page.getByText(/Payment: UNPAID/)).toBeVisible();
 await page.getByLabel('Payment amount (৳)').fill('3000.25');
 await page.getByLabel('Paid date').fill('2026-12-02');
 await page.getByRole('combobox',{name:'Payment method'}).selectOption('MANUAL_BANK');
 await page.getByLabel('Payment reference').fill('BANK-1');
 await page.getByRole('checkbox',{name:/নিশ্চিত করছি টাকা/}).check();
 await page.getByRole('button',{name:'Record salary payment'}).click();
 await expect(page.getByText(/Payment: PARTIAL/)).toContainText('Due ৳6999.75');
 await expect(page.getByText(/GL: Separate journal review/)).toBeVisible();expect(writes).toBe(2);
});