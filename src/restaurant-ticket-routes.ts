import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {z,ZodError} from 'zod';
import {actorFromRequest, shopActor,cookieName} from './auth.js';
import {restaurantShopParams,restaurantTicketParams,ticketCreateSchema,ticketItemAddSchema,ticketStatusSchema,ticketItemUpdateSchema,kitchenDispatchInput} from './restaurant-ticket-schema.js';
import {requireRestaurantScaffoldEnabled,restaurantMutationActor} from './restaurant-scaffold-access.js';
import {restaurantBillLinkDeploymentEnabled} from './restaurant-bill-link.js';
import {restaurantKitchenEnabled} from './restaurant-kitchen-feature.js';
import {readRestaurantMenuCatalog} from './restaurant-menu-catalog.js';
import {restaurantRecipeEnabled,listRestaurantRecipes,getRestaurantRecipe,publishRestaurantRecipe,previewRestaurantIngredientStock} from './restaurant-recipe-repository.js';
import {restaurantRecipePublishInput,restaurantRecipeMenuParams} from './restaurant-recipe-schema.js';
import {queueRestaurantKitchenTicket,getRestaurantKitchenDispatch,listRestaurantKitchenQueue} from './restaurant-kitchen-repository.js';
import {restaurantIngredientReadinessEnabled,listRestaurantIngredientLocations,previewKotIngredientLocationReadiness} from './restaurant-ingredient-readiness.js';
import {readRestaurantPreparedCapability,readRestaurantPreparationProgress,confirmRestaurantPreparedIngredients,cancelRestaurantPreparedFoodAsWaste} from './restaurant-preparation-repository.js';
import {readRestaurantRefundSource} from './restaurant-refund-readiness.js';
import {readRestaurantFoodCostMonth} from './restaurant-food-cost-report.js';
import {recordRestaurantPreparedFullRefund,readRestaurantPreparedRefundCapability} from './restaurant-prepared-recorded-refund.js';
import {RestaurantTicketError, listRestaurantTickets, createRestaurantTicket, addRestaurantTicketItem, updateRestaurantTicketStatus, getRestaurantTicket, restaurantSummary, getRestaurantTicketKot, getRestaurantTicketBillHandoff, updateRestaurantTicketItem, voidRestaurantTicketItem, listOpenRestaurantTicketsByTable} from './restaurant-ticket-repository.js';

async function requireMember(request:FastifyRequest, shopId:string){
  const actor=await actorFromRequest(request);
  if(!actor) throw new RestaurantTicketError(401,'NOT_AUTHENTICATED','লগইন করুন');
  const member=await shopActor(request, shopId);
  if(!member) throw new RestaurantTicketError(403,'FORBIDDEN','এই দোকানে অনুমতি নেই');
  await requireRestaurantScaffoldEnabled(request,member);
  return member;
}
async function guarded(reply:FastifyReply, run:()=>Promise<unknown>){
  try { return await run(); }
  catch (e) {
    if (e instanceof RestaurantTicketError) return reply.code(e.statusCode).send({code:e.code,message:e.message});
    if (e instanceof ZodError) return reply.code(422).send({code:'VALIDATION_ERROR',message:'ফর্মের তথ্য সঠিক নয়'});
    if (e && typeof e==='object' && 'code' in e && (e as any).code==='23505') return reply.code(409).send({code:'RESTAURANT_CONFLICT',message:'একই তথ্য আবার পাঠানো হয়েছে বা দ্বন্দ্ব আছে'});
    if (e && typeof e==='object' && 'code' in e && ((e as any).code==='23503' || (e as any).code==='23514')) return reply.code(422).send({code:'RESTAURANT_CONSTRAINT',message:'Restaurant তথ্যের শর্ত পূরণ হয়নি'});
    throw e;
  }
}

