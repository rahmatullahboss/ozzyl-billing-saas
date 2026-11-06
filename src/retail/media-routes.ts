import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { PoolClient } from 'pg';
import { actorFromRequest, shopActor, activeSubscription, type ShopActor } from '../auth.js';
import { scopedTx } from '../db.js';
import {
  MediaError, checkImageEnvelope, mediaError, imageParams, mediaIdempotencyKey,
  mapImageRow, requestDigest, binaryDigest, MEDIA_MAX_UPLOAD_BYTES,
  type ProductImageMeta
} from './media-schema.js';
import {
  configuredMediaStore, normalizeImage, type MediaStore, type StoredImage
} from './media-store.js';

export type ProductMediaRoutesOptions = {
  /** Only for isolated tests. Production must use configured private storage. */
  store?: MediaStore;
  /** Only for isolated test doubles; real runtime requires the Sharp decoder. */
  transform?: (bytes: Buffer, declaredType: string) => Promise<StoredImage>;
};

async function membership(request: FastifyRequest, shopId: string, ownerOnly = false): Promise<ShopActor> {
  const identity = await actorFromRequest(request);
  if (!identity) mediaError(401,'NOT_AUTHENTICATED','লগইন করুন');
  const actor = await shopActor(request,shopId);
  if (!actor || (ownerOnly && actor.role !== 'OWNER')) {
    mediaError(403,'FORBIDDEN','এই দোকানের মিডিয়া দেখার অনুমতি নেই');
  }
  return actor;
}
/** Lock authorization evidence inside the same transaction as every mutation.
 * A simultaneous membership revocation cannot bypass the owner-only rule.
 */
async function currentOwner(tx: PoolClient, actor: ShopActor): Promise<void> {
  const r = await tx.query(
    `SELECT m.role,m.active,s.active_until,s.subscription_mode,s.subscription_disabled_at
       FROM memberships m JOIN shops s ON s.id=m.shop_id
      WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE OF m,s`,
    [actor.shopId,actor.id]
  );
  const a = r.rows[0];
  if (!a || !a.active || a.role !== 'OWNER') mediaError(403,'FORBIDDEN','দোকানের মালিকের অনুমতি বাতিল হয়েছে');
  if (a.subscription_disabled_at ||
      (a.subscription_mode !== 'ONGOING' && new Date(a.active_until).getTime() <= Date.now())) {
    mediaError(403,'SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ হয়েছে');
  }
}
function uploadKey(request: FastifyRequest): string {
  const raw = request.headers['idempotency-key'];
  if (typeof raw !== 'string' || !mediaIdempotencyKey.safeParse(raw).success) {
    mediaError(422,'IDEMPOTENCY_REQUIRED','ছবি পরিবর্তনের নিরাপদ রিকোয়েস্ট আইডি প্রয়োজন');
  }
  return raw;
}
async function productLocked(tx: PoolClient, shopId: string, productId: string): Promise<void> {
  const result = await tx.query('SELECT id FROM catalog_products WHERE shop_id=$1 AND id=$2 FOR UPDATE',[shopId,productId]);
  if (!result.rowCount) mediaError(404,'PRODUCT_NOT_FOUND','পণ্য পাওয়া যায়নি');
}
async function imageRow(tx: PoolClient, shopId: string, productId: string): Promise<Record<string, unknown> | undefined> {
  const r = await tx.query('SELECT content_sha256,width,height,byte_size,updated_at,object_key FROM product_media WHERE shop_id=$1 AND product_id=$2',[shopId,productId]);
  return r.rows[0];
}
function headers(reply: FastifyReply): void {
  reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff');
}
const copyResponse = (image: ProductImageMeta | null, replayed = false) => ({image,replayed});

/** Isolated, owner-only product-image routes. Agent 00 registers this in src/app.ts.
 * No route accepts an object key, filename, storage path, or remote URL.
 */
