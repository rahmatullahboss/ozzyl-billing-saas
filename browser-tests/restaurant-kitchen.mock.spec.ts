import {test,expect} from '@playwright/test';

test('REST06 committed Kitchen Queue, snapshot print, reload recovery and no duplicate sends',async({page})=>{
 const shop='68888888-8888-4888-8888-888888888888';
 const ticketId='69999999-9999-4999-8999-999999999999';
 const tableId='6aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',floorId='6bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 const itemId='6ccccccc-cccc-4ccc-8ccc-cccccccccccc';
 const base='/api/shops/'+shop+'/restaurant';
 const ticket={id:ticketId,ticketNo:91,status:'OPEN',version:2,tableId,note:'Allergy: sesame'};
 const item={id:itemId,nameSnapshot:'Vegetable Noodles',qty:2,note:'No sesame',status:'OPEN'};
 let dispatches:any[]=[],submitCount=0,financialWrites=0;
 const nextSnapshot=()=>{
  const snapshot={kind:'RESTAURANT_KOT_QUEUED',ticket:{id:ticketId,no:91,version:2,note:ticket.note},
   table:{id:tableId,name:'T8',floor:'Ground'},
   items:[{id:itemId,productId:null,name:item.nameSnapshot,quantity:item.qty,note:item.note}],
    ingredientEvidence:{sha256:'b'.repeat(64),plan:{
     kind:'RESTAURANT_KOT_INGREDIENT_PLAN',version:1,recipes:[],
     missingItems:[{ticketItemId:itemId,menuName:item.nameSnapshot,reason:'NO_CATALOG_LINK'}],
     ingredientTotals:[],complete:false,stockPosted:false,cogsPosted:false,locationVerified:false
    }}
   };
  return {id:'6ddddddd-dddd-4ddd-8ddd-dddddddddddd',ticketId,ticketVersion:2,
   requestKey:'rest06-browser-queue-00001',snapshotSha256:'a'.repeat(64),
   queuedAt:'2026-12-13T08:00:00.000Z',snapshot,ticketStatus:'SENT_TO_KITCHEN',replayed:false};
 };
 await page.route('**/api/**',async route=>{
  const request=route.request(),method=request.method(),path=new URL(request.url()).pathname;
  const send=(body:unknown,status=200)=>route.fulfill({json:body,status});
  if(path==='/api/me')return send({user:{id:'61111111-1111-4111-8111-111111111111',name:'Kitchen QA',
   email:'kitchen@example.invalid',hasPassword:true,googleConnected:false},
   shops:[{id:shop,name:'Restaurant QA',role:'CASHIER',activeUntil:'2099-01-01T00:00:00Z',createdAt:'2026-01-01T00:00:00Z',
    trialDaysGranted:15,subscriptionMode:'ONGOING',subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],isPlatformAdmin:false});
  if(path==='/api/shops/'+shop+'/onboarding/workspace')return send({focus:'RESTAURANT',version:1,presentationOnly:true});
  if(path==='/api/shops/'+shop+'/restaurant-setting')return send({enabled:true,version:5,deploymentReady:true,
   restaurantPostingEnabled:false,kitchenRoutingEnabled:false});
  if(path===base+'/summary')return send({kitchenAvailable:true,
   ticketsByStatus:[{status:ticket.status,count:1}],
   openTicketsByTable:[{tableId,tableName:'T8',openTickets:1}]});
  if(path===base+'/floors')return send({floors:[{id:floorId,name:'Ground',active:true}],
   tables:[{id:tableId,floorId,name:'T8',active:true}]});
  if(path===base+'/tickets'&&method==='GET')return send({tickets:[ticket]});
  if(path===base+'/kitchen-queue'&&method==='GET')return send({dispatches});
  if(path===base+'/tickets/'+ticketId&&method==='GET')return send({ticket:{...ticket,tableName:'T8',floorName:'Ground'},items:[item]});
  if(path===base+'/tickets/'+ticketId+'/bill-handoff'&&method==='GET')
   return send({kind:'RESTAURANT_BILL_HANDOFF_DRAFT',postingAllowed:false,
     linkAvailable:true,kitchenAvailable:true,canonicalCheckout:'/api/shops/:shopId/bills',
     ticket:{id:ticketId,ticketNo:91,status:ticket.status,version:ticket.version,tableName:'T8',floorName:'Ground'},
     cartLines:[{productId:null,description:item.nameSnapshot,qty:2,quantity:'2',note:item.note}]});
  if(path===base+'/tickets/'+ticketId+'/kitchen-dispatch'&&method==='POST'){
   submitCount++;
   if(ticket.status!=='OPEN')return send({code:'KITCHEN_ALREADY_QUEUED'},409);
   const posted=request.postDataJSON() as {expectedVersion:number;requestKey:string};
   if(posted.expectedVersion!==ticket.version)return send({code:'KITCHEN_TICKET_VERSION_STALE'},409);
   const saved={...nextSnapshot(),requestKey:posted.requestKey};
   dispatches=[saved];ticket.status='SENT_TO_KITCHEN';ticket.version++;
   item.status='SENT_TO_KITCHEN';return send(saved);
  }
  if(path===base+'/tickets/'+ticketId+'/status'&&method==='POST'){
   const state=(request.postDataJSON() as {status:string}).status;
   if(ticket.status==='SENT_TO_KITCHEN'&&state==='READY'){ticket.status=state;ticket.version++;return send(ticket);}
   return send({code:'KITCHEN_INVALID_TICKET_TRANSITION'},409);
  }
  if(path===base+'/tickets/'+ticketId+'/kot'&&method==='GET')
   return send({kind:'RESTAURANT_KOT_DRAFT',postingAllowed:false,kitchenAvailable:true,
    ticket:{id:ticketId,ticketNo:91,status:ticket.status,note:ticket.note,openedAt:'2026-12-13T07:00:00.000Z'},
    table:{id:tableId,name:'T8',floorName:'Ground'},
    items:[{id:item.id,name:item.nameSnapshot,qty:item.qty,note:item.note,status:item.status}]});
  if(method!=='GET'){financialWrites++;return send({code:'UNEXPECTED_FINANCIAL_WRITE'},405);}
  return send({code:'UNAVAILABLE_FIXTURE'},404);
 });
 await page.setViewportSize({width:430,height:840});
 await page.goto('/app/restaurant');
 const panel=page.getByRole('region',{name:'Restaurant Tickets Read Model'});
 await expect(panel.getByRole('heading',{name:'Kitchen Queue · 0টি KOT'})).toBeVisible();
 await panel.getByRole('button',{name:/#91/}).click();
 await expect(panel.getByRole('button',{name:'রান্নাঘরের Queue-তে পাঠান'})).toBeVisible();
 await panel.getByRole('button',{name:'রান্নাঘরের Queue-তে পাঠান'}).click();
 await expect(panel.getByRole('heading',{name:'KITCHEN ORDER TICKET — QUEUED'})).toBeVisible();
 await expect(panel.getByRole('region',{name:'Persisted kitchen order ticket'})).toContainText('No sesame');
 await expect(panel.getByRole('button',{name:'Saved KOT প্রিন্ট / PDF'})).toBeVisible();
 const recipeEvidence=panel.getByRole('region',{name:'Saved KOT Ingredient Evidence'});
 await expect(recipeEvidence).toContainText('অসম্পূর্ণ Recipe');
 await expect(recipeEvidence).toContainText('Stock/COGS: Not posted');
 await expect(recipeEvidence).toContainText('NO_CATALOG_LINK');
 await expect(panel.getByRole('heading',{name:'Kitchen Queue · 1টি KOT'})).toBeVisible();
 await expect(panel.getByRole('button',{name:'খাবার প্রস্তুত'})).toBeVisible();
 await expect(panel.getByRole('button',{name:'আইটেম বাদ দিন'})).toHaveCount(0);
 expect(submitCount).toBe(1);
 expect(financialWrites).toBe(0);
 await page.reload();
 await expect(panel.getByRole('heading',{name:'Kitchen Queue · 1টি KOT'})).toBeVisible();
 await panel.getByRole('button',{name:/KOT #91/}).click();
 await expect(panel.getByRole('heading',{name:'KITCHEN ORDER TICKET — QUEUED'})).toBeVisible();
 await expect(panel.getByRole('region',{name:'Persisted kitchen order ticket'})).toContainText('Allergy: sesame');
 expect(submitCount).toBe(1);
 expect(financialWrites).toBe(0);
});
