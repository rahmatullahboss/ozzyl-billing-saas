import {test,expect} from '@playwright/test';

test('Restaurant Owner creates floor/table/ticket, previews and prints draft KOT; Cashier cannot create tables',async({page})=>{
 const shop='29999999-9999-4999-8999-999999999991';
 const floorId='29999999-9999-4999-8999-999999999992',tableId='29999999-9999-4999-8999-999999999993';
 const ticketId='29999999-9999-4999-8999-999999999994',itemId='29999999-9999-4999-8999-999999999995';
 let role:'OWNER'|'CASHIER'='OWNER',floors:{id:string;name:string;active:boolean;sortOrder:number}[]=[];
 let tables:{id:string;floorId:string;name:string;active:boolean;seats:number;status:string}[]=[];
 let tickets:{id:string;ticketNo:number;status:string;tableId:string;version:number;note:null}[]=[];
 let items:{id:string;nameSnapshot:string;qty:number;note:null;status:string}[]=[];
 const writes:string[]=[];
 await page.route('**/api/**',async route=>{
  const req=route.request(),path=new URL(req.url()).pathname,method=req.method();
  const send=(value:unknown,status=200)=>route.fulfill({status,json:value});
  if(path==='/api/me')return send({user:{id:'29999999-9999-4999-8999-999999999996',name:'Restaurant QA',email:'test@example.invalid',hasPassword:true,googleConnected:false},
   shops:[{id:shop,name:'QA Cafe',role,activeUntil:'2099-01-01T00:00:00Z',createdAt:'2026-01-01T00:00:00Z',trialDaysGranted:15,subscriptionMode:'ONGOING',subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],isPlatformAdmin:false});
  if(path===`/api/shops/${shop}/onboarding/workspace`)return send({focus:'RESTAURANT',version:1,presentationOnly:true});
  if(path===`/api/shops/${shop}/restaurant-setting`&&method==='GET')return send({enabled:true,version:1,deploymentReady:true,restaurantPostingEnabled:false,kitchenRoutingEnabled:false});
  if(path===`/api/shops/${shop}/restaurant/floors`){
   if(method==='GET')return send({floors,tables});
   if(method==='POST'){
    if(role!=='OWNER')return send({code:'FORBIDDEN'},403);
    const name=(req.postDataJSON() as {name:string}).name;
    floors=[...floors,{id:floorId,name,active:true,sortOrder:0}];
    writes.push('floor');return send(floors[0]);
   }
  }
  if(path===`/api/shops/${shop}/restaurant/floors/${floorId}/tables`&&method==='POST'){
   if(role!=='OWNER')return send({code:'FORBIDDEN'},403);
   const body=req.postDataJSON() as {name:string;seats:number};
   tables=[...tables,{id:tableId,floorId,name:body.name,seats:body.seats,active:true,status:'FREE'}];
   writes.push('table');return send(tables[0]);
  }
  if(path===`/api/shops/${shop}/restaurant/summary`&&method==='GET')
   return send({ticketsByStatus:tickets.length?[{status:tickets[0].status,count:1}]:[],
    openTicketsByTable:tables.map(x=>({tableId:x.id,tableName:x.name,openTickets:tickets.length}))});
  if(path===`/api/shops/${shop}/restaurant/tickets`){
   if(method==='GET')return send({tickets}); // Actual canonical shape is an object, not an array.
   if(method==='POST'){
    const body=req.postDataJSON() as {tableId:string};
    if(!tables.some(t=>t.id===body.tableId))return send({code:'TABLE_NOT_FOUND'},404);
    tickets=[{id:ticketId,tableId,ticketNo:1,status:'OPEN',version:1,note:null}];
    writes.push('ticket');return send(tickets[0]);
   }
  }
  if(path===`/api/shops/${shop}/restaurant/tickets/${ticketId}`&&method==='GET')
   return send({ticket:{...tickets[0],tableName:tables[0].name,floorName:floors[0].name},items});
  if(path===`/api/shops/${shop}/restaurant/tickets/${ticketId}/bill-handoff`&&method==='GET')
   return send({kind:'RESTAURANT_BILL_HANDOFF_DRAFT',postingAllowed:false,linkAvailable:true,canonicalCheckout:'/api/shops/:shopId/bills',
    ticket:{id:ticketId,ticketNo:1,status:tickets[0].status,version:tickets[0].version,tableName:tables[0].name,floorName:floors[0].name},
    cartLines:items.filter(x=>x.status!=='VOIDED').map(x=>({productId:null,description:x.nameSnapshot,quantity:String(x.qty),qty:x.qty,note:null}))});
  if(path===`/api/shops/${shop}/restaurant/tickets/${ticketId}/items`&&method==='POST'){
   const body=req.postDataJSON() as {nameSnapshot:string;qty:number};
   items.push({id:itemId,nameSnapshot:body.nameSnapshot,qty:body.qty,note:null,status:'OPEN'});
   tickets[0].version++;
   writes.push('item');return send(items[0]);
  }
  if(path===`/api/shops/${shop}/restaurant/tickets/${ticketId}/items/${itemId}/void`&&method==='POST'){
   items[0].status='VOIDED';writes.push('void');return send(items[0]);
  }
  if(path===`/api/shops/${shop}/restaurant/tickets/${ticketId}/kot`&&method==='GET')
   return send({kind:'RESTAURANT_KOT_DRAFT',postingAllowed:false,
    ticket:{id:ticketId,ticketNo:1,status:tickets[0].status,note:null,openedAt:'2026-12-13T08:00:00.000Z'},
    table:{id:tableId,name:tables[0].name,floorName:floors[0].name},
    items:items.map(x=>({id:x.id,name:x.nameSnapshot,qty:x.qty,note:null,status:x.status}))});
  if(path===`/api/shops/${shop}/restaurant/tickets/${ticketId}/status`&&method==='POST'){
   tickets[0].status=(req.postDataJSON() as {status:string}).status;
   tickets[0].version++;
   writes.push('status');return send(tickets[0]);
  }
  if(method!=='GET')return send({code:'UNEXPECTED_WRITE'},405);
  if(path.endsWith('/walk-in-policy'))return send({enabled:false});
  return send({code:'UNAVAILABLE_FIXTURE'},404);
 });
 await page.setViewportSize({width:1200,height:800});
 await page.goto('/app/restaurant');
 await expect(page.getByRole('heading',{name:'রেস্টুরেন্ট পরিচালনা'})).toBeVisible();
 const floor=page.getByRole('region',{name:'Restaurant floor and table setup'});
 await expect(floor.getByText('এখনো কোনো সক্রিয় ফ্লোর নেই।')).toBeVisible();
 await floor.getByLabel('নতুন ফ্লোরের নাম').fill('Ground');
 await floor.getByRole('button',{name:'ফ্লোর যোগ করুন'}).click();
 await expect(floor.locator('.restaurant-floor-card strong').filter({hasText:'Ground'})).toBeVisible();
 await floor.getByLabel('টেবিলের নাম').fill('T1');
 await floor.getByRole('button',{name:'টেবিল যোগ করুন'}).click();
 await expect(floor.getByText(/T1 · 4 seats/)).toBeVisible();
 const ticket=page.getByRole('region',{name:'Restaurant Tickets Read Model'});
 await expect(ticket.getByRole('button',{name:'নতুন টিকিট'})).toBeEnabled();
 await ticket.getByRole('button',{name:'নতুন টিকিট'}).click();
 await expect(ticket.getByRole('heading',{name:/টিকিট #1/})).toBeVisible();
 await ticket.getByLabel('খাবারের নাম').fill('Vegetable Rice');
 await ticket.getByRole('button',{name:'আইটেম যোগ করুন'}).click();
 await expect(ticket.locator('.restaurant-ticket-items').getByText('Vegetable Rice × 1')).toBeVisible();
 await ticket.getByRole('button',{name:'KOT Preview'}).click();
 await expect(ticket.getByRole('article',{name:'Restaurant KOT print preview'})).toContainText('Vegetable Rice');
 await expect(ticket.getByRole('button',{name:'KOT খসড়া প্রিন্ট'})).toBeVisible();
 await expect(ticket).toContainText('বিল/পেমেন্ট/স্টক পোস্ট হয় না');
 await ticket.getByRole('button',{name:/রান্নাঘরের জন্য প্রস্তুত করুন/}).click();
 await expect(ticket.getByRole('heading',{name:/SENT_TO_KITCHEN/})).toBeVisible();
 expect(writes).toEqual(['floor','table','ticket','item','status']);
 const beforeCashierWrites=[...writes];
 role='CASHIER';await page.reload();
 await expect(page.getByRole('heading',{name:'রেস্টুরেন্ট পরিচালনা'})).toBeVisible();
 await expect(floor.getByRole('button',{name:'ফ্লোর যোগ করুন'})).toHaveCount(0);
 await expect(floor.getByRole('button',{name:'টেবিল যোগ করুন'})).toHaveCount(0);
 await expect(ticket.getByRole('button',{name:'নতুন টিকিট'})).toBeEnabled();
 await page.setViewportSize({width:390,height:844});
 await expect(page.locator('.mobile-drawer')).toHaveCount(0);
 await page.getByRole('button',{name:'মেনু খুলুন'}).click();
 await expect(page.locator('.mobile-drawer')).toContainText('রেস্টুরেন্ট পরিচালনা');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 expect(writes).toEqual(beforeCashierWrites);
 await page.getByRole('button',{name:'মেনু বন্ধ করুন'}).click();
 await ticket.getByRole('button',{name:/#1/}).click();
 for(const next of ['খাবার প্রস্তুত','খাবার পরিবেশন হয়েছে','বিলের অনুরোধ']){
   await ticket.getByRole('button',{name:next}).click();
 }
 await expect(ticket.getByRole('button',{name:/Canonical Bill-এ পাঠান/})).toBeVisible();
 page.on('dialog',dialog=>void dialog.accept());
 await ticket.getByRole('button',{name:/Canonical Bill-এ পাঠান/}).click();
 await expect(page).toHaveURL(/\/app\/billing$/);
 await expect(page.getByText('Restaurant Ticket → Canonical Bill (Draft)')).toBeVisible();
 await expect(page.getByText(/Unlinked খাবারের মূল্য নিজে দিন/)).toBeVisible();
 await expect(page.getByRole('textbox',{name:'পণ্যের নাম'})).toHaveValue('Vegetable Rice');
 expect(writes).toEqual([...beforeCashierWrites,'status','status','status']);
});
