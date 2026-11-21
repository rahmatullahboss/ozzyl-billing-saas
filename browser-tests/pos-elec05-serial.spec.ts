import {test,expect} from '@playwright/test';
const path='/browser-tests/pos-elec05-serial-harness.html';
const data={tracked:true,units:[
 {id:'a',serialNumber:'TV-IMEI-0001'},
 {id:'b',serialNumber:'TV-IMEI-0002'},
 {id:'c',serialNumber:'TV-IMEI-0003'}
]};
test.beforeEach(async({page})=>{
 await page.route('**/api/shops/*/warranty/serial-options?**',async route=>{
  const scan=new URL(route.request().url()).searchParams.get('serialNumber');
  const units=scan?(scan.toUpperCase()==='TV-IMEI-9999'?[{id:'z',serialNumber:'TV-IMEI-9999'}]:[]):data.units;
  await route.fulfill({status:200,contentType:'application/json',
    headers:{'cache-control':'private, no-store'},body:JSON.stringify({...data,units})});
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
 await picker.getByRole('button',{name:'Add'}).click();
 await expect(picker).toContainText('does not belong to this shop');
 await expect(page.getByTestId('selected-serials')).toHaveText('["TV-IMEI-0002"]');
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

test('exact scan outside visible first page selects once and stays removable after refresh',async({page})=>{
 await page.goto(path);
 const picker=page.getByTestId('serial-unit-selector');
 await expect(picker.getByRole('checkbox')).toHaveCount(3);
 const input=picker.getByLabel('Scan or type serial IMEI');
 await input.fill('tv-imei-9999');await input.press('Enter');
 await expect(page.getByTestId('selected-serials')).toHaveText('["TV-IMEI-9999"]');
 await expect(picker.getByRole('checkbox',{name:'TV-IMEI-9999'})).toBeChecked();
 await input.fill('TV-IMEI-9999');await expect(picker.getByRole('button',{name:'Add'})).toBeDisabled();
 await picker.getByRole('button',{name:'Refresh'}).click();
 await expect(picker).toContainText('Selected · not in current list');
 await picker.getByRole('button',{name:'Remove'}).click();
 await expect(page.getByTestId('selected-serials')).toHaveText('[]');
});
test('old location/state response cannot select serial after scope switch',async({page})=>{
 let releaseScan:()=>void=()=>{};
 const gate=new Promise<void>(resolve=>{releaseScan=resolve;});
 let started:()=>void=()=>{};const sent=new Promise<void>(resolve=>{started=resolve;});
 await page.route('**/api/shops/*/warranty/serial-options?**',async route=>{
   const url=new URL(route.request().url());
   if(url.searchParams.has('serialNumber')){started();await gate;await route.fulfill({json:{tracked:true,units:[{id:'z',serialNumber:'TV-IMEI-9999'}]}});}
   else await route.fulfill({json:data});
 });
 await page.goto(path);
 const picker=page.getByTestId('serial-unit-selector');
 await expect(picker.getByRole('checkbox')).toHaveCount(3);
 await picker.getByLabel('Scan or type serial IMEI').fill('TV-IMEI-9999');
 await picker.getByRole('button',{name:'Add'}).click();await sent;
 await page.getByRole('button',{name:'Toggle state'}).click();
 await expect(picker).toContainText('Original invoice serials');releaseScan();
 await expect(page.getByTestId('selected-serials')).toHaveText('[]');
 await expect(picker.getByRole('checkbox',{name:'TV-IMEI-9999'})).toHaveCount(0);
});

test('mobile sealed pack scanner counts whole packs and delivered picker uses original invoice',async({page})=>{
 const packA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',packB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 await page.route('**/api/shops/*/products/*/physical-packs/sale-options?**',async route=>{
  const q=new URL(route.request().url()).searchParams;
  const scan=q.get('serialNumber');
  if(q.get('state')==='DELIVERED'){expect(q.get('invoiceLineId')).toBe('33333333-3333-4333-8333-333333333333');await route.fulfill({json:{tracked:true,units:[{id:packB,serialNumber:packB}]}});return;}
  expect(q.get('locationId')).toBe('44444444-4444-4444-8444-444444444444');expect(q.get('sellingUnitId')).toBe('55555555-5555-4555-8555-555555555555');
  await route.fulfill({json:{tracked:true,units:scan?(scan===packB?[{id:packB,serialNumber:packB}]:[]):[{id:packA,serialNumber:packA}]}});
 });
 await page.setViewportSize({width:390,height:844});await page.goto(path);
 await page.getByLabel('Test quantity').fill('1');await page.getByLabel('Test factor').fill('4');
 await page.getByRole('button',{name:'Toggle physical pack'}).click();const picker=page.getByTestId('serial-unit-selector');
 await expect(picker).toContainText('0/1 selected');await picker.getByLabel('Scan physical pack ID').fill(packB);await picker.getByLabel('Scan physical pack ID').press('Enter');
 await expect(page.getByTestId('selected-serials')).toHaveText(JSON.stringify([packB]));await expect(picker.getByRole('checkbox',{name:packA})).toBeDisabled();
 await page.getByRole('button',{name:'Toggle state'}).click();await expect(page.getByTestId('selected-serials')).toHaveText('[]');await expect(picker).toContainText('Original invoice packs');
 await picker.getByRole('checkbox',{name:packB}).check();await expect(page.getByTestId('selected-serials')).toHaveText(JSON.stringify([packB]));
 const width=await page.evaluate(()=>({viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));expect(width.scroll).toBeLessThanOrEqual(width.viewport+1);
});
