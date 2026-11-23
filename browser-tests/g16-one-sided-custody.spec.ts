import {test,expect,type Page} from '@playwright/test';

async function fixture(page:Page,side:'source'|'destination'){
  const sourceSide=side==='source';
  const branch=sourceSide?'source-branch':'dest-branch';
  const location=sourceSide?'source-shelf':'dest-shelf';
  const detail={
    canDispatch:sourceSide,canReceive:!sourceSide,canRecoverOrigin:sourceSide,
    transfer:{id:'branch-transfer',status:'DISPATCHED',revision:'3',
      reason:'Cross-branch transfer',source_location_id:'source-shelf',
      destination_location_id:'dest-shelf'},
    lines:[{id:'branch-line',productId:'clean-product',unitCode:'PCS',
      progress:{requestedBase:5,approvedBase:5,dispatchedBase:3,
        acceptedBase:0,quarantinedBase:0,lostBase:0,returnedBase:1,returnReceivedBase:0},
      forwardInTransitBase:2,returnInTransitBase:1,inTransitBase:3}],
    events:[]
  };
  await page.route('**/api/shops/fixture-shop/**',route=>{
    const url=new URL(route.request().url()),path=url.pathname;
    if(route.request().method()!=='GET')
      return route.fulfill({status:403,json:{message:'Unexpected fixture mutation'}});
    if(path.endsWith('/branches'))return route.fulfill({json:{branches:[
      {id:branch,code:branch,name:branch,active:true,revision:'1'}]}});
    if(path.endsWith('/inventory-locations'))return route.fulfill({json:{locations:[
      {id:location,branchId:branch,code:location,name:location,kind:'SALEABLE',active:true,revision:'1'}],
      transferDestinations:[
        {id:'source-shelf',branchId:'source-branch',code:'SOURCE',name:'Source shelf',kind:'SALEABLE'},
        {id:'dest-shelf',branchId:'dest-branch',code:'DEST',name:'Destination shelf',kind:'SALEABLE'}]}});
    if(path.endsWith('/inventory-transfers'))return route.fulfill({json:{transfers:[
      {id:'branch-transfer',status:'DISPATCHED',revision:'3',
        sourceCode:'SRC',destinationCode:'DST',inTransitBase:'3',
        requestedAt:'2026-11-20T00:00:00Z'}],originRecoveries:[]}});
    if(path.endsWith('/inventory-transfers/branch-transfer'))return route.fulfill({json:detail});
    if(path.endsWith('/inventory-locations/'+location+'/stock'))
      return route.fulfill({json:{stock:[]}});
    if(path.endsWith('/reports/branch-summary'))return route.fulfill({json:{
      authority:{mode:'ACTIVE',certified:true},stockByKind:[],
      transfers:{openCount:'1',outboundInTransitBase:'2',inboundInTransitBase:'1'},
      finance:{issuedMinor:'0',collectedMinor:'0',refundedMinor:'0',cashDrawerCollectedMinor:'0'}}});
    return route.fulfill({status:404,json:{message:'Unavailable in fixture'}});
  });
  await page.goto('/browser-tests/g16-origin-recovery-harness.html');
  return page.locator('.g16-transfer-detail');
}

test('destination-only cashier sees receive, not dispatch or origin recovery',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const panel=await fixture(page,'destination');
  await expect(panel.getByRole('heading',{name:/Transfer · DISPATCHED/})).toBeVisible();
  await expect(panel.getByRole('heading',{name:/Receive — partial/})).toBeVisible();
  await expect(panel.getByRole('heading',{name:/Dispatch —/})).toHaveCount(0);
  await expect(panel.getByRole('heading',{name:/উৎস শাখায় ফেরত মাল গ্রহণ/})).toHaveCount(0);
});
test('source-only cashier sees dispatch and origin, not destination receipt',async({page})=>{
  const panel=await fixture(page,'source');
  await expect(panel.getByRole('heading',{name:/Transfer · DISPATCHED/})).toBeVisible();
  await expect(panel.getByRole('heading',{name:/Dispatch —/})).toBeVisible();
  const destination=page.getByRole('combobox',{name:'গন্তব্য'});
  await expect(destination.locator('option[value="dest-shelf"]')).toHaveCount(1);
  await expect(destination.locator('option[value="source-shelf"]')).toHaveCount(0);
  await expect(destination).toHaveValue('dest-shelf');
  await expect(page.getByRole('button',{name:'Transfer request'})).toBeEnabled();
  await expect(panel.getByRole('heading',{name:/উৎস শাখায় ফেরত মাল গ্রহণ/})).toBeVisible();
  await expect(panel.getByRole('heading',{name:/Receive — partial/})).toHaveCount(0);
});
