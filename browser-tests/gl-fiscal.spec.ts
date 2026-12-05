import {test,expect,type Page} from '@playwright/test';
const a='11111111-1111-4111-8111-111111111111';
const b='22222222-2222-4222-8222-222222222222';
const flags={canOpenPeriod:false,canClosePeriod:false,
  canPostJournal:false,financeReportsChanged:false};
async function mount(page:Page,shop=a){
  await page.goto('/browser-tests/gl-chart-harness.html');
  await page.evaluate(async id=>{
    const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');
    mountFiscal(id);
  },shop);
  await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
  return page.getByRole('region',{name:'Owner fiscal calendar configuration'});
}
test('390px fiscal calendar config saves by canonical version only, no financial writer, cross-shop isolation',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  type Policy={fiscalYearStartMonth:number;timezone:'Asia/Dhaka';cadence:'MONTHLY';revision:string};
  const rows:Record<string,Policy|null>={[a]:null,[b]:null};
  const writes:string[]=[];
  await page.route('**/api/**',route=>{
    const request=route.request(),url=new URL(request.url());
    const match=url.pathname.match(/^\/api\/shops\/([0-9a-f-]+)\/accounting\/fiscal-calendar$/);
    if(!match)return route.fulfill({status:404,json:{code:'NOT_MOCKED'}});
    const shop=match[1];
    if(request.method()==='GET')return route.fulfill({status:200,
      json:{mode:'FISCAL_CONFIG_ONLY',configured:Boolean(rows[shop]),
        policy:rows[shop],todayDhaka:'2026-12-04',...flags}});
    writes.push(request.method()+' '+url.pathname);
    expect(request.method()).toBe('PUT');
    const body=request.postDataJSON() as{fiscalYearStartMonth:number;expectedRevision:number};
    expect(Object.keys(body).sort()).toEqual(['expectedRevision','fiscalYearStartMonth']);
    if(Number(rows[shop]?.revision??'0')!==body.expectedRevision)
      return route.fulfill({status:409,json:{code:'G17_STALE_REVISION'}});
    rows[shop]={fiscalYearStartMonth:body.fiscalYearStartMonth,
      revision:String(body.expectedRevision+1),timezone:'Asia/Dhaka',cadence:'MONTHLY'};
    return route.fulfill({status:200,json:{mode:'FISCAL_CONFIG_ONLY',
      configured:true,policy:rows[shop],...flags}});
  });
  const region=await mount(page);
  await expect(region.getByText('এখনো কনফিগার করা হয়নি।',{exact:false})).toBeVisible();
  await region.getByLabel('Fiscal year start month').selectOption('7');
  await expect(region.getByLabel('Advisory fiscal date preview')).toContainText('2026-07-01');
  await expect(region.getByLabel('Advisory fiscal date preview')).toContainText('2027-06-30');
  await region.getByRole('button',{name:'Save Calendar Setting'}).click();
  await expect(region.getByRole('status')).toContainText('configuration সেভ হয়েছে');
  await expect(region.getByText('Configured · Revision 1',{exact:false})).toBeVisible();
  await region.getByLabel('Fiscal year start month').selectOption('4');
  await region.getByRole('button',{name:'Save Calendar Setting'}).click();
  await expect(region.getByText('Configured · Revision 2',{exact:false})).toBeVisible();
  expect(rows[a]?.revision).toBe('2');
  expect(writes).toHaveLength(2);
  expect(writes.every(s=>s.includes('/accounting/fiscal-calendar'))).toBe(true);
  await expect(region).toContainText('Journal Posting: এখনও সংযুক্ত নয়');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))
    .toBeLessThanOrEqual(1);
  await page.evaluate(async shop=>{
    const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');
    mountFiscal(shop);
  },b);
  await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
  await expect(page.getByText('এখনো কনফিগার করা হয়নি।',{exact:false})).toBeVisible();
});
test('Owner period Open/Close retry, immutable audit and mobile shop isolation',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const rows:Record<string,any[]>={[a]:[],[b]:[]};const events:Record<string,any[]>={[a]:[],[b]:[]};
 const savedRequests:any[]=[];let first=true;
 await page.route('**/api/**',async route=>{
  const req=route.request(),url=new URL(req.url());
  const shop=url.pathname.split('/')[3];if(!rows[shop])return route.fulfill({status:404});
  if(url.pathname.endsWith('/accounting/fiscal-calendar')){
   return route.fulfill({json:{mode:'FISCAL_CONFIG_ONLY',configured:true,todayDhaka:'2026-12-05',
     policy:{fiscalYearStartMonth:1,revision:'1',timezone:'Asia/Dhaka',cadence:'MONTHLY'},...flags}});
  }
  if(url.pathname.endsWith('/accounting/periods')&&req.method()==='GET'){
   return route.fulfill({json:{mode:'PERIOD_CONTROL',periods:rows[shop],todayDhaka:'2026-12-05',
     nextBefore:null,canPostJournal:false}});
  }
  if(url.pathname.includes('/events'))return route.fulfill({json:{mode:'PERIOD_AUDIT_ONLY',events:events[shop]}});
  if(url.pathname.endsWith('/accounting/periods')&&req.method()==='PUT'){
   const body=req.postDataJSON();savedRequests.push(body);
   let record=rows[shop].find(p=>p.periodStart===body.periodStart);
   if(record&&record.lastRequestId===body.requestId){
    if(record.status!==body.status||record.revision!==String(body.expectedRevision+1))
      return route.fulfill({status:409,json:{code:'CONFLICT'}});
   }else{
    if(Number(record?.revision??'0')!==body.expectedRevision)
     return route.fulfill({status:409,json:{code:'STALE'}});
    record={periodStart:body.periodStart,status:body.status,
     revision:String(body.expectedRevision+1),lastRequestId:body.requestId,changedAt:'2026-12-05T00:00:00Z'};
    rows[shop]=[record];events[shop].unshift({...record,reason:body.reason,requestId:body.requestId});
   }
   if(first){first=false;return route.fulfill({json:{mode:'PERIOD_CONTROL',
     period:{...record,revision:'99'},canPostJournal:false}});}
   return route.fulfill({json:{mode:'PERIOD_CONTROL',period:record,canPostJournal:false}});
  }
  return route.fulfill({status:404});
 });
 const outer=await mount(page);
 await outer.getByText('Accounting Period — Open / Close (Owner)').click();
 const region=outer.getByRole('region',{name:'Accounting period control'});
 await expect(region.getByLabel('Accounting period month')).toHaveValue('2026-12');
 await region.getByLabel('Accounting period reason').fill('Open December ledger for QA');
 await region.getByRole('button',{name:'Open Accounting Period'}).click();
 await expect(region.getByRole('alert')).toContainText('সুনির্দিষ্ট প্রমাণ');
 await region.getByRole('button',{name:'Open Accounting Period'}).click();
 await expect(region.getByRole('status')).toContainText('খোলা হয়েছে');
 expect(savedRequests[0]).toEqual(savedRequests[1]);
 await region.getByLabel('Accounting period reason').fill('Close December after review');
 await region.getByRole('button',{name:'Close Accounting Period'}).click();
 await expect(region.getByRole('status')).toContainText('বন্ধ হয়েছে');
 await region.getByRole('button',{name:'Audit History'}).click();
 await expect(region.getByRole('table',{name:'Period audit history'})).toContainText('Close December after review');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
 await page.evaluate(async id=>{
  const {mountFiscal}=await import(/* @vite-ignore */ '/browser-tests/gl-fiscal-harness.tsx');mountFiscal(id);
 },b);
 await page.getByText('Accounting Period Settings — শুধু Calendar Setup (Owner)').click();
 await page.getByText('Accounting Period — Open / Close (Owner)').click();
 await expect(page.getByRole('region',{name:'Accounting period control'})).toContainText('Period এখনো তৈরি হয়নি');
 expect(rows[b]).toHaveLength(0);
});
test('HTTP 200 without canonical version proof cannot report Saved; 409 conflict also blocked',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  let step=0;
  await page.route('**/api/**',route=>{
    if(route.request().method()==='GET')return route.fulfill({status:200,
      json:{mode:'FISCAL_CONFIG_ONLY',configured:false,policy:null,
        todayDhaka:'2026-12-04',...flags}});
    step++;
    if(step===1)return route.fulfill({status:200,json:{
      mode:'FISCAL_CONFIG_ONLY',configured:true,
      policy:{fiscalYearStartMonth:7,timezone:'Asia/Dhaka',cadence:'MONTHLY',revision:'0'},
      ...flags}});
    return route.fulfill({status:409,json:{code:'G17_STALE_REVISION'}});
  });
  const region=await mount(page);
  await region.getByLabel('Fiscal year start month').selectOption('7');
  await region.getByRole('button',{name:'Save Calendar Setting'}).click();
  await expect(region.getByRole('alert')).toContainText('Canonical version proof');
  await expect(region.getByText('Configured · Revision')).toHaveCount(0);
  await region.getByRole('button',{name:'Save Calendar Setting'}).click();
  await expect(region.getByRole('alert')).toContainText('Refresh');
  await expect(region.getByRole('status')).toHaveCount(0);
  expect(step).toBe(2);
});
