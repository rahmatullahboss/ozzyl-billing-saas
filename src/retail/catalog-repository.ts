import type { PoolClient } from 'pg';
import { scopedTx } from '../db.js';
import type {
  RetailCategory, RetailCategoryListResponse, RetailProductPublic, RetailProductOwner,
  RetailProductsQuery, ProductCostInput, ProductCategoryInput
} from './catalog-schema.js';

export class RetailCatalogError extends Error {
  constructor(public readonly statusCode: number, public readonly code: string, message: string) {
    super(message);
    this.name = 'RetailCatalogError';
  }
}
const failure = (status: number, code: string, message: string): never => {
  throw new RetailCatalogError(status, code, message);
};
export interface RetailOwner { id: string; shopId: string }

/** Recheck owner membership/subscription INSIDE the write transaction. */
async function authorizeOwnerWrite(tx: PoolClient, owner: RetailOwner) {
  const r = await tx.query(
    'SELECT m.role,m.active,s.active_until,s.subscription_mode,s.subscription_disabled_at FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE',
    [owner.shopId, owner.id]
  );
  const member = r.rows[0];
  if (!member || member.role !== 'OWNER' || !member.active)
    failure(403, 'FORBIDDEN', 'দোকানের মালিকের অনুমতি প্রয়োজন');
  if (member.subscription_disabled_at ||
      (member.subscription_mode !== 'ONGOING' && new Date(member.active_until).getTime() <= Date.now()))
    failure(403, 'SUBSCRIPTION_EXPIRED', 'দোকানের সাবস্ক্রিপশন শেষ হয়েছে');
}
async function audit(tx: PoolClient, owner: RetailOwner, action: string, targetId: string, detail: object) {
  await tx.query(
    'INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
    [owner.shopId, owner.id, action, targetId, JSON.stringify(detail)]
  );
}
function categoryRow(r: Record<string,unknown>): RetailCategory {
  return {
    id: String(r.id), name: String(r.name),
    archivedAt: r.archived_at instanceof Date ? r.archived_at.toISOString() :
      (r.archived_at === null || r.archived_at === undefined ? null : String(r.archived_at)),
    productCount: Number(r.product_count ?? 0)
  };
}
export async function listCategories(shopId: string, includeArchived = false): Promise<RetailCategoryListResponse> {
  return scopedTx(shopId, async tx => {
    const r = await tx.query(
      'SELECT c.id,c.name,c.archived_at,COUNT(p.id)::int AS product_count FROM catalog_categories c LEFT JOIN catalog_products p ON p.shop_id=c.shop_id AND p.category_id=c.id WHERE c.shop_id=$1 AND ($2::boolean OR c.archived_at IS NULL) GROUP BY c.id,c.name,c.archived_at ORDER BY c.archived_at NULLS FIRST,lower(c.name),c.id LIMIT 500',
      [shopId, includeArchived]
    );
    return {categories:r.rows.map(categoryRow)};
  });
}
export async function createCategory(owner: RetailOwner, name: string): Promise<RetailCategory> {
  return scopedTx(owner.shopId, async tx => {
    await authorizeOwnerWrite(tx, owner);
    const r = await tx.query(
      'INSERT INTO catalog_categories(shop_id,name) VALUES($1,$2) RETURNING id,name,archived_at',
      [owner.shopId, name]
    );
    await audit(tx, owner, 'RETAIL_CATEGORY_CREATED', r.rows[0].id, {name});
    return categoryRow(r.rows[0]);
  });
}
export async function renameCategory(owner: RetailOwner, categoryId: string, name: string): Promise<RetailCategory> {
  return scopedTx(owner.shopId, async tx => {
    await authorizeOwnerWrite(tx, owner);
    const previous = await tx.query(
      'SELECT name FROM catalog_categories WHERE shop_id=$1 AND id=$2 AND archived_at IS NULL FOR UPDATE',
      [owner.shopId, categoryId]
    );
    if (!previous.rowCount) failure(404, 'CATEGORY_NOT_FOUND', 'সক্রিয় ক্যাটাগরি পাওয়া যায়নি');
    const r = await tx.query(
      'UPDATE catalog_categories SET name=$3,updated_at=now() WHERE shop_id=$1 AND id=$2 RETURNING id,name,archived_at',
      [owner.shopId, categoryId, name]
    );
    if (previous.rows[0].name !== name)
      await audit(tx, owner, 'RETAIL_CATEGORY_RENAMED', categoryId, {from:previous.rows[0].name,to:name});
    return categoryRow(r.rows[0]);
  });
}
export async function archiveCategory(owner: RetailOwner, categoryId: string): Promise<RetailCategory> {
  return scopedTx(owner.shopId, async tx => {
    await authorizeOwnerWrite(tx, owner);
    const previous = await tx.query(
      'SELECT id,name,archived_at FROM catalog_categories WHERE shop_id=$1 AND id=$2 FOR UPDATE',
      [owner.shopId, categoryId]
    );
    if (!previous.rowCount) failure(404, 'CATEGORY_NOT_FOUND', 'ক্যাটাগরি পাওয়া যায়নি');
    if (previous.rows[0].archived_at) return categoryRow(previous.rows[0]);
    const r = await tx.query(
      'UPDATE catalog_categories SET archived_at=now(),updated_at=now() WHERE shop_id=$1 AND id=$2 RETURNING id,name,archived_at',
      [owner.shopId, categoryId]
    );
    await audit(tx, owner, 'RETAIL_CATEGORY_ARCHIVED', categoryId, {name:previous.rows[0].name});
    return categoryRow(r.rows[0]);
  });
}
function toProduct(row: Record<string,unknown>): RetailProductPublic {
  return {
    id:String(row.id),name:String(row.name),sku:String(row.sku ?? ''),
    unitPriceMinor:Number(row.unit_price_minor),active:Boolean(row.active),
    trackStock:Boolean(row.track_stock),stockOnHand:Number(row.stock_on_hand),
    barcodeCode:String(row.barcode_code),categoryId:row.category_id === null ? null : String(row.category_id),
    categoryName:row.category_name === null ? null : String(row.category_name)
  };
}
export async function listRetailProducts(
  shopId: string, isOwner: boolean, filters: RetailProductsQuery
): Promise<(RetailProductPublic | RetailProductOwner)[]> {
  return scopedTx(shopId, async tx => {
    // TWO explicit projections: cashier never receives or selects cost_price_minor.
    const select = 'p.id,p.name,p.sku,p.unit_price_minor,p.active,p.track_stock,p.stock_on_hand,p.barcode_code,p.category_id,c.name AS category_name';
    const sql = 'SELECT ' + select + (isOwner ? ',p.cost_price_minor' : '') +
      ' FROM catalog_products p LEFT JOIN catalog_categories c ON c.shop_id=p.shop_id AND c.id=p.category_id' +
      ' WHERE p.shop_id=$1 AND ($2::text = \'\' OR p.name ILIKE \'%\' || $2 || \'%\' OR COALESCE(p.sku,\'\') ILIKE \'%\' || $2 || \'%\')' +
      ' AND ($3::boolean OR p.active=true)' +
      ' AND ($4::uuid IS NULL OR p.category_id=$4)' +
      ' AND (NOT $5::boolean OR p.category_id IS NULL)' +
      ' ORDER BY p.active DESC,p.name,p.id LIMIT 500';
    const categoryId = filters.categoryId && filters.categoryId !== 'uncategorized' ? filters.categoryId : null;
    const result = await tx.query(sql,[
      shopId,filters.search,isOwner && filters.includeInactive==='true',
      categoryId,filters.categoryId==='uncategorized'
    ]);
    return result.rows.map((r:Record<string,unknown>)=> {
      const product=toProduct(r);
      return isOwner ? {...product,costPriceMinor:r.cost_price_minor===null?null:Number(r.cost_price_minor)} : product;
    });
  });
}
export async function assignProductCategory(
  owner: RetailOwner, productId: string, input: ProductCategoryInput
) {
  return scopedTx(owner.shopId, async tx => {
    await authorizeOwnerWrite(tx, owner);
    const product = await tx.query(
      'SELECT category_id FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',
      [owner.shopId, productId]
    );
    if (!product.rowCount) failure(404, 'PRODUCT_NOT_FOUND', 'পণ্য পাওয়া যায়নি');
    if (input.categoryId) {
      const category = await tx.query(
        'SELECT 1 FROM catalog_categories WHERE shop_id=$1 AND id=$2 AND archived_at IS NULL FOR SHARE',
        [owner.shopId, input.categoryId]
      );
      if (!category.rowCount) failure(422, 'CATEGORY_NOT_AVAILABLE', 'এই দোকানে সক্রিয় ক্যাটাগরি পাওয়া যায়নি');
    }
    if (product.rows[0].category_id !== input.categoryId) {
      await tx.query(
        'UPDATE catalog_products SET category_id=$3,updated_at=now() WHERE shop_id=$1 AND id=$2',
        [owner.shopId,productId,input.categoryId]
      );
      await audit(tx,owner,'RETAIL_PRODUCT_CATEGORY_CHANGED',productId,{
        from:product.rows[0].category_id,to:input.categoryId
      });
    }
    return {ok:true as const,productId};
  });
}
export async function changeProductCost(owner: RetailOwner, productId: string, input: ProductCostInput) {
  return scopedTx(owner.shopId, async tx => {
    await authorizeOwnerWrite(tx,owner);
    const product = await tx.query(
      'SELECT cost_price_minor FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',
      [owner.shopId,productId]
    );
    if (!product.rowCount) failure(404,'PRODUCT_NOT_FOUND','পণ্য পাওয়া যায়নি');
    const oldCost = product.rows[0].cost_price_minor === null ? null : Number(product.rows[0].cost_price_minor);
    if (oldCost !== input.costPriceMinor) {
      await tx.query(
        'UPDATE catalog_products SET cost_price_minor=$3,updated_at=now() WHERE shop_id=$1 AND id=$2',
        [owner.shopId,productId,input.costPriceMinor]
      );
      await audit(tx,owner,'RETAIL_PRODUCT_COST_CHANGED',productId,{
        from:oldCost,to:input.costPriceMinor
      });
    }
    return {ok:true as const,productId};
  });
}
