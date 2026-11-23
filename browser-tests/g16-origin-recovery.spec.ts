import {test,expect} from '@playwright/test';
const transfer={id:'original-transfer',status:'PARTIALLY_RECEIVED',revision:'5',sourceCode:'SOURCE',destinationCode:null,
 originRecoveryOnly:true,inTransitBase:'2',requestedAt:'2026-11-20T00:00:00Z'};
const line={id:'line-one',productId:'clean-product',unitCode:'PCS',progress:{requestedBase:0,approvedBase:0,dispatchedBase:0,acceptedBase:0,quarantinedBase:0,lostBase:0,returnedBase:0},
 inTransitBase:0,forwardInTransitBase:0,returnInTransitBase:2};
async function fixture(page:import('@playwright/test').Page){
 let completed=false;const receipt:Array<{body:any;headers:Record<string,string>}>=[];
 const reads:string[]=[];
 await page.route('**/api/shops/fixture-shop/**',route=>{
  const url=new URL(route.request().url()),path=url.pathname;
  if(route.request().method()==='POST'&&path.endsWith('/return-receipts')){
    receipt.push({body:route.request().postDataJSON(),headers:route.request().headers()});completed=true;
    return route.fulfill({json:{status:'RECEIVED',revision:6}});
  }
  if(route.request().method()!=='GET')return route.fulfill({status:403,json:{message:'Other transfer writes forbidden'}});
  reads.push(path+url.search);
  if(path.endsWith('/branches'))return route.fulfill({json:{branches:[{id:'source-branch',code:'SOURCE',name:'Source branch',active:true,revision:'1'}]}});
  if(path.endsWith('/inventory-locations'))return route.fulfill({json:{locations:[{id:'source-shelf',branchId:'source-branch',code:'SOURCE',name:'Source shelf',kind:'SALEABLE',active:true,revision:'1'}]}});
  if(path.endsWith('/inventory-transfers'))return route.fulfill({json:{transfers:[],originRecoveries:completed?[]:[transfer]}});
  if(path.endsWith('/inventory-transfers/original-transfer')&&url.searchParams.get('originRecovery')==='1')
   return route.fulfill({json:{originRecoveryOnly:true,canDispatch:false,canReceive:false,canRecoverOrigin:true,transfer:{id:transfer.id,revision:'5',status:transfer.status},lines:[line],events:[]}});
  if(path.endsWith('/inventory-transfers/original-transfer'))return route.fulfill({status:403,json:{message:'Full transfer inaccessible'}});
  if(path.endsWith('/inventory-locations/source-shelf/stock'))return route.fulfill({json:{stock:[]}});
  if(path.endsWith('/reports/branch-summary'))return route.fulfill({json:{authority:{mode:'ACTIVE',certified:true},stockByKind:[],transfers:{openCount:'1',outboundInTransitBase:'2',inboundInTransitBase:'0'},finance:{issuedMinor:'0',collectedMinor:'0',refundedMinor:'0',cashDrawerCollectedMinor:'0'}}});
  return route.fulfill({status:404,json:{message:'No access to unrelated fixture route'}});
 });
 await page.goto('/browser-tests/g16-origin-recovery-harness.html');
 return {receipt,reads};
}
test('cashier receives exact original return without destination detail or forward actions',async({page})=>{
 await page.setViewportSize({width:390,height:844});const {receipt,reads}=await fixture(page);
 const panel=page.locator('.g16-transfer-detail');await expect(panel.getByRole('heading',{name:/Origin return recovery/})).toBeVisible();
 await expect(panel.getByText('Only pending original return custody is visible.')).toBeVisible();
 await expect(panel.getByRole('heading',{name:/Dispatch|Receive —/})).toHaveCount(0);
 await expect(panel.getByText('Destination hidden')).toHaveCount(0);
 await expect(panel.getByText('অপরিবর্তনীয় event history')).toHaveCount(0);
 await expect(panel.getByLabel('Origin receive line-one')).toHaveValue('2');
 await expect(panel.getByRole('button',{name:'Origin-confirmed return receipt'})).toBeDisabled();
 await panel.getByPlaceholder('Origin receiving physical count evidence').fill('Physically verified two original pieces');
 await panel.getByRole('button',{name:'Origin-confirmed return receipt'}).click();
 await expect.poll(()=>receipt.length).toBe(1);
 expect(receipt[0].body).toEqual({expectedRevision:5,lines:[{lineId:'line-one',receivedBackBase:2}],inspectionEvidence:'Physically verified two original pieces'});
 expect(reads).toContain('/api/shops/fixture-shop/inventory-transfers/original-transfer?originRecovery=1');
 expect(reads).not.toContain('/api/shops/fixture-shop/inventory-transfers/original-transfer');
 await expect(panel).toHaveCount(0);
});
