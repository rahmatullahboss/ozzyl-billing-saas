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
test('mobile mixed inspection needs every physical witness, release destination and frozen replay',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const pack={id:'77b14561-e0b1-4cee-8240-5517494e37aa',kind:'BOX',productId:'prd',expectedTransferId:'transfer',unitIds:['a','b'],members:[{unitId:'a',serialNumber:'SERIAL-A'},{unitId:'b',serialNumber:'SERIAL-B'}]};
 let opened=false;const calls:any[]=[];
 await page.route('**/inventory-locations/quarantine/**',async route=>{
  const url=new URL(route.request().url());
  if(url.pathname.endsWith('/quarantined-packs'))return route.fulfill({json:{enabled:true,classificationAvailable:true,packs:opened?[]:[url.searchParams.has('rootId')?pack:{...pack,members:undefined}]}});
  if(url.pathname.endsWith('/classify-quarantined-pack')){
   calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON()});
   if(calls.length===1)return route.fulfill({status:503,json:{code:'Unknown outcome'}});
   opened=true;return route.fulfill({json:{eventId:'event',rootId:pack.id,locationId:'quarantine',unitIds:pack.unitIds,globalStockChanged:false,moneyPosted:false,releasedBase:1,heldBase:1,results:[{unitId:'a',disposition:'RELEASE',eventId:'release'},{unitId:'b',disposition:'HOLD'}],replayed:true}});
  }return route.fulfill({status:404,json:{}});
 });
 await page.goto('/browser-tests/g16-quarantined-pack-harness.html');
 await page.getByLabel('Pack ID').fill(pack.id);
 await page.getByRole('button',{name:'Find pack'}).click();
 await page.getByLabel(/প্রতিটি সদস্যের অবস্থা যাচাই|Inspect each member/).check();
 await page.getByLabel(/যাচাইকৃত সিরিয়াল 1|Witnessed serial 1/).fill('SERIAL-A');
 await page.getByLabel(/যাচাইকৃত সিরিয়াল 2|Witnessed serial 2/).fill('WRONG');
 await page.getByLabel(/সদস্যের সিদ্ধান্ত 1|Member disposition 1/).selectOption('RELEASE');
 await page.getByLabel(/সদস্যের সিদ্ধান্ত 2|Member disposition 2/).selectOption('HOLD');
 await page.getByLabel('Inspection evidence').fill('Every original physical member independently inspected');
 const confirm=page.getByLabel('পুরো প্যাক ও প্রতিটি পণ্য সরাসরি পরীক্ষা করেছি');
 const button=page.getByRole('button',{name:/পরীক্ষা ও ছাড় নিশ্চিত করুন|Confirm inspection and release/});
 await confirm.check();await expect(button).toBeDisabled();
 await page.getByLabel(/যাচাইকৃত সিরিয়াল 2|Witnessed serial 2/).fill('SERIAL-B');
 await confirm.check();await expect(button).toBeDisabled();
 await page.getByLabel(/ছাড়ের গন্তব্য|Release destination/).selectOption('shelf');
 await confirm.check();await expect(button).toBeEnabled();
 await button.click();await expect(page.getByRole('alert')).toContainText('Unknown outcome');
 await expect(page.getByLabel(/যাচাইকৃত সিরিয়াল 2|Witnessed serial 2/)).toBeDisabled();
 await page.getByRole('button',{name:'Retry same pack inspection'}).click();
 await expect(page.getByRole('status')).toContainText(/মোট স্টক ও টাকা অপরিবর্তিত|Total stock and money unchanged/);
 expect(calls).toHaveLength(2);expect(calls[0]).toEqual(calls[1]);
 expect(calls[0].body).toMatchObject({destinationLocationId:'shelf',members:[{unitId:'a',serialNumber:'SERIAL-A',disposition:'RELEASE'},{unitId:'b',serialNumber:'SERIAL-B',disposition:'HOLD'}]});
});