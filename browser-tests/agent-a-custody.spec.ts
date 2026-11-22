import {test,expect} from '@playwright/test';
test.beforeEach(async({page})=>{await page.setViewportSize({width:390,height:844});await page.addInitScript(()=>localStorage.setItem('ozzyl.billing.ui.language','en'));});
test('sealed shortage requires actual root and present serial scan; frozen replay',async({page})=>{
 const id='18d0147d-0bab-44ee-8b6a-e325914c2af3',calls:any[]=[];
 await page.route('**/inventory-transfers/transfer/receipts',async route=>{
  calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON()});
  if(calls.length===1)return route.fulfill({status:503,json:{code:'Unknown outcome'}});
  return route.fulfill({json:{transferId:'transfer',revision:5,status:'RECEIVED',replayed:true}});
 });
 await page.goto('/browser-tests/agent-a-custody-harness.html?shortage');
 await page.getByLabel('Original pack').selectOption(id);
 await page.getByLabel('Scan physical pack ID').fill(id);
 await page.getByLabel('Member condition 1').selectOption('QUARANTINE');
 await page.getByLabel('Member condition 2').selectOption('LOSS');
 await page.getByLabel('Scan present serial 1').fill('WRONG');
 await page.getByLabel('Quarantine location').selectOption('quarantine');
 await page.getByLabel('Damage and shortage evidence').fill('Broken outer seal witnessed only one present member');
 const confirm=page.getByLabel('I verified the physical pack and every present/missing member');
 await confirm.check();const button=page.getByRole('button',{name:'Confirm shortage'});await expect(button).toBeDisabled();
 await page.getByLabel('Scan present serial 1').fill('SERIAL-A');
 await confirm.check();await button.click();await expect(page.getByRole('alert')).toContainText('Unknown outcome');
 await expect(page.getByLabel('Scan present serial 1')).toBeDisabled();
 await page.getByRole('button',{name:'Retry identical receipt'}).click();await expect(page.getByRole('status')).toContainText('Shortage recorded');
 expect(calls).toHaveLength(2);expect(calls[0]).toEqual(calls[1]);
 expect(calls[0].body).toMatchObject({damagedShortageRootIds:[id],lines:[{lineId:'line',acceptedBase:0,quarantinedBase:1,quarantinedSerialIds:['unit-a'],lostBase:1,lostSerialIds:['unit-b'],returnedBase:0}]});
});
test('nonstock salvage inspection/rejection never claims saleable stock and uncertain receipt retries',async({page})=>{
 let status='HELD';const calls:any[]=[];
 await page.route('**/nonstock-serials**',async route=>{
  if(route.request().method()==='GET')return route.fulfill({json:{enabled:true,salvageInspectionEnabled:true,units:[{id:'unit',serialNumber:'SERIAL-A',originalReturnEventId:'return-origin',physicalStatus:status,verifiedLocationId:'quarantine',...(status==='SALVAGE_PENDING'?{salvageInspectionEventId:'inspection',salvageInspectionReference:'INSPECT-001',salvageInspectionEvidence:'Functional test passed at inspection'}:{})}]}});
  const body=route.request().postDataJSON();calls.push({key:route.request().headers()['idempotency-key'],body});
  if(calls.length===1)return route.fulfill({status:503,json:{code:'Unknown outcome'}});
  if(calls.length===2)return route.fulfill({json:{eventId:'wrong',unitId:body.unitId,originalReturnEventId:'wrong',locationId:'quarantine',action:body.action,globalStockChanged:false,moneyChanged:false}});
  status=body.action==='SALVAGE_INSPECT'?'SALVAGE_PENDING':'SALVAGE_REJECTED';
  return route.fulfill({json:{eventId:'event',unitId:body.unitId,originalReturnEventId:body.originalReturnEventId,locationId:'quarantine',action:body.action,globalStockChanged:false,moneyChanged:false}});
 });
 await page.goto('/browser-tests/agent-a-custody-harness.html');
 await page.getByLabel('Returned item').selectOption('unit');await page.getByLabel('Next action').selectOption('SALVAGE_INSPECT');
 await page.getByLabel('Evidence reference').fill('INSPECT-001');await page.getByLabel('Inspection evidence').fill('Functional test passed at inspection');
 await page.getByRole('checkbox').check();const button=page.getByRole('button',{name:'Record salvage inspection'});await expect(button).toBeDisabled();
 await page.getByLabel('Serial / IMEI').fill('SERIAL-A');await page.getByRole('checkbox').check();await button.click();
 await expect(page.getByRole('alert')).toContainText('Unknown outcome');
 await page.getByRole('button',{name:'Retry same request'}).click();await expect(page.getByRole('alert')).toContainText('Unverified disposition receipt');
 await page.getByRole('button',{name:'Retry same request'}).click();await expect(page.getByText('Stock and cost recovery remain pending.',{exact:false})).toBeVisible();
 await expect(page.getByRole('button',{name:'Confirm disposal'})).toHaveCount(0);
 await page.getByLabel('Evidence reference').fill('REINSPECT-001');await page.getByLabel('Inspection evidence').fill('Repeat functional test revealed actual defect');
 await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Reject salvage after reinspection'}).click();
 await expect(page.getByRole('button',{name:'Confirm disposal'})).toBeVisible();
 expect(calls).toHaveLength(4);expect(calls[0]).toEqual(calls[1]);expect(calls[1]).toEqual(calls[2]);expect(calls[3].body.action).toBe('SALVAGE_REJECT');
});

