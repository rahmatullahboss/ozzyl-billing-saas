import {test,expect} from '@playwright/test';
test('mobile pack inspection requires exact scan and owner confirmation, uncertain response retries same key',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const pack={id:'77b14561-e0b1-4cee-8240-5517494e37aa',kind:'CARTON',productId:'prd',expectedTransferId:'transfer',unitIds:['a','b','c','d']};
 let opened=false;const calls:any[]=[];
 await page.route('**/inventory-locations/quarantine/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   if(path.endsWith('/quarantined-packs'))return route.fulfill({json:{enabled:true,packs:opened?[]:[pack]}});
   if(path.endsWith('/open-quarantined-pack')){
    calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON()});
    if(calls.length===1)return route.fulfill({status:503,json:{code:'Unknown outcome'}});
    if(calls.length===2)return route.fulfill({json:{eventId:'event',rootId:pack.id,locationId:'quarantine',unitIds:['a','b'],stockChanged:false,moneyPosted:false}});
    opened=true;return route.fulfill({json:{eventId:'event',rootId:pack.id,locationId:'quarantine',unitIds:pack.unitIds,stockChanged:false,moneyPosted:false,replayed:true}});
   }return route.fulfill({status:404,json:{}});
 });
 await page.goto('/browser-tests/g16-quarantined-pack-harness.html');
 const button=page.getByRole('button',{name:'Confirm quarantine unpack'});
 await page.getByLabel('Quarantined pack').selectOption(pack.id);
 await page.getByLabel('Inspection evidence').fill('Every original unit physically checked');
 await page.getByRole('checkbox').check();await expect(button).toBeDisabled();
 await page.getByLabel('Pack ID').fill(pack.id);
 await page.getByRole('button',{name:'Find pack'}).click();
 await expect(page.getByLabel('Quarantined pack')).toHaveValue(pack.id);
 await page.getByRole('checkbox').check();await button.click();
 await expect(page.getByRole('alert')).toContainText('Unknown outcome');
 await page.getByRole('button',{name:'Retry same pack inspection'}).click();
 await expect(page.getByRole('alert')).toContainText('Inspection receipt not verified');
 await page.getByRole('button',{name:'Retry same pack inspection'}).click();
 await expect(page.getByRole('status')).toContainText('কোনো স্টক বা টাকা পরিবর্তন হয়নি');
 expect(calls).toHaveLength(3);expect(calls[0]).toEqual(calls[1]);expect(calls[1]).toEqual(calls[2]);
});