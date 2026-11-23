import {test,expect} from '@playwright/test';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('owner selects two lots, freezes bulk command after uncertain receipt and accepts exact immutable response only',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const lots=[{id:id(1),product_id:id(10),batch_number:'BULK-A',expires_on:'2027-03-05',source_location_id:id(3),location_name:'Shelf A'},
             {id:id(2),product_id:id(10),batch_number:'BULK-B',expires_on:'2027-03-06',source_location_id:id(4),location_name:'Shelf B'}];
 const actions:any[]=[];let restricted=false;
 await page.route('**/api/shops/shop/pharmacy/**',async route=>{
  const request=route.request(),url=request.url();
  if(request.method()==='GET'){
   if(url.includes('/batches'))return route.fulfill({json:{holdReady:true,legacyDisposalReady:false,products:[{
      id:id(10),name:'Synthetic medicine',legal_class:'OTC',enabled:true,physical_base:'5',
      saleable_base:restricted?'0':'5',quarantine_base:restricted?'5':'0',provenanced_saleable_base:restricted?'0':'5'}],
      batches:lots.map((l,i)=>({...l,purchase_receipt_line_id:id(20+i),recalled:false,
       saleable_pieces:restricted?'0':i===0?'3':'2',quarantined_pieces:restricted?i===0?'3':'2':'0',
       custody_status:restricted?'QUARANTINED':'GRN_PROVENANCED',
       evidence_reference:'SYNTHETIC',location_proven:true,location_hold_required:true,
       location_hold_ready:!restricted,location_hold_kinds:restricted?[]:['RECALL','QUARANTINE'],
       location_disposal_required:true,location_disposal_ready:false}))}});
   if(url.includes('/operator-candidates'))return route.fulfill({json:{operators:[]}});
   if(url.includes('/operator-verifications'))return route.fulfill({json:{requests:[]}});
   if(url.includes('/supplier-lot-returns'))return route.fulfill({json:{returns:[]}});
   if(url.includes('/actions'))return route.fulfill({json:{actions:[],relocations:[]}});
   if(url.includes('/trace'))return route.fulfill({json:{events:[],nextOffset:null,transfers:[],transferNextOffset:null}});
   return route.fulfill({status:404,json:{code:'NOT_FOUND'}});
  }
  if(request.method()==='POST'&&url.endsWith('/lots/bulk-hold')){
    actions.push({key:request.headers()['idempotency-key'],body:request.postDataJSON()});
    if(actions.length===1)return route.fulfill({status:503,json:{code:'SYNTHETIC_UNCERTAIN'}});
    const response={kind:'QUARANTINE',heldCount:2,held:[
      {batchId:id(1),locationId:id(3),actionId:id(5)},
      {batchId:id(2),locationId:id(4),actionId:id(6)}],
      physicalStockChanged:false,financialPosting:false,physicalRelocation:false,
      physicalSegregationStillRequired:true,replayed:actions.length>2};
    if(actions.length===2)return route.fulfill({json:{...response,financialPosting:true}});
    restricted=true;return route.fulfill({json:response});
  }
  return route.fulfill({status:403,json:{code:'UNEXPECTED_WRITE'}});
 });
 await page.goto('/browser-tests/pharmacy-relocation-harness.html');
 await page.locator('.pharmacy-forms form').first().locator('select').first().selectOption('QUARANTINE');
 const section=page.getByRole('region',{name:'Bulk pharmacy restriction'});
 await expect(section.getByText('BULK-A',{exact:false})).toBeVisible();
 await section.getByLabel(/BULK-A/).check();
 await section.getByLabel(/BULK-B/).check();
 await page.getByLabel('Inspection / restriction reason').fill('Verified original synthetic pharmacy batch inspection');
 await page.getByLabel('External evidence/reference (not patient details)').fill('SYNTHETIC_ORIGINAL_EVIDENCE_20261123');
 await section.getByLabel(/I confirm the selected source lots/).check();
 await section.getByRole('button',{name:/Restrict selected lots/}).click();
 await expect(page.getByRole('alert')).toContainText('Pharmacy custody migration approval pending');
 await expect(section.getByLabel(/BULK-A/)).toBeDisabled();
 await section.getByRole('button',{name:'Retry original bulk hold'}).click();
 await expect(page.getByRole('alert')).toContainText('receipt uncertain');
 await section.getByRole('button',{name:'Retry original bulk hold'}).click();
 await expect(page.getByText('Selected pharmacy lots restricted.',{exact:false})).toBeVisible();
 expect(actions).toHaveLength(3);expect(actions[0]).toEqual(actions[1]);expect(actions[1]).toEqual(actions[2]);
 expect(actions[0].body.kind).toBe('QUARANTINE');
 expect(actions[0].body.lots).toEqual([{batchId:id(1),locationId:id(3)},{batchId:id(2),locationId:id(4)}]);
});
