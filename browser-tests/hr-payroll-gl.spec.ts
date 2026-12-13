import {test,expect} from '@playwright/test';
test('review, explicit journal confirmation and verified readback',async({page})=>{
 let posted=false,calls=0;
 const base={shopId:'shop-a',payrollId:'pay-a',expenseId:'expense-a',paymentId:null,sourceKind:'EXPENSE_RECORDED',sourceId:'expense-a',effectiveDay:'2026-12-01',amountMinor:'100000',sourceDigest:'1'.repeat(64),blockers:[],glCertified:false,moneyMovement:false,lines:[{accountId:'salary',accountRevision:'1',accountCode:'SAL',accountName:'Salary expense',accountKind:'EXPENSE',side:'DEBIT',amountMinor:'100000'},{accountId:'payable',accountRevision:'2',accountCode:'PAY',accountName:'Salary payable',accountKind:'LIABILITY',side:'CREDIT',amountMinor:'100000'}]};
 const receipt={...base,status:'POSTED',journalId:'journal-a',receiptDigest:'3'.repeat(64)};
 await page.route('**/api/shops/**/hr/payroll/gl**',async route=>{
 const req=route.request();if(req.method()==='GET')return route.fulfill({json:posted?receipt:{...base,status:'READY',openingDate:'2026-01-01',reviewDigest:'2'.repeat(64)}});
 const b=req.postDataJSON();calls++;expect(b.reviewDigest).toBe('2'.repeat(64));expect(b.confirmedSourceAndOpeningOverlap).toBe(true);posted=true;
 return route.fulfill({json:{...receipt,requestId:b.requestId}});
 });
 await page.goto('/browser-tests/hr-payroll-gl-fixture.html');await page.getByRole('button',{name:'Review salary journal'}).click();await page.getByRole('button',{name:'Load GL review'}).click();
 await expect(page.getByText('Journal: READY',{exact:false})).toBeVisible();
 await page.getByLabel('GL review reason').fill('Reviewed exact source');
 await expect(page.getByRole('button',{name:'Post reviewed salary journal'})).toBeDisabled();
 await page.getByRole('checkbox',{name:/যাচাই করেছি/}).check();await page.getByRole('button',{name:'Post reviewed salary journal'}).click();
 await expect(page.getByText(/Verified journal receipt/)).toBeVisible();await expect(page.getByRole('status')).toContainText('Journal posting যাচাই');expect(calls).toBe(1);
});