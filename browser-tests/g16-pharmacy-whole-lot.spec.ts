import {test,expect} from '@playwright/test';
test('mobile whole-lot transfer binds exact batch identities to automatic base quantity, separate receive and return',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 let stage=0;
 const calls:{path:string;body:any}[]=[];
 const batches=[{id:'lot-a',batchNumber:'QA-A',expiresOn:'2030-01-01',pieces:'3',recalled:false,canAccept:true},{id:'lot-b',batchNumber:'QA-B',expiresOn:'2030-02-01',pieces:'3',recalled:false,canAccept:true}];
 await page.route('**/api/shops/shop/**',async route=>{
  const p=new URL(route.request().url()).pathname;
  const status=['APPROVED','DISPATCHED','PARTIALLY_RECEIVED','RECEIVED'][stage];
  if(p.endsWith('/branches'))return route.fulfill({json:{branches:[{id:'branch',code:'BR',name:'Branch',active:true,revision:'1'}]}});
  if(p.endsWith('/inventory-locations'))return route.fulfill({json:{locations:[{id:'src',branchId:'branch',code:'SRC',name:'Source',kind:'SALEABLE',active:true},{id:'dst',branchId:'branch',code:'DST',name:'Destination',kind:'SALEABLE',active:true}]}});
  if(p.endsWith('/inventory-transfers'))return route.fulfill({json:{transfers:[{id:'transfer',status,revision:String(stage+2),sourceCode:'SRC',destinationCode:'DST',inTransitBase:String(stage===1?6:stage===2?3:0),requestedAt:'2026-11-22T00:00:00Z'}]}});
  if(p.endsWith('/inventory-transfers/transfer'))return route.fulfill({json:{transfer:{id:'transfer',status,revision:String(stage+2),reason:'QA original whole lot',destination_location_id:'dst'},lines:[{id:'line',productId:'product',unitCode:'PCS',progress:{requestedBase:6,approvedBase:6,dispatchedBase:stage?6:0,acceptedBase:stage>1?3:0,quarantinedBase:0,lostBase:0,returnedBase:stage>1?3:0,returnReceivedBase:stage===3?3:0},forwardInTransitBase:stage===1?6:0,returnInTransitBase:stage===2?3:0,inTransitBase:stage===1?6:stage===2?3:0,batchOptions:{tracked:true,dispatch:stage===0?batches:[],forward:stage===1?batches:[],reverse:stage===2?[batches[1]]:[],truncated:false}}],events:[]}});
  if(/\/transfer\/(dispatch|receipts|return-receipts)$/.test(p)){calls.push({path:p.split('/').at(-1)!,body:route.request().postDataJSON()});stage++;return route.fulfill({json:{transferId:'transfer',status:['APPROVED','DISPATCHED','PARTIALLY_RECEIVED','RECEIVED'][stage],revision:stage+2}});}
  if(p.endsWith('/grants'))return route.fulfill({json:{grants:[]}});
  if(p.endsWith('/stock'))return route.fulfill({json:{stock:[]}});
  if(p.endsWith('/reports/branch-summary'))return route.fulfill({json:{authority:{mode:'ACTIVE'},stockByKind:[],transfers:{openCount:'0',outboundInTransitBase:'0',inboundInTransitBase:'0'},finance:null}});
  if(p.endsWith('/reports/branch-margin'))return route.fulfill({status:409,json:{code:'SYNTHETIC_MARGIN_UNAVAILABLE'}});
  return route.fulfill({status:404,json:{code:'SYNTHETIC_UNUSED'}});
 });
 await page.goto('/browser-tests/g16-historical-valuation-harness.html');
 const dispatch=page.getByLabel('Batch dispatch line');
 await expect(dispatch).toBeVisible();await dispatch.selectOption(['lot-a','lot-b']);
 await page.getByRole('button',{name:'Dispatch',exact:true}).click();
 const receive=page.getByLabel('Batch accepted line');await expect(receive).toBeVisible();
 await receive.selectOption('lot-a');await expect(page.getByLabel('Batch returned line').locator('option[value="lot-a"]')).toHaveCount(0);
 await page.getByLabel('Batch returned line').selectOption('lot-b');
 await expect(page.getByLabel('lost line')).toBeDisabled();await expect(page.getByLabel('quarantine line')).toBeDisabled();
 await page.getByRole('button',{name:'Receive / Reconcile',exact:true}).click();
 const reverse=page.getByLabel('Batch reverse line');await expect(reverse).toBeVisible();await reverse.selectOption('lot-b');
 await page.getByLabel('উৎসের প্রমাণ').fill('Witnessed actual returned batch at origin');
 await page.getByRole('button',{name:'Origin-confirmed return receipt'}).click();
 await expect(reverse).toHaveCount(0);
 expect(calls).toHaveLength(3);
 expect(calls[0].body.lines).toEqual([{lineId:'line',dispatchBase:6,dispatchBatchIds:['lot-a','lot-b']}]);
 expect(calls[1].body.lines).toEqual([{lineId:'line',acceptedBase:3,quarantinedBase:0,lostBase:0,returnedBase:3,acceptedBatchIds:['lot-a'],returnedBatchIds:['lot-b']}]);
 expect(calls[2].body.lines).toEqual([{lineId:'line',receivedBackBase:3,receivedBackBatchIds:['lot-b']}]);
});
