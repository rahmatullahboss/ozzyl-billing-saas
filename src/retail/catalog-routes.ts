import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError, z } from 'zod';
import { actorFromRequest, shopActor, type ShopActor } from '../auth.js';
import {
  retailId, categoryCreateSchema, categoryRenameSchema, productCategorySchema,
  productCostSchema, retailProductsQuerySchema, categoryQuerySchema
} from './catalog-schema.js';
import {
  RetailCatalogError, listCategories, createCategory, renameCategory,
  archiveCategory, listRetailProducts, assignProductCategory, changeProductCost
} from './catalog-repository.js';

const paramsShop=z.object({shopId:retailId});
const paramsCategory=paramsShop.extend({categoryId:retailId});
const paramsProduct=paramsShop.extend({productId:retailId});

async function requireRetailMember(request: FastifyRequest, shopId: string, ownerOnly = false): Promise<ShopActor> {
  const actor=await actorFromRequest(request);
  if (!actor) throw new RetailCatalogError(401,'NOT_AUTHENTICATED','লগইন করুন');
  const member=await shopActor(request,shopId);
  if (!member || (ownerOnly && member.role!=='OWNER'))
    throw new RetailCatalogError(403,'FORBIDDEN','এই দোকানে অনুমতি নেই');
  return member;
}
async function guarded(reply: FastifyReply, run: () => Promise<unknown>) {
  try { return await run(); }
  catch (e) {
    if (e instanceof RetailCatalogError)
      return reply.code(e.statusCode).send({code:e.code,message:e.message});
    if (e instanceof ZodError)
      return reply.code(422).send({code:'VALIDATION_ERROR',message:'ফর্মের তথ্য সঠিক নয়'});
    if (e && typeof e==='object' && 'code' in e && e.code==='23505')
      return reply.code(409).send({code:'CATEGORY_EXISTS',message:'এই নামের ক্যাটাগরি আগেই আছে'});
    if (e && typeof e==='object' && 'code' in e && e.code==='23503')
      return reply.code(422).send({code:'INVALID_CATEGORY',message:'ক্যাটাগরি সম্পর্ক সঠিক নয়'});
    throw e;
  }
}

/**
 * Agent 00: call await registerRetailCatalogRoutes(app) once after cookie plugin
 * and before app.ready(). Separate /retail prefix avoids conflict with old routes.
 */
export async function registerRetailCatalogRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/shops/:shopId/retail/categories', (request,reply)=>guarded(reply,async()=>{
    const {shopId}=paramsShop.parse(request.params);
    const member=await requireRetailMember(request,shopId);
    const {includeArchived}=categoryQuerySchema.parse(request.query);
    return listCategories(shopId,member.role==='OWNER' && includeArchived==='true');
  }));
  app.post('/api/shops/:shopId/retail/categories', (request,reply)=>guarded(reply,async()=>{
    const {shopId}=paramsShop.parse(request.params);
    const owner=await requireRetailMember(request,shopId,true);
    const {name}=categoryCreateSchema.parse(request.body);
    const category=await createCategory(owner,name);
    return reply.code(201).send({category});
  }));
  app.patch('/api/shops/:shopId/retail/categories/:categoryId', (request,reply)=>guarded(reply,async()=>{
    const {shopId,categoryId}=paramsCategory.parse(request.params);
    const owner=await requireRetailMember(request,shopId,true);
    const {name}=categoryRenameSchema.parse(request.body);
    return {category:await renameCategory(owner,categoryId,name)};
  }));
  app.post('/api/shops/:shopId/retail/categories/:categoryId/archive', (request,reply)=>guarded(reply,async()=>{
    const {shopId,categoryId}=paramsCategory.parse(request.params);
    const owner=await requireRetailMember(request,shopId,true);
    return {category:await archiveCategory(owner,categoryId)};
  }));
  app.get('/api/shops/:shopId/retail/products', (request,reply)=>guarded(reply,async()=>{
    const {shopId}=paramsShop.parse(request.params);
    const member=await requireRetailMember(request,shopId);
    const filters=retailProductsQuerySchema.parse(request.query);
    return {products:await listRetailProducts(shopId,member.role==='OWNER',filters)};
  }));
  app.patch('/api/shops/:shopId/retail/products/:productId/category', (request,reply)=>guarded(reply,async()=>{
    const {shopId,productId}=paramsProduct.parse(request.params);
    const owner=await requireRetailMember(request,shopId,true);
    const input=productCategorySchema.parse(request.body);
    return assignProductCategory(owner,productId,input);
  }));
  app.patch('/api/shops/:shopId/retail/products/:productId/cost', (request,reply)=>guarded(reply,async()=>{
    const {shopId,productId}=paramsProduct.parse(request.params);
    const owner=await requireRetailMember(request,shopId,true);
    const input=productCostSchema.parse(request.body);
    return changeProductCost(owner,productId,input);
  }));
}
