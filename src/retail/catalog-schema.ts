import { z } from 'zod';

export const retailId = z.string().uuid();
export const categoryCreateSchema = z.object({
  name: z.string().trim().min(1).max(100)
}).strict();
export const categoryRenameSchema = categoryCreateSchema;
export const productCategorySchema = z.object({
  categoryId: retailId.nullable()
}).strict();
export const productCostSchema = z.object({
  costPriceMinor: z.number().int().safe().min(0).max(10_000_000_000).nullable()
}).strict();
export const retailProductsQuerySchema = z.object({
  search: z.string().trim().max(100).default(''),
  categoryId: z.union([retailId, z.literal('uncategorized')]).optional(),
  includeInactive: z.enum(['true','false']).default('false')
}).strict();
export const categoryQuerySchema = z.object({
  includeArchived: z.enum(['true','false']).default('false')
}).strict();

export type CategoryCreateInput = z.infer<typeof categoryCreateSchema>;
export type CategoryRenameInput = z.infer<typeof categoryRenameSchema>;
export type ProductCategoryInput = z.infer<typeof productCategorySchema>;
export type ProductCostInput = z.infer<typeof productCostSchema>;
export type RetailProductsQuery = z.infer<typeof retailProductsQuerySchema>;

export interface RetailCategory {
  id: string;
  name: string;
  archivedAt: string | null;
  productCount: number;
}
export interface RetailCategoryListResponse { categories: RetailCategory[] }
export interface RetailCategoryResponse { category: RetailCategory }
export interface RetailProductPublic {
  id: string;
  name: string;
  sku: string;
  unitPriceMinor: number;
  active: boolean;
  trackStock: boolean;
  stockOnHand: number;
  barcodeCode: string;
  categoryId: string | null;
  categoryName: string | null;
}
export interface RetailProductOwner extends RetailProductPublic {
  costPriceMinor: number | null;
}
export type RetailProductsResponse = {
  products: RetailProductPublic[] | RetailProductOwner[];
};
export interface RetailMutationResponse { ok: true; productId: string }
export interface RetailApiError { code: string; message: string }

/**
 * Routes (mounted by Agent 00):
 * GET    /api/shops/:shopId/retail/categories
 * POST   /api/shops/:shopId/retail/categories
 * PATCH  /api/shops/:shopId/retail/categories/:categoryId
 * POST   /api/shops/:shopId/retail/categories/:categoryId/archive
 * GET    /api/shops/:shopId/retail/products
 * PATCH  /api/shops/:shopId/retail/products/:productId/category
 * PATCH  /api/shops/:shopId/retail/products/:productId/cost
 */
