import {test,expect,type Page} from '@playwright/test';
const url='/browser-tests/rest09f-menu-fixture.html';
const shop='00000000-0000-4000-8000-000000000001';
const ticket='00000000-0000-4000-8000-000000000009';
const table='00000000-0000-4000-8000-000000000008';
const menu='00000000-0000-4000-8000-000000000006';
const second='00000000-0000-4000-8000-000000000060';
const base='/api/shops/'+shop+'/restaurant/';
const linked={id:menu,name:'QA cooked food',unitPriceMinor:500,recipeMapped:true};
const unlinked={id:second,name:'QA unmapped dish',unitPriceMinor:250,recipeMapped:false};
const initial={ticket:{id:ticket,tableId:table,tableName:'QA Table',floorName:'Main',
 ticketNo:1,status:'OPEN',version:2,note:null},items:[] as any[]};
async function mockTicket(page:Page,options:{menuProducts?:any[];invalidMenu?:boolean;more?:boolean}={}){
 const writes:any[]=[];let state={...initial,items:[] as any[]};
 await page.route('**/api/shops/*/restaurant/**',route=>{
  const request=route.request(),pathname=new URL(request.url()).pathname;
  if(pathname===base+'menu-catalog')return route.fulfill({
    json:options.invalidMenu?{menuProducts:[{...linked,recipeMapped:'yes'}],hasMore:false}
      :{menuProducts:options.menuProducts??[linked,unlinked],hasMore:options.more??false}});
  if(pathname===base+'summary')return route.fulfill({json:{
    kitchenAvailable:false,recipeAvailable:true,ticketsByStatus:[],
    openTicketsByTable:[{tableId:table,tableName:'QA Table',openTickets:1}]}});
  if(pathname===base+'tickets'&&request.method()==='GET')return route.fulfill({json:{
    tickets:[{id:ticket,tableId:table,ticketNo:1,status:'OPEN',version:2,note:null}]}});
  if(pathname===base+'floors')return route.fulfill({json:{
    floors:[{id:'00000000-0000-4000-8000-000000000007',name:'Main',active:true}],
    tables:[{id:table,floorId:'00000000-0000-4000-8000-000000000007',name:'QA Table',active:true}]}});
  if(pathname===base+'tickets/'+ticket&&request.method()==='GET')return route.fulfill({json:state});
  if(pathname===base+'tickets/'+ticket+'/bill-handoff')return route.fulfill({json:{
    kind:'RESTAURANT_BILL_HANDOFF_DRAFT',postingAllowed:false,
    cartLines:[],ticket:state.ticket}});
  if(pathname===base+'tickets/'+ticket+'/items'&&request.method()==='POST'){
    const payload=request.postDataJSON();writes.push(payload);
    const created={id:'00000000-0000-4000-8000-000000000044',...payload,status:'OPEN',note:null};
    state={...state,items:[...state.items,created]};
    return route.fulfill({json:created});
  }
  return route.fulfill({status:404,json:{code:'UNEXPECTED_TEST_ROUTE'}});
 });
 await page.goto(url);
 await page.getByRole('button',{name:/#1/}).first().click();
 await expect(page.getByRole('heading',{name:/টিকিট #1/})).toBeVisible();
 return writes;
}

test('menu linked to original Catalog Product ID, never only name',async({page})=>{
 const writes=await mockTicket(page);
 const add=page.getByRole('button',{name:'আইটেম যোগ করুন'});
 await expect(add).toBeDisabled();
 const select=page.getByRole('combobox',{name:'Catalog Menu Product'});
 await select.selectOption(menu);
 await expect(add).toBeEnabled();
 await add.click();
 await expect(page.getByText(/Catalog-linked/).last()).toBeVisible();
 expect(writes).toHaveLength(1);
 expect(writes[0]).toMatchObject({productId:menu,nameSnapshot:'QA cooked food',qty:1});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('missing recipe is visibly disabled and cannot create a prepared ticket item',async({page})=>{
 const writes=await mockTicket(page);
 const option=page.locator('option[value="'+second+'"]');
 await expect(option).toHaveAttribute('disabled','');
 await expect(page.getByRole('button',{name:'আইটেম যোগ করুন'})).toBeDisabled();
 expect(writes).toHaveLength(0);
});

test('explicit custom choice stays unlinked and is marked unsafe for prepared stock',async({page})=>{
 const writes=await mockTicket(page);
 await page.getByRole('checkbox',{name:'Custom unlinked item'}).check();
 await expect(page.getByText(/Custom item দিয়ে Prepared Ingredient Posting করা যাবে না/)).toBeVisible();
 await page.getByPlaceholder('Custom item name').fill('Special sample');
 await page.getByRole('button',{name:'আইটেম যোগ করুন'}).click();
 expect(writes).toHaveLength(1);
 expect(writes[0]).toMatchObject({productId:null,nameSnapshot:'Special sample',qty:1});
});

test('invalid recipe status from server fails closed, never posts linked dish',async({page})=>{
 const writes=await mockTicket(page,{invalidMenu:true});
 await expect(page.getByRole('alert')).toBeVisible();
 await expect(page.getByRole('button',{name:'আইটেম যোগ করুন'})).toBeDisabled();
 expect(writes).toHaveLength(0);
});

test('bounded menu search supports further options without treating raw stock as menu',async({page})=>{
 const writes=await mockTicket(page,{more:true});
 await expect(page.getByText(/আরও Menu আছে/)).toBeVisible();
 await page.getByRole('textbox',{name:'মেনু খুঁজুন'}).fill('rice');
 await page.getByRole('button',{name:'Menu Search'}).click();
 await expect(page.getByRole('combobox',{name:'Catalog Menu Product'})).toBeVisible();
 expect(writes).toHaveLength(0);
});
