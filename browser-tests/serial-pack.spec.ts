import {test,expect} from '@playwright/test';
import {planSerialPackOperation,type SerialPackSnapshot,type SerialPackOperation} from '../shared/serial-physical-pack-plan.js';
const path='/browser-tests/serial-pack-harness.html';
const shop='11111111-1111-4111-8111-111111111111',product='22222222-2222-4222-8222-222222222222',location='33333333-3333-4333-8333-333333333333';
const carton='44444444-4444-4444-8444-444444444444',box='55555555-5555-4555-8555-555555555555';
const unitA='66666666-6666-4666-8666-666666666666',unitB='77777777-7777-4777-8777-777777777777';
const scope={shopId:shop,productId:product,locationId:location,receiptLineId:'88888888-8888-4888-8888-888888888888',batchKey:'LOT-A',expiryDate:null};
const seed=():SerialPackSnapshot=>({shopId:shop,productId:product,locationId:location,
 containers:[{...scope,id:carton,kind:'CARTON',state:'SEALED',capacity:1,parentCartonId:null},
 {...scope,id:box,kind:'BOX',state:'SEALED',capacity:2,parentCartonId:carton},
 {...scope,id:'99999999-9999-4999-8999-999999999999',kind:'BOX',state:'SEALED',capacity:1,parentCartonId:null},
 {...scope,id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',kind:'BOX',state:'SEALED',capacity:1,parentCartonId:null}],
 pieces:[{...scope,unitId:unitA,serialKey:'IMEI-A001',boxId:box,state:'AVAILABLE'},
 {...scope,unitId:unitB,serialKey:'IMEI-B002',boxId:box,state:'AVAILABLE'},
 {...scope,unitId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',serialKey:'IMEI-LOST',boxId:'99999999-9999-4999-8999-999999999999',state:'TRANSFER_LOST'},
 {...scope,unitId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',serialKey:'IMEI-TRANSIT-BOX',boxId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',state:'AVAILABLE'},
 {...scope,unitId:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',serialKey:'IMEI-TRANSIT-LOOSE',boxId:null,state:'AVAILABLE'}]});
test.beforeEach(async({page})=>{
 let snapshot=seed();const history:any[]=[];
 await page.route('**/api/shops/*/products/*/physical-packs**',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.pathname.endsWith('/operations')){
   const input=request.postDataJSON() as SerialPackOperation;
   expect(request.method()).toBe('POST');expect(request.headers()['idempotency-key']).toBeTruthy();
   const plan=planSerialPackOperation(snapshot,input);snapshot=plan.after;
   history.push({id:crypto.randomUUID(),kind:plan.kind,recordedAt:new Date().toISOString(),
      affectedContainerIds:plan.affectedContainerIds,affectedUnitIds:plan.affectedUnitIds});
   return route.fulfill({status:201,json:{eventId:history.at(-1).id,plan,replayed:false}});
  }
  if(url.pathname.endsWith('/events'))return route.fulfill({json:{events:[],automaticEvents:[]}});
  return route.fulfill({json:{productId:product,physicalBaseUnits:'2',reservedBaseUnits:'0',trackStock:true,allocation:null,
   serialPack:{locations:[{id:location,name:'Warehouse QA',code:'MAIN'}],
    snapshot:url.searchParams.has('locationId')?snapshot:null,history,availableUnitIds:[unitA,unitB]}}});
 });
 await page.goto(path);
});
test('explicit receipt mapping and duplicates are validated in shared browser UI',async({page})=>{
 await page.getByRole('button',{name:'English',exact:true}).click();
 await page.getByRole('button',{name:'Add carton',exact:true}).click();
 await page.getByRole('button',{name:'Add box to carton'}).click();
 const fields=page.getByLabel('Exact serial/IMEI in this box (one per line)');
 await fields.nth(0).fill('IMEI-1234\nIMEI-5678');
 await fields.nth(1).fill('IMEI-9999');
 await page.getByLabel('Loose piece serials (one per line)').fill('IMEI-0000');
 await page.getByRole('button',{name:'Validate receipt'}).click();
 const payload=JSON.parse(await page.getByTestId('receipt').innerText());
 expect(payload.serialNumbers).toEqual(['IMEI-1234','IMEI-5678','IMEI-9999','IMEI-0000']);
 expect(payload.physicalPack.cartons[0].boxes).toHaveLength(2);
 await page.getByLabel('Loose piece serials (one per line)').fill('imei-1234');
 await page.getByRole('button',{name:'Validate receipt'}).click();
 await expect(page.getByTestId('receipt')).toContainText('Exact, unique serial membership required');
});
test('mobile 390px pack lifecycle uses existing shared panel and exact members',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'English',exact:true}).click();
 await page.getByRole('combobox',{name:'Location',exact:true}).selectOption(location);
 await expect(page.getByRole('option',{name:/99999999.*Operation unavailable/})).toHaveAttribute('disabled','');
 await expect(page.getByRole('option',{name:/bbbbbbbb.*Operation unavailable/})).toHaveAttribute('disabled','');
 await expect(page.getByText(/Loose available: 0/)).toBeVisible();
 await page.getByRole('combobox',{name:'Select physical pack'}).selectOption(carton);
 await page.getByLabel('Reason',{exact:true}).fill('Open original carton');
 await page.getByRole('button',{name:'OPEN_CARTON',exact:true}).click();
 await expect(page.getByText('Pack operation saved. Total stock unchanged.')).toBeVisible();
 await page.getByRole('combobox',{name:'Select physical pack'}).selectOption(box);
 await page.getByLabel('Reason',{exact:true}).fill('Open original box');
 await page.getByRole('button',{name:'OPEN_BOX',exact:true}).click();
 await expect(page.getByLabel('IMEI-A001',{exact:true})).toBeVisible();
 await expect(page.getByLabel('IMEI-TRANSIT-LOOSE',{exact:true})).toHaveCount(0);
 await page.getByLabel('IMEI-A001',{exact:true}).check();
 await page.getByLabel('IMEI-B002',{exact:true}).check();
 await page.getByLabel('Reason',{exact:true}).fill('Repack exact two units');
 await page.getByRole('button',{name:'REPACK_BOX',exact:true}).click();
 await expect(page.getByText('Pack operation saved. Total stock unchanged.')).toBeVisible();
 await page.getByRole('combobox',{name:'Select physical pack'}).selectOption(carton);
 await page.getByRole('checkbox').check();
 await page.getByLabel('Reason',{exact:true}).fill('Repack original carton');
 await page.getByRole('button',{name:'REPACK_CARTON',exact:true}).click();
 await expect(page.getByText('Pack operation saved. Total stock unchanged.')).toBeVisible();
 await page.getByRole('button',{name:'বাংলা',exact:true}).click();
 await expect(page.getByRole('heading',{name:'সিরিয়াল-ভিত্তিক কার্টন / বক্স'})).toBeVisible();
});
