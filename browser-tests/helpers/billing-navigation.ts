import type {Page} from '@playwright/test';

/** The desktop checkout intentionally has no sidebar.
 * Navigate back to the regular app shell before using its module links.
 */
export async function exitBillingForNavigation(page:Page):Promise<void>{
  const back=page.locator('.app.billing-fullscreen .billing-back-button');
  if(await back.isVisible())await back.click();
}
