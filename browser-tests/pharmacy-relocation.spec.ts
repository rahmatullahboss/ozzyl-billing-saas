import {test,expect} from '@playwright/test';
test('whole held lot quarantine relocation is explicit, frozen on uncertain reply and audited',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const actions:any[]=[];let moved=false;
 const base={id:'batch',product_id:'product',batch_number:'SYNTHETIC-LOT',expires_on:'2027-01-05',purchase_receipt_line_id:'receipt',custody_status:'QUARANTINED',recalled:false,saleable_pieces:'0',quarantined_pieces:'4',evidence_reference:'SYNTHETIC EVIDENCE',source_location_id:'shelf',location_name:moved?'Quarantine':'Saleable',location_proven:true,location_hold_required:true,location_hold_ready:false,location_hold_kinds:[],location_disposal_required:true,location_disposal_ready:moved,current_locations:[{locationId:moved?'quarantine':'shelf',locationName:moved?'Quarantine':'Saleable',locationCode:moved?'QUAR':'SALE',physicalBase:'4',revision:'4',active:true}],location_relocation:moved?null:{sourceRevision:'3',destinations:[{locationId:'quarantine',locationName:'Quarantine',locationCode:'QUAR'}]}};
 await page.route('**/api/shops/shop/pharmacy/**',async route=>{
  const request=route.request(),url=request.url(),method=request.method();
  if(method==='GET'){
   if(url.includes('/batches'))return route.fulfill({json:{holdReady:true,legacyDisposalReady:false,products:[{id:'product',name:'Synthetic medicine',legal_class:'OTC',enabled:true,physical_base:'4',saleable_base:'0',quarantine_base:'4',provenanced_saleable_base:'0'}],batches:[{...base,location_name:moved?'Quarantine':'Saleable',source_location_id:moved?'quarantine':'shelf',location_relocation:moved?null:base.location_relocation}]}});
   if(url.includes('/operator-candidates'))return route.fulfill({json:{operators:[]}});
   if(url.includes('/operator-verifications'))return route.fulfill({json:{requests:[]}});
   if(url.includes('/supplier-lot-returns'))return route.fulfill({json:{returns:[]}});
   if(url.includes('/lots/batch/actions'))return route.fulfill({json:{actions:[],relocations:moved?[{id:'relocation',source_name:'Saleable',destination_name:'Quarantine',pieces:'4',recorded_at:'2026-11-23T01:00:00Z',reason:'Physically separated batch at quarantine shelf',evidence_reference:'Witness QA relocation sample'}]:[]}});
   if(url.includes('/lots/batch/trace'))return route.fulfill({json:{events:[],nextOffset:null,transfers:[],transferNextOffset:null}});
   return route.fulfill({status:404,json:{code:'NOT_FOUND'}});
  }
  if(method==='POST'&&url.endsWith('/lots/batch/relocate-held')){
   actions.push({key:request.headers()['idempotency-key'],body:request.postDataJSON()});
   if(actions.length===1)return route.fulfill({status:503,json:{code:'SYNTHETIC_UNCERTAIN'}});
   const receipt={relocationId:'relocation',batchId:'batch',sourceLocationId:'shelf',destinationLocationId:'quarantine',pieces:'4',physicalRelocation:true,globalStockChanged:false,pharmacySellingEnabled:false};
   if(actions.length===2)return route.fulfill({json:{...receipt,globalStockChanged:true}});
   moved=true;return route.fulfill({json:receipt});
  }
  return route.fulfill({status:403,json:{code:'UNEXPECTED_WRITE'}});
 });
 await page.goto('/browser-tests/pharmacy-relocation-harness.html');
 const form=page.getByRole('heading',{name:/Move held lot to quarantine/});await expect(form).toBeVisible();
 const submit=page.getByRole('button',{name:'Record quarantine relocation'});await expect(submit).toBeDisabled();
 await page.getByLabel('Destination quarantine').selectOption('quarantine');
 await page.getByLabel('Relocation reason').fill('Physically separated batch at quarantine shelf');
 await page.getByLabel('Physical relocation evidence').fill('Witness QA relocation sample');
 await page.getByLabel(/I confirm the whole lot has been physically segregated/).check();
 await submit.click();await expect(page.getByRole('alert')).toContainText('Pharmacy custody migration approval pending');
 await expect(page.getByLabel('Destination quarantine')).toBeDisabled();
 await page.getByRole('button',{name:'Retry same relocation'}).click();
 await expect(page.getByRole('alert')).toContainText('Relocation receipt not verified');
 await page.getByRole('button',{name:'Retry same relocation'}).click();
 await expect(page.getByText('Physical quarantine relocation history')).toBeVisible();
 await expect(page.getByText('Saleable → Quarantine',{exact:false})).toBeVisible();
 await expect(page.getByRole('button',{name:'Record quarantine relocation'})).toHaveCount(0);
 expect(actions).toHaveLength(3);expect(actions[0]).toEqual(actions[1]);expect(actions[1]).toEqual(actions[2]);
 expect(actions[0].body).toEqual({sourceLocationId:'shelf',destinationLocationId:'quarantine',sourceRevision:'3',pieces:'4',reason:'Physically separated batch at quarantine shelf',evidenceReference:'Witness QA relocation sample'});
});
