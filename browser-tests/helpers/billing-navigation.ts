import type {Page} from '@playwright/test';

/** The desktop checkout intentionally has no sidebar.
 * Wait for the authenticated shell before navigating, including after login.
 */
export async function exitBillingForNavigation(page:Page):Promise<void>{
  await page.locator('.app').waitFor({state:'visible',timeout:10000});
  const back=page.locator('.app.billing-fullscreen .billing-back-button');
  if(await back.isVisible())await back.click();
}