export async function registerRestaurantTicketRoutes(app:FastifyInstance):Promise<void>{
  const mutation={config:{rateLimit:{max:60,timeWindow:'1 minute'}}} as const;
  app.get('/api/shops/:shopId/restaurant/summary', (request,reply)=>guarded(reply, async()=>{
    const {shopId}=restaurantShopParams.parse((request as any).params);
    await requireMember(request, shopId);
    return {...await restaurantSummary(shopId),kitchenAvailable:restaurantKitchenEnabled(),recipeAvailable:restaurantRecipeEnabled()};
  }));
  app.get('/api/shops/:shopId/restaurant/tables/:tableId/open-tickets', (request,reply)=>guarded(reply, async()=>{
    const p=(request as any).params as {shopId:string;tableId:string};
    const {shopId}=restaurantShopParams.parse({shopId:p.shopId});
    const tableId=z.string().uuid().parse(p.tableId);
    await requireMember(request, shopId);
    return listOpenRestaurantTicketsByTable(shopId, tableId);
  }));
  app.get('/api/shops/:shopId/restaurant/tickets', (request,reply)=>guarded(reply, async()=>{
    const {shopId}=restaurantShopParams.parse((request as any).params);
    await requireMember(request, shopId);
    const status = typeof (request as any).query?.status==='string' ? (request as any).query.status : undefined;
    return listRestaurantTickets(shopId, status);
  }));
  app.post('/api/shops/:shopId/restaurant/tickets', mutation, (request,reply)=>guarded(reply, async()=>{
    const {shopId}=restaurantShopParams.parse((request as any).params);
    const member=await requireMember(request, shopId);
    const input=ticketCreateSchema.parse((request as any).body);
    return createRestaurantTicket(restaurantMutationActor(request,member), input);
  }));
  app.get('/api/shops/:shopId/restaurant/tickets/:ticketId', (request,reply)=>guarded(reply, async()=>{
    const {shopId,ticketId}=restaurantTicketParams.parse((request as any).params);
    await requireMember(request, shopId);
    return getRestaurantTicket(shopId,ticketId);
  }));
  app.post('/api/shops/:shopId/restaurant/tickets/:ticketId/items', mutation, (request,reply)=>guarded(reply, async()=>{
    const {shopId,ticketId}=restaurantTicketParams.parse((request as any).params);
    const member=await requireMember(request, shopId);
    const input=ticketItemAddSchema.parse((request as any).body);
    return addRestaurantTicketItem(restaurantMutationActor(request,member), ticketId, input);
  }));
  app.patch('/api/shops/:shopId/restaurant/tickets/:ticketId/items/:itemId', mutation, (request,reply)=>guarded(reply, async()=>{
    const params = (request as any).params as {shopId:string;ticketId:string;itemId:string};
    const {shopId,ticketId}=restaurantTicketParams.parse({shopId:params.shopId,ticketId:params.ticketId});
    const itemId = z.string().uuid().parse(params.itemId);
    const member=await requireMember(request, shopId);
    const input=ticketItemUpdateSchema.parse((request as any).body);
    return updateRestaurantTicketItem(restaurantMutationActor(request,member), ticketId, itemId, input);
  }));
  const voidItem = (request:FastifyRequest,reply:FastifyReply)=>guarded(reply, async()=>{
    const params = (request as any).params as {shopId:string;ticketId:string;itemId:string};
    const {shopId,ticketId}=restaurantTicketParams.parse({shopId:params.shopId,ticketId:params.ticketId});
    const itemId = z.string().uuid().parse(params.itemId);
    const member=await requireMember(request, shopId);
    return voidRestaurantTicketItem(restaurantMutationActor(request,member), ticketId, itemId);
  });
  app.post('/api/shops/:shopId/restaurant/tickets/:ticketId/items/:itemId/void', mutation, voidItem);
  app.delete('/api/shops/:shopId/restaurant/tickets/:ticketId/items/:itemId', mutation, voidItem);
  app.get('/api/shops/:shopId/restaurant/tickets/:ticketId/bill-handoff', (request,reply)=>guarded(reply, async()=>{
    const {shopId,ticketId}=restaurantTicketParams.parse((request as any).params);
    await requireMember(request, shopId);
    return {...await getRestaurantTicketBillHandoff(shopId,ticketId),linkAvailable:restaurantBillLinkDeploymentEnabled(),kitchenAvailable:restaurantKitchenEnabled()};
  }));
  app.get('/api/shops/:shopId/restaurant/tickets/:ticketId/kot', (request,reply)=>guarded(reply, async()=>{
    const {shopId,ticketId}=restaurantTicketParams.parse((request as any).params);
    await requireMember(request, shopId);
    return {...await getRestaurantTicketKot(shopId,ticketId),kitchenAvailable:restaurantKitchenEnabled()};
  }));
  // A menu entry must keep its canonical Product ID into the ticket/KOT.
  // Ingredients (stock-tracked catalog products) are not prepared-menu items.
  app.get('/api/shops/:shopId/restaurant/menu-catalog',
   {config:{rateLimit:{max:30,timeWindow:'1 minute'}}},
   (request,reply)=>guarded(reply,async()=>{
    reply.header('cache-control','private, no-store');
    const {shopId}=restaurantShopParams.parse((request as any).params);
    await requireMember(request,shopId);
    const filter=z.object({
     search:z.string().trim().max(100).default(''),
     limit:z.coerce.number().int().min(1).max(100).default(50)
    }).strict().parse((request as any).query);
    return readRestaurantMenuCatalog(shopId,filter.search,filter.limit);
   }));
  app.get('/api/shops/:shopId/restaurant/recipes',(request,reply)=>guarded(reply,async()=>{
    const {shopId}=restaurantShopParams.parse((request as any).params);
    await requireMember(request,shopId);
    return listRestaurantRecipes(shopId);
  }));
  app.get('/api/shops/:shopId/restaurant/recipes/:menuProductId',(request,reply)=>guarded(reply,async()=>{
    const {shopId,menuProductId}=restaurantRecipeMenuParams.parse((request as any).params);
    await requireMember(request,shopId);
    return getRestaurantRecipe(shopId,menuProductId);
  }));
  app.post('/api/shops/:shopId/restaurant/recipes',mutation,(request,reply)=>guarded(reply,async()=>{
    const {shopId}=restaurantShopParams.parse((request as any).params);
    const member=await requireMember(request,shopId);
    if(member.role!=='OWNER')throw new RestaurantTicketError(403,'RECIPE_OWNER_ONLY','শুধু দোকানের মালিক Recipe প্রকাশ করতে পারবেন');
    const input=restaurantRecipePublishInput.parse((request as any).body);
    return publishRestaurantRecipe(restaurantMutationActor(request,member),input);
  }));
  app.get('/api/shops/:shopId/restaurant/tickets/:ticketId/ingredient-preview',(request,reply)=>guarded(reply,async()=>{
    const {shopId,ticketId}=restaurantTicketParams.parse((request as any).params);
    await requireMember(request,shopId);
    return previewRestaurantIngredientStock(shopId,ticketId);
  }));

  // Owner-only: source stock and acquisition costs are commercially sensitive.
  // Distinct from Kitchen Queue operator access; never trusts a Cashier claim.
  app.get('/api/shops/:shopId/restaurant/ingredient-locations',
   {config:{rateLimit:{max:20,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{
    const {shopId}=restaurantShopParams.parse((request as any).params);
    const member=await requireMember(request,shopId);
    if(member.role!=='OWNER')throw new RestaurantTicketError(403,'RECIPE_COST_OWNER_ONLY','Ingredient cost শুধুমাত্র Owner দেখতে পারবেন');
    if(!restaurantIngredientReadinessEnabled())
      throw new RestaurantTicketError(503,'RECIPE_READINESS_DISABLED','Restaurant Ingredient Readiness চালু নেই');
    return listRestaurantIngredientLocations(shopId);
  }));
  app.get('/api/shops/:shopId/restaurant/tickets/:ticketId/ingredient-readiness',
   {config:{rateLimit:{max:20,timeWindow:'1 minute'}}},(request,reply)=>guarded(reply,async()=>{
    const {shopId,ticketId}=restaurantTicketParams.parse((request as any).params);
    const {sourceLocationId}=z.object({sourceLocationId:z.string().uuid()}).strict().parse((request as any).query);
    const member=await requireMember(request,shopId);
    if(member.role!=='OWNER')throw new RestaurantTicketError(403,'RECIPE_COST_OWNER_ONLY','Ingredient cost শুধুমাত্র Owner দেখতে পারবেন');
    if(!restaurantIngredientReadinessEnabled())
      throw new RestaurantTicketError(503,'RECIPE_READINESS_DISABLED','Restaurant Ingredient Readiness চালু নেই');
    return previewKotIngredientLocationReadiness(shopId,ticketId,sourceLocationId);
  }));
  app.get('/api/shops/:shopId/restaurant/tickets/:ticketId/prepared-progress',
   {config:{rateLimit:{max:20,timeWindow:'1 minute'}}},
   (request,reply)=>guarded(reply,async()=>{
    reply.header('cache-control','private, no-store');
    const {shopId,ticketId}=restaurantTicketParams.parse((request as any).params);
    const member=await requireMember(request,shopId);
    if(member.role!=='OWNER')
      throw new RestaurantTicketError(403,'RESTAURANT_PREPARED_OWNER_ONLY',
       'Original KOT Stock হিসাব শুধু Owner দেখতে পারবেন');
    return readRestaurantPreparationProgress(shopId,ticketId);
   }));
  // Presentation hint only. Never authorizes the mutation itself.
  app.get('/api/shops/:shopId/restaurant/prepared-capability',
    {config:{rateLimit:{max:20,timeWindow:'1 minute'}}},
    (request,reply)=>guarded(reply,async()=>{
      const {shopId}=restaurantShopParams.parse((request as any).params);
      const member=await requireMember(request,shopId);
      if(member.role!=='OWNER')
        throw new RestaurantTicketError(403,'RESTAURANT_PREPARED_OWNER_ONLY','Owner অনুমতি প্রয়োজন');
      return readRestaurantPreparedCapability(shopId);
    }));
  // REST-09L: original preparation-month Food Cost, sold/waste subsets,
  // as-of classification only; no new GL postings or financial authority.
  app.get('/api/shops/:shopId/restaurant/food-cost-month',
   {config:{rateLimit:{max:20,timeWindow:'1 minute'}}},
   (request,reply)=>guarded(reply,async()=>{
    reply.header('cache-control','private, no-store');
    const {shopId}=restaurantShopParams.parse((request as any).params);
    const member=await requireMember(request,shopId);
    if(member.role!=='OWNER')
     throw new RestaurantTicketError(403,'RESTAURANT_FOOD_COST_OWNER_ONLY',
      'Food Cost ও Waste হিসাব শুধু Owner দেখতে পারবেন');
    const {month}=z.object({month:z.string().regex(/^20[0-9]{2}-(?:0[1-9]|1[0-2])$/)})
      .strict().parse((request as any).query);
    return readRestaurantFoodCostMonth(shopId,month);
   }));
  // Owner-only UI hint; original refund definer still independently checks
  // role, source, invoice lock, full payment and GL before any transaction.
  app.get('/api/shops/:shopId/restaurant/refund-capability',
    {config:{rateLimit:{max:20,timeWindow:'1 minute'}}},
    (request,reply)=>guarded(reply,async()=>{
     reply.header('cache-control','private, no-store');
     const {shopId}=restaurantShopParams.parse((request as any).params);
     const member=await requireMember(request,shopId);
     if(member.role!=='OWNER')throw new RestaurantTicketError(403,
       'RESTAURANT_REFUND_OWNER_ONLY','Owner অনুমতি প্রয়োজন');
     const token=request.cookies?.[cookieName];
     if(!token)throw new RestaurantTicketError(401,'NOT_AUTHENTICATED','লগইন করুন');
     return readRestaurantPreparedRefundCapability(shopId,token);
    }));
  // REST-09M: Recorded FULL Restaurant refund only. NO external money sent,
  // no cooked raw-stock restock. Independent HTTP+SQL release flags default OFF.
  app.post('/api/shops/:shopId/restaurant/bills/:invoiceId/recorded-refund',
   {config:{rateLimit:{max:8,timeWindow:'1 hour'}}},
   (request,reply)=>guarded(reply,async()=>{
    reply.header('cache-control','private, no-store');
    const params=z.object({shopId:z.string().uuid(),invoiceId:z.string().uuid()})
      .strict().parse((request as any).params);
    const member=await requireMember(request,params.shopId);
    if(member.role!=='OWNER')
     throw new RestaurantTicketError(403,'RESTAURANT_REFUND_OWNER_ONLY',
      'Restaurant Recorded Refund শুধু Owner করতে পারবেন');
    const token=request.cookies?.[cookieName];
    if(!token)throw new RestaurantTicketError(401,'NOT_AUTHENTICATED','লগইন করুন');
    const key=z.string().regex(/^[A-Za-z0-9_-]{16,100}$/)
      .parse(request.headers['idempotency-key']);
    const body=z.object({
      expectedTotalMinor:z.number().int().positive().max(9007199254740991),
      method:z.enum(['CASH','MANUAL_BANK','MANUAL_MOBILE']),
      reason:z.string().trim().min(4).max(300),
      reference:z.string().trim().min(1).max(120).nullable().optional()
    }).strict().parse((request as any).body);
    const receipt=await recordRestaurantPreparedFullRefund(
      params.shopId,params.invoiceId,member.id,token,key,body);
    return reply.code(receipt.exactReplay?200:201).send(receipt);
   }));
  // REST-09K: Owner-only read-only money/ingredient invoice reconciliation;
  // it NEVER authorizes Retail/G16 stock return, refund or bank outflow.
  app.get('/api/shops/:shopId/restaurant/tickets/:ticketId/refund-readiness',
   {config:{rateLimit:{max:20,timeWindow:'1 minute'}}},
   (request,reply)=>guarded(reply,async()=>{
    reply.header('cache-control','private, no-store');
    const {shopId,ticketId}=restaurantTicketParams.parse((request as any).params);
    const member=await requireMember(request,shopId);
    if(member.role!=='OWNER')
     throw new RestaurantTicketError(403,'RESTAURANT_REFUND_OWNER_ONLY',
      'Restaurant অর্থ ও GL Source শুধু Owner দেখতে পারবেন');
    return readRestaurantRefundSource(shopId,ticketId);
   }));
  // Restricted, double-flagged Owner confirmation. Posting never unlocks
  // checkout until Finance/GL, wastage and refund integration are verified.
  app.post('/api/shops/:shopId/restaurant/tickets/:ticketId/prepared',
    {config:{rateLimit:{max:10,timeWindow:'1 minute'}}},
    (request,reply)=>guarded(reply,async()=>{
      const {shopId,ticketId}=restaurantTicketParams.parse((request as any).params);
      const member=await requireMember(request,shopId);
      if(member.role!=='OWNER')throw new RestaurantTicketError(403,'RESTAURANT_PREPARED_OWNER_ONLY','Owner অনুমতি প্রয়োজন');
      const input=z.object({
        sourceLocationId:z.string().uuid(),
        requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
        items:z.array(z.object({
          ticketItemId:z.string().uuid(),
          portions:z.number().int().min(1).max(100000)
        }).strict()).min(1).max(100)
      }).strict().parse((request as any).body);
      return confirmRestaurantPreparedIngredients(restaurantMutationActor(request,member),ticketId,input,request.cookies?.[cookieName]??'');
    }));
  // Distinct from customer refund: already cooked ingredients cannot return
  // to raw stock. Only Owner can cancel a KOT as recorded Food Wastage.
  app.post('/api/shops/:shopId/restaurant/tickets/:ticketId/waste',
    {config:{rateLimit:{max:10,timeWindow:'1 minute'}}},
    (request,reply)=>guarded(reply,async()=>{
      const {shopId,ticketId}=restaurantTicketParams.parse((request as any).params);
      const member=await requireMember(request,shopId);
      if(member.role!=='OWNER')
        throw new RestaurantTicketError(403,'RESTAURANT_FOOD_WASTE_OWNER_ONLY','Owner অনুমতি প্রয়োজন');
      const input=z.object({
        expectedVersion:z.number().int().min(1),
        requestKey:z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
        reason:z.string().trim().min(5).max(300)
      }).strict().parse((request as any).body);
      return cancelRestaurantPreparedFoodAsWaste(
        restaurantMutationActor(request,member),ticketId,input,
        request.cookies?.[cookieName]??'');
    }));
  app.get('/api/shops/:shopId/restaurant/kitchen-queue',(request,reply)=>guarded(reply,async()=>{
    const {shopId}=restaurantShopParams.parse((request as any).params);
    await requireMember(request,shopId);
    return listRestaurantKitchenQueue(shopId);
  }));
  app.get('/api/shops/:shopId/restaurant/tickets/:ticketId/kitchen-dispatch',(request,reply)=>guarded(reply,async()=>{
    const {shopId,ticketId}=restaurantTicketParams.parse((request as any).params);
    await requireMember(request,shopId);
    return getRestaurantKitchenDispatch(shopId,ticketId);
  }));
  app.post('/api/shops/:shopId/restaurant/tickets/:ticketId/kitchen-dispatch',mutation,
    (request,reply)=>guarded(reply,async()=>{
      const {shopId,ticketId}=restaurantTicketParams.parse((request as any).params);
      const member=await requireMember(request,shopId);
      const input=kitchenDispatchInput.parse((request as any).body);
      return queueRestaurantKitchenTicket(restaurantMutationActor(request,member),ticketId,
        input.expectedVersion,input.requestKey);
    }));
  app.post('/api/shops/:shopId/restaurant/tickets/:ticketId/status', mutation, (request,reply)=>guarded(reply, async()=>{
    const {shopId,ticketId}=restaurantTicketParams.parse((request as any).params);
    const member=await requireMember(request, shopId);
    const input=ticketStatusSchema.parse((request as any).body);
    return updateRestaurantTicketStatus(restaurantMutationActor(request,member), ticketId, input.status);
  }));
}