test('physically opening a returned nonstock pack requires every exact serial and original receipt',async({page})=>{
 const root='18d0147d-0bab-44ee-8b6a-e325914c2af3',members=[{unitId:'unit-a',serialNumber:'SERIAL-A',originalReturnEventId:'return-a'},{unitId:'unit-b',serialNumber:'SERIAL-B',originalReturnEventId:'return-b'}];const calls:any[]=[];
 await page.route('**/nonstock-packs**',async route=>{
  if(route.request().method()==='GET')return route.fulfill({json:{enabled:true,pack:new URL(route.request().url()).searchParams.has('rootId')?{id:root,kind:'BOX',factor:2,members}:null}});
  calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON()});
  if(calls.length===1)return route.fulfill({status:503,json:{code:'Unknown outcome'}});
  if(calls.length===2)return route.fulfill({json:{eventId:'event',rootId:root,locationId:'quarantine',unitIds:['unit-a'],moneyPosted:false,stockChanged:false}});
  return route.fulfill({json:{eventId:'event',rootId:root,locationId:'quarantine',unitIds:['unit-a','unit-b'],moneyPosted:false,stockChanged:false,replayed:true}});
 });
 await page.goto('/browser-tests/agent-a-custody-harness.html?opening');
 await page.getByLabel('Physical pack ID').fill(root);
 await page.getByRole('button',{name:'Find original pack'}).click();
 await page.getByLabel(/Scan witnessed serial 1/).fill('SERIAL-A');
 await page.getByLabel(/Scan witnessed serial 2/).fill('WRONG');
 await page.getByLabel('Opening evidence').fill('Physically opened original box, inspected every member');
 const confirm=page.getByLabel('I opened the original pack and witnessed every member');const button=page.getByRole('button',{name:'Confirm pack opening'});
 await confirm.check();await expect(button).toBeDisabled();
 await page.getByLabel(/Scan witnessed serial 2/).fill('SERIAL-B');await confirm.check();await button.click();
 await expect(page.getByRole('alert')).toContainText('Unknown outcome');await expect(page.getByLabel(/Scan witnessed serial 1/)).toBeDisabled();
 await page.getByRole('button',{name:'Retry same opening'}).click();await expect(page.getByRole('alert')).toContainText('Unverified opening receipt');
 await page.getByRole('button',{name:'Retry same opening'}).click();await expect(page.getByRole('status')).toContainText('Members remain nonstock; stock and money unchanged.');
 expect(calls).toHaveLength(3);expect(calls[0]).toEqual(calls[1]);expect(calls[1]).toEqual(calls[2]);expect(calls[0].body).toMatchObject({rootId:root,members});
});

test('verified salvage restores one original serial and historical cost with frozen retry',async({page})=>{
 let restored=false;const calls:any[]=[];
 await page.route('**/nonstock-serials**',async route=>{
  if(route.request().method()==='GET')return route.fulfill({json:{enabled:true,salvageInspectionEnabled:true,salvageRestoreEnabled:true,units:restored?[]:[{id:'unit',serialNumber:'SERIAL-A',originalReturnEventId:'return-origin',physicalStatus:'SALVAGE_PENDING',verifiedLocationId:'quarantine',salvageDestinationId:'shelf',salvageDestinationName:'Original shelf'}]}});
  const body=route.request().postDataJSON();calls.push({key:route.request().headers()['idempotency-key'],body,path:new URL(route.request().url()).pathname});
  if(calls.length===1)return route.fulfill({status:503,json:{code:'Unknown outcome'}});
  const receipt={eventId:'event',unitId:'unit',originalReturnEventId:'return-origin',locationId:'quarantine',destinationLocationId:'shelf',stockMovementId:'movement',action:'SALVAGE_RESTORE',globalStockChanged:true,moneyChanged:false,restoredBase:1,recoveredCogsMinor:'100'};
  if(calls.length===2)return route.fulfill({json:{...receipt,destinationLocationId:'wrong'}});
  restored=true;return route.fulfill({json:{...receipt,replayed:true}});
 });
 await page.goto('/browser-tests/agent-a-custody-harness.html');
 await page.getByLabel('Returned item').selectOption('unit');await page.getByLabel('Salvage decision').selectOption('SALVAGE_RESTORE');
 await page.getByLabel('Evidence reference').fill('RESTORE-001');await page.getByLabel('Inspection evidence').fill('Physically moved inspected member to original shelf');
 await page.getByLabel('Serial / IMEI').fill('WRONG');await page.getByRole('checkbox').check();
 const button=page.getByRole('button',{name:'Restore inspected item to original shelf'});await expect(button).toBeDisabled();
 await page.getByLabel('Serial / IMEI').fill('SERIAL-A');await page.getByRole('checkbox').check();await button.click();
 await expect(page.getByRole('alert')).toContainText('Unknown outcome');await expect(page.getByLabel('Serial / IMEI')).toBeDisabled();
 await page.getByRole('button',{name:'Retry same request'}).click();await expect(page.getByRole('alert')).toContainText('Unverified disposition receipt');
 await page.getByRole('button',{name:'Retry same request'}).click();await expect(page.getByRole('status')).toContainText('1 PCS restored to original saleable shelf. Historical cost (minor units): 100. No new payment or credit.');
 expect(calls).toHaveLength(3);expect(calls[0]).toEqual(calls[1]);expect(calls[1]).toEqual(calls[2]);expect(calls[0].path.endsWith('/restore')).toBe(true);expect(calls[0].body).not.toHaveProperty('action');expect(calls[0].body.destinationLocationId).toBe('shelf');
});
