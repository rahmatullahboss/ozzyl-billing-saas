import {test,expect} from '@playwright/test';
const pack={id:'carton-123',serialNumber:'carton-123',packKind:'CARTON',memberIds:['unit-a','unit-b','unit-c','unit-d']};
test('intact carton selection expands every original member and rejects over-quantity on mobile',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.goto('/browser-tests/g16-sealed-transfer-harness.html');
 const select=page.getByRole('listbox');
 await select.selectOption('carton-123');
 await expect(page.getByLabel('Selected units')).toHaveText(JSON.stringify(pack.memberIds));
 await page.getByRole('button',{name:'Set 2'}).click();await select.selectOption('carton-123');
 await expect(page.getByRole('alert')).toContainText('exceeds operation quantity');
 await expect(page.getByLabel('Selected units')).toHaveText('[]');
});
test('exact pack scan expands members once and refuses damaged lane',async({page})=>{
 await page.route('**/serial-scan?*',r=>{
  const u=new URL(r.request().url());return r.fulfill({json:{transferId:'transfer',lineId:'line',revision:'2',lane:u.searchParams.get('lane'),units:[pack]}});
 });
 await page.goto('/browser-tests/g16-sealed-transfer-harness.html');
 const scan=page.getByLabel('Scan / IMEI / pack ID');
 await scan.fill(pack.id);await page.getByRole('button',{name:'Add exact serial'}).click();
 await expect(page.getByLabel('Selected units')).toHaveText(JSON.stringify(pack.memberIds));
 await page.getByRole('button',{name:'Quarantine'}).click();
 await expect(page.getByRole('option',{name:/CARTON/})).toHaveCount(0);
 await scan.fill(pack.id);await page.getByRole('button',{name:'Add exact serial'}).click();
 await expect(page.getByRole('alert')).toContainText('damaged packs require separate review');
 await expect(page.getByLabel('Selected units')).toHaveText('[]');
});