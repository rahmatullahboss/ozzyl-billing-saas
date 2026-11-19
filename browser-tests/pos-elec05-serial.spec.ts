import {test,expect} from '@playwright/test';
const path='/browser-tests/pos-elec05-serial-harness.html';
const data={tracked:true,units:[
 {id:'a',serialNumber:'TV-IMEI-0001'},
 {id:'b',serialNumber:'TV-IMEI-0002'},
 {id:'c',serialNumber:'TV-IMEI-0003'}
]};
test.beforeEach(async({page})=>{
 await page.route('**/api/shops/*/warranty/serial-options?**',async route=>{
  await route.fulfill({status:200,contentType:'application/json',
    headers:{'cache-control':'private, no-store'},body:JSON.stringify(data)});
 });
});
test('serial exact-unit chooser Desktop: scanner input, checkbox, max quantity and removal',async({page})=>{
 await page.goto(path);
 const picker=page.getByTestId('serial-unit-selector');
 await expect(picker).toContainText('0/2 selected');
 await picker.getByLabel('Scan or type serial IMEI').fill('tv-imei-0001');
 await picker.getByRole('button',{name:'Add'}).click();
 await expect(page.getByTestId('selected-serials')).toHaveText('["TV-IMEI-0001"]');
 await picker.getByLabel('Scan or type serial IMEI').fill('TV-IMEI-0002');
 await picker.getByLabel('Scan or type serial IMEI').press('Enter');
 await expect(page.getByTestId('selected-serials')).toHaveText('["TV-IMEI-0001","TV-IMEI-0002"]');
 await expect(picker.getByRole('checkbox',{name:'TV-IMEI-0003'})).toBeDisabled();
 await picker.getByRole('checkbox',{name:'TV-IMEI-0001'}).uncheck();
 await expect(page.getByTestId('selected-serials')).toHaveText('["TV-IMEI-0002"]');
 await picker.getByLabel('Scan or type serial IMEI').fill('FOREIGN-IMEI-7777');
 await expect(picker).toContainText('does not belong to this shop');
 await expect(picker.getByRole('button',{name:'Add'})).toBeDisabled();
});
test('physical Carton / Box selling factors require exact IMEI count',async({page})=>{
  await page.goto(path);
  await page.getByLabel('Test quantity').fill('1');
  await page.getByLabel('Test factor').fill('2');
  const picker=page.getByTestId('serial-unit-selector');
  await expect(picker).toContainText('0/2 selected');
  await picker.getByRole('checkbox',{name:'TV-IMEI-0001'}).check();
  await picker.getByRole('checkbox',{name:'TV-IMEI-0002'}).check();
  await expect(picker.getByRole('checkbox',{name:'TV-IMEI-0003'})).toBeDisabled();
  await page.getByLabel('Test factor').fill('0');
  await expect(picker).toContainText('Exact physical piece count unavailable');
  await expect(picker.getByLabel('Scan or type serial IMEI')).toBeDisabled();
});
test('serial chooser Mobile 390px: available and handed-over invoice-specific serials',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto(path);
 const picker=page.getByTestId('serial-unit-selector');
 await expect(picker.getByRole('checkbox')).toHaveCount(3);
 await picker.getByRole('checkbox',{name:'TV-IMEI-0001'}).check();
 await expect(page.getByTestId('selected-serials')).toHaveText('["TV-IMEI-0001"]');
 await page.getByRole('button',{name:'Toggle state'}).click();
 await expect(page.getByTestId('selected-serials')).toHaveText('[]');
 await expect(picker).toContainText('Original invoice serials');
 const screen=await page.evaluate(()=>({width:document.documentElement.clientWidth,
    scroll:document.documentElement.scrollWidth}));
 expect(screen.scroll).toBeLessThanOrEqual(screen.width+1);
});
test('serial chooser rejects missing tenant rights and does not silently assume no tracking',async({page})=>{
 await page.unroute('**/api/shops/*/warranty/serial-options?**');
 await page.route('**/api/shops/*/warranty/serial-options?**',route=>
  route.fulfill({status:403,contentType:'application/json',body:JSON.stringify({code:'FORBIDDEN'})}));
 await page.goto(path);
 await expect(page.getByRole('alert')).toContainText('Serial inventory unavailable (403)');
 await expect(page.getByTestId('selected-serials')).toHaveText('[]');
});
