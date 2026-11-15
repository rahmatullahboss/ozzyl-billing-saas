import {test,expect} from '@playwright/test';
import {createServer,type ViteDevServer} from 'vite';
import type {AddressInfo} from 'node:net';

let vite:ViteDevServer;
let base='';
test.beforeAll(async()=>{
  // No real merchant session, production DB, checkout API, or external hardware.
  vite=await createServer({configFile:false,root:process.cwd(),
    server:{host:'127.0.0.1',port:0,strictPort:false}});
  await vite.listen();
  base='http://127.0.0.1:'+((vite.httpServer!.address()) as AddressInfo).port;
});
test.afterAll(async()=>{await vite?.close();});

test('MUS-02B: manual box selection fails closed until authoritative quote, desktop and mobile',async({page})=>{
  await page.goto(base+'/browser-tests/mus02b-harness.html');
  await expect(page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'})).toBeVisible();
  const unit=page.getByLabel('Selling unit',{exact:true});
  await expect(unit).toBeVisible();
  await unit.selectOption('unit-box');
  await expect(page.getByText('Authoritative unit quote pending')).toBeVisible();
  await expect(page.locator('.pos-checkout-button')).toBeDisabled();
  await expect(page.getByLabel('Selling unit price tier')).toHaveCount(0);
  await page.getByTestId('qa-quote').click();
  await expect(page.locator('.pos-checkout-button')).toBeEnabled();
  await expect(page.getByLabel('দাম').first()).toHaveValue('149.99');
  await expect(page.locator('.pos-selling-unit-stock')).toContainText('1 Box = 12 base');
  await page.getByLabel('পরিমাণ',{exact:true}).first().fill('2');
  await expect(unit).toHaveValue('unit-box');
  await expect(page.locator('.pos-checkout-button')).toBeDisabled();
  await page.getByTestId('qa-quote').click();
  await expect(page.locator('.pos-checkout-button')).toBeEnabled();
  await expect(page.locator('.pos-line-total').first()).toContainText('৳299.98');
  await page.setViewportSize({width:390,height:844});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.getByTestId('qa-dark').click();
  const palette=await unit.evaluate(node=>{
    const style=getComputedStyle(node);
    return {background:style.backgroundColor,color:style.color};
  });
  expect(palette.color).not.toBe(palette.background);
  await page.screenshot({path:'test-results/mus02b-mobile-dark.png',fullPage:true});
});

test('MUS-02B: HID-style scanner and historical receipt/Code128+QR unit label',async({page})=>{
  await page.goto(base+'/browser-tests/mus02b-harness.html');
  await expect(page.getByTestId('qa-label-preview')).toContainText('O654321');
  await expect(page.getByTestId('qa-label-preview')).toContainText('Tk 149.99');
  await page.getByLabel('Label symbol').selectOption('QR');
  await expect(page.getByTestId('qa-label-preview').locator('svg')).toBeVisible();
  await page.getByLabel('Unit label').selectOption('unit-piece');
  await expect(page.getByTestId('qa-label-preview')).toContainText('O123456');
  await expect(page.getByTestId('qa-label-preview')).toContainText('Tk 15.00');
  const receipt=page.getByTestId('qa-receipt');
  await expect(receipt).toContainText('1 Box');
  await expect(receipt).toContainText('৳149.99');
  await page.getByRole('heading',{name:'নতুন বিল তৈরি করুন'}).click();
  await page.keyboard.type('O654321',{delay:12});
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('qa-scanned')).toHaveText('O654321');
  await receipt.screenshot({path:'test-results/mus02b-invoice-snapshot.png'});
});