export async function registerProductMediaRoutes(app: FastifyInstance, options: ProductMediaRoutesOptions = {}): Promise<void> {
  await app.register(async instance => {
    instance.setErrorHandler((error, request, reply) => {
      if (error instanceof MediaError) {
        return reply.code(error.statusCode).send({code:error.code,message:error.message});
      }
      if (error && typeof error === 'object' && 'statusCode' in error &&
        typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 500) {
        return reply.code(error.statusCode).send({code:'INVALID_IMAGE_REQUEST',message:'ছবির অনুরোধ সঠিক নয়'});
      }
      request.log.error({err:error},'Product media route failed');
      return reply.code(500).send({code:'MEDIA_INTERNAL_ERROR',message:'ছবি সংরক্ষণ করা যায়নি'});
    });
    for (const contentType of ['image/jpeg','image/png','image/webp']) {
      instance.addContentTypeParser(contentType, {parseAs:'buffer',bodyLimit:MEDIA_MAX_UPLOAD_BYTES},(_request,body,done) => {
        done(null,body);
      });
    }
    const getStore = () => options.store ? Promise.resolve(options.store) : configuredMediaStore();
    const transform = options.transform ?? normalizeImage;

    instance.get('/api/shops/:shopId/products/:productId/image/meta', async(request,reply) => {
      const {shopId,productId}=imageParams.parse(request.params);
      await membership(request,shopId);
      headers(reply);
      return scopedTx(shopId,async tx => {
        const product = await tx.query('SELECT id FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopId,productId]);
        if (!product.rowCount) mediaError(404,'PRODUCT_NOT_FOUND','পণ্য পাওয়া যায়নি');
        return {image:mapImageRow(shopId,productId,await imageRow(tx,shopId,productId))};
      });
    });

    instance.get('/api/shops/:shopId/products/:productId/image', async(request,reply) => {
      const {shopId,productId}=imageParams.parse(request.params);
      await membership(request,shopId);
      const current = await scopedTx(shopId,async tx => {
        const found = await tx.query('SELECT id FROM catalog_products WHERE shop_id=$1 AND id=$2',[shopId,productId]);
        if (!found.rowCount) mediaError(404,'PRODUCT_NOT_FOUND','পণ্য পাওয়া যায়নি');
        return imageRow(tx,shopId,productId);
      });
      if (!current) mediaError(404,'IMAGE_NOT_FOUND','এই পণ্যের ছবি নেই');
      const store = await getStore();
      let bytes: Buffer;
      try { bytes = await store.read(String(current.object_key)); }
      catch(error) {
        request.log.error({err:error,shopId,productId},'Product image object not accessible');
        mediaError(503,'MEDIA_UNAVAILABLE','ছবিটি এখন পাওয়া যাচ্ছে না');
      }
      if (bytes.length === 0 || bytes.length > 512 * 1024 ||
          binaryDigest(bytes) !== current.content_sha256) {
        request.log.error({shopId,productId},'Product image digest mismatch');
        mediaError(503,'MEDIA_UNAVAILABLE','ছবিটি যাচাই করা যাচ্ছে না');
      }
      headers(reply);
      reply.header('Content-Type','image/webp');
      return reply.send(bytes);
    });

    instance.put('/api/shops/:shopId/products/:productId/image',
      {bodyLimit:MEDIA_MAX_UPLOAD_BYTES,config:{rateLimit:{max:20,timeWindow:'1 hour'}}},
      async(request,reply) => {
        const {shopId,productId}=imageParams.parse(request.params);
        const actor=await membership(request,shopId,true);
        if (!activeSubscription(actor)) mediaError(403,'SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ হয়েছে');
        const key=uploadKey(request);
        const declaredType=String(request.headers['content-type']??'');
        checkImageEnvelope(request.body,declaredType);
        const body=request.body as Buffer;
        const hash=requestDigest(body,declaredType);
        // Fail closed before processing if the durable location is absent.
        const store=await getStore();
        const normalized=await transform(body,declaredType);
        const newKey=await store.write(normalized.bytes);
        let newKeyUsed=false;
        let previousKey: string | null=null;
        let response: {image:ProductImageMeta|null;replayed:boolean};
        try {
          response = await scopedTx(shopId,async tx => {
            await currentOwner(tx,actor);
            await productLocked(tx,shopId,productId);
            const event=await tx.query(
              'SELECT request_hash FROM product_media_events WHERE shop_id=$1 AND product_id=$2 AND request_key=$3',
              [shopId,productId,key]);
            if (event.rowCount) {
              if (event.rows[0].request_hash !== hash) mediaError(409,'IDEMPOTENCY_MISMATCH','একই রিকোয়েস্ট আইডি অন্য ছবিতে ব্যবহার করা হয়েছে');
              return copyResponse(mapImageRow(shopId,productId,await imageRow(tx,shopId,productId)),true);
            }
            const before=await tx.query(
              'SELECT object_key FROM product_media WHERE shop_id=$1 AND product_id=$2 FOR UPDATE',[shopId,productId]);
            previousKey=before.rows[0]?.object_key??null;
            const saved=await tx.query(
              `INSERT INTO product_media(shop_id,product_id,object_key,byte_size,width,height,content_sha256,created_by,updated_by)
              VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)
              ON CONFLICT(shop_id,product_id) DO UPDATE SET
                 object_key=excluded.object_key,byte_size=excluded.byte_size,width=excluded.width,
                 height=excluded.height,content_sha256=excluded.content_sha256,
                 updated_by=excluded.updated_by,updated_at=now()
              RETURNING content_sha256,width,height,byte_size,updated_at`,
              [shopId,productId,newKey,normalized.bytes.length,normalized.width,normalized.height,binaryDigest(normalized.bytes),actor.id]
            );
            await tx.query(
              `INSERT INTO product_media_events(shop_id,product_id,actor_user_id,action,request_key,request_hash,previous_key,next_key)
                VALUES($1,$2,$3,'UPLOAD',$4,$5,$6,$7)`,
              [shopId,productId,actor.id,key,hash,previousKey,newKey]
            );
            return copyResponse(mapImageRow(shopId,productId,saved.rows[0]));
          });
          newKeyUsed=!response.replayed;
        } finally {
          if (!newKeyUsed) await store.remove(newKey).catch(err=>request.log.error({err},'Orphan upload cleanup failed'));
        }
        // Keep superseded objects privately until a verified DB+media recovery
        // checkpoint has aged out. Immediate deletion could invalidate a just-
        // captured database snapshot while its media archive is still running.
        // These keys are not exposed by any API after the metadata switch.
        headers(reply);
        return reply.code(response.replayed?200:201).send(response);
      });

    instance.delete('/api/shops/:shopId/products/:productId/image',
      {config:{rateLimit:{max:40,timeWindow:'1 hour'}}}, async(request,reply) => {
        const {shopId,productId}=imageParams.parse(request.params);
        const actor=await membership(request,shopId,true);
        if (!activeSubscription(actor)) mediaError(403,'SUBSCRIPTION_EXPIRED','দোকানের মেয়াদ শেষ হয়েছে');
        const key=uploadKey(request);
        const store=await getStore();
        const hash=binaryDigest(Buffer.from('REMOVE:'+productId));
        let previousKey: string | null=null;
        const result=await scopedTx(shopId,async tx => {
          await currentOwner(tx,actor);
          await productLocked(tx,shopId,productId);
          const existing=await tx.query('SELECT request_hash FROM product_media_events WHERE shop_id=$1 AND product_id=$2 AND request_key=$3',[shopId,productId,key]);
          if (existing.rowCount) {
            if(existing.rows[0].request_hash!==hash) mediaError(409,'IDEMPOTENCY_MISMATCH','একই রিকোয়েস্ট আইডি অন্য কাজে ব্যবহার করা হয়েছে');
            return {ok:true,replayed:true};
          }
          const image=await tx.query('SELECT object_key FROM product_media WHERE shop_id=$1 AND product_id=$2 FOR UPDATE',[shopId,productId]);
          previousKey=image.rows[0]?.object_key??null;
          await tx.query('DELETE FROM product_media WHERE shop_id=$1 AND product_id=$2',[shopId,productId]);
          await tx.query(
            `INSERT INTO product_media_events(shop_id,product_id,actor_user_id,action,request_key,request_hash,previous_key)
              VALUES($1,$2,$3,'REMOVE',$4,$5,$6)`,
            [shopId,productId,actor.id,key,hash,previousKey]
          );
          return {ok:true,replayed:false};
        });
        // Logical deletion takes effect immediately; bytes remain in the private
        // store for backup consistency. Future explicit, backup-aware GC may remove
        // unreachable objects after the recovery retention window.
        headers(reply);
        return result;
      });
  });
}
