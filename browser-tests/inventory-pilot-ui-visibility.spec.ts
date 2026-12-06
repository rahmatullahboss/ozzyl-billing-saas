import {test,expect} from '@playwright/test';
import {createDisposableOwnerBrowserSession}
  from './helpers/disposable-owner-session.js';
import {exitBillingForNavigation} from './helpers/billing-navigation.js';

test('G08 compiled UI never exposes controls without authenticated per-shop availability',async({page})=>{
  const {shopId}=await createDisposableOwnerBrowserSession(page,'Pilot UI Owner');
  const route='**/api/shops/'+shopId+'/inventory/pilot-modules';
  // An authenticated Owner can still be deliberately outside the pilot.
  // A compiled Vite flag alone must not expose the creation control.
  await page.route(route,async mocked=>mocked.fulfill({
    status:200,contentType:'application/json',
    headers:{'cache-control':'private, no-store'},
    body:JSON.stringify({g07:false,g08:false})
  }));
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
  const variant=page.getByRole('button',{
    name:/Size \/ Color Variants তৈরি করুন|সাইজ \/ রঙের ভ্যারিয়েন্ট/
  });
  await expect(variant).toHaveCount(0);
  await page.unroute(route);
  // Same Owner shop, same compiled bundle: real per-shop API readback
  // immediately restores visibility without a second application version.
  await page.reload();
  await exitBillingForNavigation(page);
  await page.getByRole('button',{name:'পণ্য তালিকা'}).click();
  await expect(variant).toBeVisible();
});
