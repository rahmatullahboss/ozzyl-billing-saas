import {test,expect} from '@playwright/test';
test('immediate retail owner sees only method correction with original source',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.route('**/api/shops/qa-shop/bills/qa-invoice/cash-correction-sources',r=>r.fulfill({json:{
  available:true,historyComplete:true,unallocatedRefundMinor:'0',history:[],
  sources:[{paymentId:'00000000-0000-4000-8000-000000000001',method:'CASH',
   collectedBranchId:'00000000-0000-4000-8000-000000000002',
   receivedAt:'2026-11-24T03:00:00Z',remainingMinor:'200'}]
 }}));
 await page.route('**/api/shops/qa-shop/orders/qa-invoice/payment-correction-review',r=>r.fulfill({json:{reviews:[]}}));
 await page.route('**/api/shops/qa-shop/cash-shifts',r=>r.fulfill({json:{shifts:[]}}));
 await page.goto('/browser-tests/agent3-retail-correction-harness.html');
 const toggle=page.getByText('Correct original retail payment method',{exact:true});
 await expect(toggle).toBeVisible();await toggle.click();
 await expect(page.getByLabel('Correction kind')).toHaveValue('METHOD');
 await expect(page.locator('select[aria-label="Correction kind"] option[value="AMOUNT"]')).toHaveCount(0);
 await expect(page.getByLabel('Correction original payment').locator('option')).toHaveCount(2);
 await expect(page.getByText('Equal-value CASH/manual method correction only.',{exact:false})).toBeVisible();
});
test('retail correction remains hidden without admitted/verified source',async({page})=>{
 await page.route('**/api/shops/qa-shop/bills/qa-invoice/cash-correction-sources',r=>r.fulfill({json:{
  available:false,historyComplete:false,unallocatedRefundMinor:'0',sources:[],history:[]
 }}));
 await page.goto('/browser-tests/agent3-retail-correction-harness.html');
 await expect(page.locator('details.retail-immediate-payment-correction')).toHaveCount(0);
});