import {test, expect} from '@playwright/test';
import {createServer, type ViteDevServer} from 'vite';
import type {AddressInfo} from 'node:net';

let vite: ViteDevServer;
let base = '';
test.beforeAll(async ({},testInfo) => {
  if(testInfo.project.name!=='ri07-isolated')return;
  // Isolated component harness: neither production app.ts nor shared UI is edited.
  // Optional path only for scratch QA without a node_modules link; canonical repo needs none.
  const qaDeps = process.env.RI07_QA_NODE_MODULES;
  vite = await createServer({configFile: false, root: process.cwd(),
    resolve: qaDeps ? {alias: [
      {find: 'react-dom/client', replacement: qaDeps + '/react-dom/client.js'},
      {find: 'react/jsx-runtime', replacement: qaDeps + '/react/jsx-runtime.js'},
      {find: 'react/jsx-dev-runtime', replacement: qaDeps + '/react/jsx-dev-runtime.js'},
      {find: 'react', replacement: qaDeps + '/react/index.js'}
    ]} : undefined,
    server: {host: '127.0.0.1', port: 0, strictPort: false}});
  await vite.listen();
  const address = vite.httpServer?.address() as AddressInfo;
  base = `http://127.0.0.1:${address.port}`;
});
test.afterAll(async () => { await vite?.close(); });

test('RI07 390px consent UI defaults unchecked, responsive, no external send', async ({page}) => {
  test.skip(test.info().project.name!=='ri07-isolated',
    'Standalone component Vite harness uses ri07-consent-panel.config.ts');
  await page.setViewportSize({width: 390, height: 844});
  const external: string[] = [];
  page.on('request', request => {
    if (!request.url().startsWith(base)) external.push(request.url());
  });
  await page.goto(base + '/browser-tests/ri07-harness.html');
  await expect(page.getByRole('heading', {name: 'বিপণন বার্তার সম্মতি'})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'WhatsApp Business'})).toHaveCount(0);
  const toggles = page.getByRole('checkbox');
  await expect(toggles).toHaveCount(2);
  await expect(toggles.nth(0)).not.toBeChecked();
  await expect(toggles.nth(1)).not.toBeChecked();
  await expect(page.getByRole('button', {name: 'সম্মতি নথিভুক্ত'}).first()).toBeDisabled();
  const dimensions = await page.evaluate(() => ({
    pageWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth
  }));
  expect(dimensions.pageWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
  expect(dimensions.viewportWidth).toBe(390);
  await toggles.first().check();
  await expect(toggles.first()).toBeChecked();
  await page.getByRole('button', {name: 'সম্মতি নথিভুক্ত'}).first().click();
  await expect(page.getByText('সম্মতি সক্রিয়')).toBeVisible();
  await expect(toggles.first()).not.toBeChecked();
  await expect(toggles.last()).not.toBeChecked();
  await page.getByRole('button', {name: 'সম্মতি প্রত্যাহার'}).first().click();
  await expect(page.getByText('সম্মতি প্রত্যাহার করা হয়েছে')).toBeVisible();
  expect(external).toEqual([]);
  expect(await page.getByText('এই প্যানেল থেকে কোনো এসএমএস বা ইমেইল পাঠানো হয় না।', {
    exact: false
  }).count()).toBe(1);
});


test('RI07 English interface preserves the approved Bangla notice and explicit opt-in safety',async({page})=>{
  test.skip(test.info().project.name!=='ri07-isolated',
    'Standalone component harness uses ri07-consent-panel.config.ts');
  await page.setViewportSize({width:390,height:844});
  const external:string[]=[];
  page.on('request',request=>{if(!request.url().startsWith(base))external.push(request.url());});
  await page.goto(base+'/browser-tests/ri07-harness.html');
  await page.evaluate(()=>localStorage.setItem('ozzyl.billing.ui.language','en'));
  await page.reload();
  await expect(page.getByRole('heading',{name:'Marketing message consent'})).toBeVisible();
  await expect(page.getByRole('region',{name:'Customer marketing consent'})).toBeVisible();
  await expect(page.getByRole('heading',{name:'WhatsApp Business'})).toHaveCount(0);
  await expect(page.getByText('Approved Bangla consent notice (legal text is not translated)')).toHaveCount(2);
  await expect(page.getByText(/আমি এই দোকান থেকে/).first()).toBeVisible();
  const toggles=page.getByRole('checkbox');
  await expect(toggles).toHaveCount(2);
  await expect(toggles.first()).not.toBeChecked();
  await expect(toggles.last()).not.toBeChecked();
  const optIn=page.getByRole('button',{name:'Record consent'}).first();
  await expect(optIn).toBeDisabled();
  await toggles.first().check();
  await optIn.click();
  await expect(page.getByText('Consent active')).toBeVisible();
  await expect(toggles.first()).not.toBeChecked();
  await page.getByRole('button',{name:'Withdraw consent'}).first().click();
  await expect(page.getByText('Consent withdrawn')).toBeVisible();
  await expect(toggles.first()).not.toBeChecked();
  expect(external).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});

test('RI07 renders WhatsApp only when the consent API returns it', async ({page}) => {
  test.skip(test.info().project.name!=='ri07-isolated',
    'Standalone component harness uses ri07-consent-panel.config.ts');
  await page.setViewportSize({width:390,height:844});
  await page.goto(base+'/browser-tests/ri07-harness.html?includeWhatsApp=1');
  await expect(page.getByRole('heading',{name:'WhatsApp Business'})).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(3);
  await expect(page.getByText('অনুমোদিত বাংলা সম্মতি নোটিশ')).toHaveCount(3);
});
