import {test,expect} from '@playwright/test';
test('REST07 owner publishes ingredient recipe and cashier ticket preview stays nonposting',async({page})=>{
 const shop='68888888-8888-4888-8888-888888888888';
 const menu='6ccccccc-cccc-4ccc-8ccc-cccccccccccc';
 const rice='6ddddddd-dddd-4ddd-8ddd-dddddddddddd';
 const ticketId='69999999-9999-4999-8999-999999999999';
 const floorId='6bbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 const tableId='6aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const base='/api/shops/'+shop+'/restaurant';
 const ticket={id:ticketId,shopId:shop,tableId,ticketNo:7,status:'OPEN',version:2,note:null};
 let recipes:any[]=[],revision=0,publishCount=0,unexpectedWrites=0;
 await page.route('**/api/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname,method=request.method();
  const send=(x:unknown,status=200)=>route.fulfill({json:x,status});
  if(path==='/api/me')return send({user:{id:'61111111-1111-4111-8111-111111111111',
   name:'Restaurant Owner',email:'owner@example.invalid',hasPassword:true,googleConnected:false},
   shops:[{id:shop,name:'Restaurant Kitchen',role:'OWNER',activeUntil:'2099-01-01T00:00:00Z',
    createdAt:'2026-01-01T00:00:00Z',trialDaysGranted:15,subscriptionMode:'ONGOING',
    subscriptionKind:'MANAGED',subscriptionDisabledAt:null}],isPlatformAdmin:false});
  if(path==='/api/shops/'+shop+'/onboarding/workspace')return send({focus:'RESTAURANT',version:1,presentationOnly:true});
  if(path==='/api/shops/'+shop+'/restaurant-setting')return send({enabled:true,version:2,deploymentReady:true,restaurantPostingEnabled:false,kitchenRoutingEnabled:false});
  if(path==='/api/shops/'+shop+'/products')return send({products:[
   {id:menu,name:'Tea',sku:'T1',active:true,trackStock:false,stockOnHand:0,barcodeCode:'O123456',unitPriceMinor:2000,unitCode:'PCS'},
   {id:rice,name:'Rice',sku:'R1',active:true,trackStock:true,stockOnHand:5000,barcodeCode:'O123457',unitPriceMinor:100,unitCode:'KG'}]});
  if(path===base+'/recipes'&&method==='GET')return send({recipes,stockPostingEnabled:false});
  if(path===base+'/recipes'&&method==='POST'){
   const body=request.postDataJSON() as {menuProductId:string;expectedRevision:number;components:{ingredientProductId:string;quantity:string}[]};
   if(body.expectedRevision!==revision)return send({code:'RECIPE_STALE_REVISION'},409);
   revision++;publishCount++;
   recipes=[{menuProductId:menu,menuName:'Tea',version:revision,revision,componentCount:1,snapshotSha256:'a'.repeat(64)}];
   return send({...recipes[0],postingEnabled:false,components:[{position:0,ingredientProductId:rice,ingredientName:'Rice',unitCode:'KG',baseUnitsPerPortion:'250'}]});
  }
  if(path===base+'/recipes/'+menu)return send({menuProductId:menu,menuName:'Tea',version:revision,revision,
   snapshotSha256:'a'.repeat(64),components:[{position:0,ingredientProductId:rice,ingredientName:'Rice',unitCode:'KG',baseUnitsPerPortion:'250'}]});
  if(path===base+'/summary')return send({kitchenAvailable:false,recipeAvailable:true,
   ticketsByStatus:[{status:'OPEN',count:1}],openTicketsByTable:[{tableId,tableName:'T8',openTickets:1}]});
  if(path===base+'/floors')return send({floors:[{id:floorId,name:'Main',active:true}],
   tables:[{id:tableId,floorId,name:'T8',active:true}]});
  if(path===base+'/tickets'&&method==='GET')return send({tickets:[ticket]});
  if(path===base+'/tickets/'+ticketId)return send({ticket:{...ticket,tableName:'T8',floorName:'Main'},
   items:[{id:'6eeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',ticketId,productId:menu,nameSnapshot:'Tea',qty:2,note:null,status:'OPEN'}]});
  if(path===base+'/tickets/'+ticketId+'/bill-handoff')return send({kind:'RESTAURANT_BILL_HANDOFF_DRAFT',
   postingAllowed:false,canonicalCheckout:'/api/shops/:shopId/bills',ticket:{id:ticketId,
    ticketNo:7,status:'OPEN',version:2,tableName:'T8',floorName:'Main'},
   cartLines:[{productId:menu,description:'Tea',qty:2,quantity:'2',note:null}]});
  if(path===base+'/tickets/'+ticketId+'/ingredient-preview')return send({ticketId,
   ticketVersion:2,ticketStatus:'OPEN',missingMenuRecipes:revision?[]:['Tea'],
   menuRecipeVersion:revision?{[menu]:revision}:{},ingredients:revision?[{productId:rice,name:'Rice',
    unitCode:'KG',requiredBaseUnits:'500',physicalBaseUnits:'5000',reservedBaseUnits:'1000',
    availableBaseUnits:'4000',sufficient:true}]:[],advisoryOnly:true,stockPostingEnabled:false,
    locationAllocationVerified:false});
  if(method!=='GET'){unexpectedWrites++;return send({code:'UNEXPECTED_MUTATION'},405);}
  return send({code:'FIXTURE_UNAVAILABLE'},404);
 });
 await page.setViewportSize({width:430,height:850});
 await page.goto('/app/restaurant');
 const editor=page.getByRole('region',{name:'Restaurant Recipe Mapping'});
 await expect(editor.getByRole('heading',{name:'Recipe → Ingredient Mapping'})).toBeVisible();
 await editor.getByLabel('Recipe menu product').selectOption(menu);
 await editor.getByLabel('Recipe ingredient 1').selectOption(rice);
 await editor.getByLabel('Recipe amount 1').fill('0.250');
 page.on('dialog',dialog=>void dialog.accept());
 await editor.getByRole('button',{name:'Recipe Version প্রকাশ করুন'}).click();
 await expect(editor.getByText(/Recipe Version 1 প্রকাশিত/)).toBeVisible();
 expect(publishCount).toBe(1);
 const panel=page.getByRole('region',{name:'Restaurant Tickets Read Model'});
 await panel.getByRole('button',{name:/#7/}).click();
 await panel.getByRole('button',{name:'Ingredient Stock Preview'}).click();
 const quote=panel.getByRole('region',{name:'Restaurant Ingredient Stock Preview'});
 await expect(quote).toContainText('Rice');
 await expect(quote).toContainText('0.5 কেজি');
 await expect(quote).toContainText('4 কেজি');
 await expect(quote).toContainText('কোনো stock কমানো হয়নি');
 expect(unexpectedWrites).toBe(0);
});
