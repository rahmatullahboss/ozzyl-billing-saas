import{test,expect}from'@playwright/test';
const user='22222222-2222-4222-8222-222222222222';
const a='33333333-3333-4333-8333-333333333333',b='55555555-5555-4555-8555-555555555555';
const url='/browser-tests/com02-dealer-portal-choice-fixture.html';
test('single verified dealer auto-selects, no cross-dealer data or fabricated payout',async({page})=>{
 const calls:string[]=[];
 await page.route('**/api/dealer/**',route=>{
  const path=new URL(route.request().url()).pathname;
  const selected=route.request().headers()['x-dealer-id'];
  calls.push(path+':'+(selected??'none'));
  let body:unknown={};let status=200;
  if(path.endsWith('/memberships'))body={choices:[{dealerId:a,name:'Alpha'}]};
  else if(selected!==a){status=403;body={code:'FORBIDDEN'};}
  else if(path.endsWith('/me'))body={dealerId:a,name:'Alpha',user:{id:user,name:'Synthetic QA'},status:'ACTIVE',revoked:false};
  else if(path.endsWith('/shops'))body={shops:[],hasNext:false,nextCursor:null};
  else if(path.endsWith('/territories'))body={territories:[],hasNext:false,nextCursor:null};
  else if(path.endsWith('/leads'))body={leads:[],hasNext:false,nextCursor:null};
  return route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
 });
 await page.goto(url);
 await expect(page.getByRole('heading',{name:'আমার ডিলার পোর্টাল'})).toBeVisible();
 expect(calls[0]).toBe('/api/dealer/memberships:none');
 expect(calls.some(x=>x==='/api/dealer/me:'+a)).toBe(true);
 expect(calls.some(x=>x.startsWith('/api/shops/'))).toBe(false);
 await expect(page.getByText(/কমিশন হিসাব, পেআউট এবং স্টেটমেন্ট চালু নয়/)).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('multiple memberships require explicit choice; unauthorized cannot read selected dealer',async({page})=>{
 const calls:string[]=[];
 await page.route('**/api/dealer/**',route=>{
  const path=new URL(route.request().url()).pathname;
  const selected=route.request().headers()['x-dealer-id'];calls.push(path+':'+(selected??'none'));
  let status=200,body:unknown={};
  if(path.endsWith('/memberships'))body={choices:[{dealerId:a,name:'Alpha'},{dealerId:b,name:'Beta'}]};
  else if(selected===b)status=403;
  else if(path.endsWith('/me'))body={dealerId:a,name:'Alpha',user:{id:user,name:'Synthetic QA'},status:'ACTIVE',revoked:false};
  else if(path.endsWith('/shops'))body={shops:[],hasNext:false,nextCursor:null};
  return route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
 });
 await page.goto(url);
 await expect(page.getByRole('heading',{name:'আমার অনুমোদিত ডিলার অ্যাকাউন্ট'})).toBeVisible();
 expect(calls.some(x=>x.startsWith('/api/dealer/me:'))).toBe(false);
 await page.getByRole('button',{name:'Beta'}).click();
 await expect(page.getByText(/সক্রিয় ও যাচাইকৃত ডিলার অনুমতি পাওয়া যায়নি/)).toBeVisible();
 expect(calls.some(x=>x==='/api/dealer/me:'+b)).toBe(true);
 expect(calls.some(x=>x.startsWith('/api/dealer/shops'))).toBe(false);
});