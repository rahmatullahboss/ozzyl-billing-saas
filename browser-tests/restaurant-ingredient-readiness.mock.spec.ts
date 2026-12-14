import {test,expect} from '@playwright/test';

test('REST09A owner views KOT-pinned Location and original COGS readiness without posting; cashier cannot',async({page})=>{
 const shop='68888888-8888-4888-8888-888888888888';
 const ticketId='69999999-9999-4999-8999-999999999999';
 const itemId='6ccccccc-cccc-4ccc-8ccc-cccccccccccc';
 const locationId='6b222222-2222-4222-8222-222222222222';
 const productId='6ddddddd-dddd-4ddd-8ddd-dddddddddddd';
 const tableId='6aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const floorId='6bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 const base='/api/shops/'+shop+'/restaurant';
 let isOwner=true,writeCalls=0,costCalls=0;
 const saved={id:'6eeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',ticketId,ticketVersion:2,
  requestKey:'rest09-readonly-000001',snapshotSha256:'a'.repeat(64),
  queuedAt:'2026-12-14T04:00:00Z',ticketStatus:'SENT_TO_KITCHEN',
  snapshot:{kind:'RESTAURANT_KOT_QUEUED',
   ticket:{id:ticketId,no:57,version:2,note:'No peanuts'},
   table:{id:tableId,name:'T5',floor:'Main'},
   items:[{id:itemId,productId:'6fffffff-ffff-4fff-8fff-ffffffffffff',name:'Rice Bowl',quantity:2,note:null}],
   ingredientEvidence:{sha256:'c'.repeat(64),plan:{
    kind:'RESTAURANT_KOT_INGREDIENT_PLAN',version:1,complete:true,
    recipes:[{ticketItemId:itemId,menuProductId:'6fffffff-ffff-4fff-8fff-ffffffffffff',
      menuName:'Rice Bowl',portions:2,recipeVersion:5,recipeSha256:'d'.repeat(64),
      components:[{ingredientProductId:productId,ingredientName:'Rice',unitCode:'KG',
        perPortionBaseUnits:'250',requiredBaseUnits:'500'}]}],
    missingItems:[],
    ingredientTotals:[{productId,ingredientName:'Rice',unitCode:'KG',requiredBaseUnits:'500'}],
    stockPosted:false,cogsPosted:false,locationVerified:false
   }}
  }};
 const ticket={id:ticketId,tableId,ticketNo:57,status:'SENT_TO_KITCHEN',version:3,note:'No peanuts'};
 await page.route('**/api/**',async route=>{
  const req=route.request(),method=req.method(),path=new URL(req.url()).pathname;
  const send=(value:unknown,status=200)=>route.fulfill({json:value,status});
  if(path==='/api/me')return send({user:{id:'61111111-1111-4111-8111-111111111111',
   name:'Restaurant User',email:'restaurant@example.invalid',hasPassword:true,googleConnected:false},
   shops:[{id:shop,name:'Restaurant',role:isOwner?'OWNER':'CASHIER',
     activeUntil:'2099-01-01T00:00:00Z',createdAt:'2026-01-01T00:00:00Z',
     trialDaysGranted:15,subscriptionMode:'ONGOING',subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],
   isPlatformAdmin:false});
  if(path==='/api/shops/'+shop+'/onboarding/workspace')return send({focus:'RESTAURANT',version:1,presentationOnly:true});
  if(path==='/api/shops/'+shop+'/restaurant-setting')return send({enabled:true,version:3,
    deploymentReady:true,restaurantPostingEnabled:false,kitchenRoutingEnabled:false});
  if(path===base+'/summary')return send({kitchenAvailable:true,recipeAvailable:true,
    ticketsByStatus:[{status:'SENT_TO_KITCHEN',count:1}],
    openTicketsByTable:[{tableId,tableName:'T5',openTickets:1}]});
  if(path===base+'/floors')return send({floors:[{id:floorId,name:'Main',active:true}],
    tables:[{id:tableId,floorId,name:'T5',active:true}]});
  if(path===base+'/tickets'&&method==='GET')return send({tickets:[ticket]});
  if(path===base+'/tickets/'+ticketId)return send({ticket:{...ticket,tableName:'T5',floorName:'Main'},
    items:[{id:itemId,productId:'6fffffff-ffff-4fff-8fff-ffffffffffff',
      nameSnapshot:'Rice Bowl',qty:2,status:'SENT_TO_KITCHEN',note:null}]});
  if(path===base+'/tickets/'+ticketId+'/bill-handoff')return send({kind:'RESTAURANT_BILL_HANDOFF_DRAFT',
    postingAllowed:false,linkAvailable:true,kitchenAvailable:true,
    canonicalCheckout:'/api/shops/:shopId/bills',
    ticket:{id:ticketId,ticketNo:57,status:'SENT_TO_KITCHEN',version:3,tableName:'T5',floorName:'Main'},
    cartLines:[{productId:null,description:'Rice Bowl',quantity:'2',qty:2,note:null}]});
  if(path===base+'/kitchen-queue')return send({dispatches:[saved]});
  if(path===base+'/recipes')return send({recipes:[],stockPostingEnabled:false});
  if(path==='/api/shops/'+shop+'/products')return send({products:[]});
  if(path===base+'/ingredient-locations'){
    if(!isOwner)return send({code:'RECIPE_COST_OWNER_ONLY'},403);
    return send({locations:[{id:locationId,name:'Kitchen Pantry',code:'KITCHEN01',
      branchId:'6a111111-1111-4111-8111-111111111111'}],g16Mode:'LEGACY',
      g16RuntimeEnabled:false,isPreviewOnly:true,stockPostingEnabled:false});
  }
  if(path===base+'/tickets/'+ticketId+'/ingredient-readiness'){
    if(!isOwner)return send({code:'RECIPE_COST_OWNER_ONLY'},403);
    costCalls++;
    return send({ticketId,ticketVersion:2,ticketStatus:'SENT_TO_KITCHEN',
      kotIngredientEvidenceSha256:'c'.repeat(64),recipeComplete:true,
      location:{id:locationId,name:'Kitchen Pantry',code:'KITCHEN01',saleable:true},
      g16Mode:'LEGACY',g16RuntimeEnabled:false,
      ingredients:[{productId,name:'Rice',unitCode:'KG',requiredBaseUnits:'500',
        locationAvailableBaseUnits:'4000',locationSufficient:true,
        globalConservationVerified:false,valuationSourceVerified:false,
        projectedWacCostMinor:null,
        reasons:['COGS_SOURCE_UNVERIFIED','RECIPE_COMPONENT_UNIT_UNSUPPORTED']}],
      missingItems:[],
      blockers:['G16_LOCATION_NOT_ACTIVE','COGS_SOURCE_UNVERIFIED','CANONICAL_RECIPE_WRITER_NOT_IMPLEMENTED'],
      costIsProjectionOnly:true,stockIsSnapshotOnly:true,locationReservationMade:false,
      verifiedStockPosted:false,verifiedCogsPosted:false,canPost:false});
  }
  if(method!=='GET'){writeCalls++;return send({code:'WRITES_FORBIDDEN'},405);}
  return send({code:'FIXTURE_MISSING'},404);
 });
 await page.setViewportSize({width:430,height:830});
 await page.goto('/app/restaurant');
 const panel=page.getByRole('region',{name:'Restaurant Tickets Read Model'});
 await expect(panel.getByRole('heading',{name:/Kitchen Queue/})).toBeVisible();
 await panel.getByRole('button',{name:/KOT #57/}).click();
 const cost=panel.getByRole('region',{name:'Ingredient Location and Cost Readiness'});
 await expect(cost.getByRole('heading',{name:'Location / Cost Readiness — Owner'})).toBeVisible();
 await cost.getByRole('button',{name:'Source Location দেখুন'}).click();
 await expect(cost.getByLabel('Ingredient source location')).toHaveValue(locationId);
 await cost.getByRole('button',{name:'Source & Cost Preview'}).click();
 const quote=cost.getByRole('region',{name:'Ingredient Cost Readiness Result'});
 await expect(quote).toContainText('Posting: BLOCKED');
 await expect(quote).toContainText('Rice');
 await expect(quote).toContainText('0.5 কেজি');
 await expect(quote).toContainText('Unverified');
 await expect(quote).toContainText('CANONICAL_RECIPE_WRITER_NOT_IMPLEMENTED');
 expect(costCalls).toBe(1);
 expect(writeCalls).toBe(0);
 isOwner=false;
 await page.reload();
 const cashierPanel=page.getByRole('region',{name:'Restaurant Tickets Read Model'});
 await cashierPanel.getByRole('button',{name:/KOT #57/}).click();
 await expect(cashierPanel.getByRole('region',{name:'Ingredient Location and Cost Readiness'})).toHaveCount(0);
 expect(costCalls).toBe(1);
 expect(writeCalls).toBe(0);
});
