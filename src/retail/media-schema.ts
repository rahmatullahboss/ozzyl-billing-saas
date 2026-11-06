import { createHash } from 'node:crypto';
import { z } from 'zod';

export const MEDIA_MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const MEDIA_MAX_OUTPUT_BYTES = 512 * 1024;
export const MEDIA_MAX_PIXELS = 20_000_000;
export const MEDIA_MAX_DIMENSION = 5000;
export const MEDIA_MAX_EDGE = 1024;

export const imageParams = z.object({
  shopId: z.string().uuid(),
  productId: z.string().uuid()
});
export const mediaObjectKey = z.string().regex(/^[a-f0-9]{64}\.webp$/);
export const mediaIdempotencyKey = z.string().regex(/^[A-Za-z0-9_-]{16,100}$/);
export const imageContentType = z.enum(['image/jpeg', 'image/png', 'image/webp']);

export type SupportedImageType = z.infer<typeof imageContentType>;
export type ProductImageMeta = {
  url: string;
  version: string;
  width: number;
  height: number;
  byteSize: number;
  mimeType: 'image/webp';
  updatedAt: string;
};

export class MediaError extends Error {
  constructor(public readonly statusCode: number, public readonly code: string, message: string) {
    super(message);
    this.name = 'MediaError';
  }
}
export function mediaError(status: number, code: string, message: string): never {
  throw new MediaError(status, code, message);
}
export function checkImageEnvelope(value: unknown, contentType: unknown): asserts value is Buffer {
  if (!imageContentType.safeParse(contentType).success) {
    mediaError(415, 'UNSUPPORTED_IMAGE', 'শুধু JPEG, PNG ও WebP ছবি গ্রহণ করা হয়');
  }
  if (!Buffer.isBuffer(value) || value.byteLength === 0 || value.byteLength > MEDIA_MAX_UPLOAD_BYTES) {
    mediaError(413, 'IMAGE_TOO_LARGE', 'সর্বোচ্চ ৪ মেগাবাইটের ছবি দিন');
  }
  const body = value as Buffer;
  const mime = contentType as SupportedImageType;
  const jpeg = body.length >= 4 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff;
  const png = body.length >= 8 && body.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  const webp = body.length >= 12 && body.toString('ascii',0,4) === 'RIFF' && body.toString('ascii',8,12) === 'WEBP';
  const matches = mime === 'image/jpeg' ? jpeg : mime === 'image/png' ? png : webp;
  if (!matches) mediaError(422, 'IMAGE_CONTENT_MISMATCH', 'ছবির প্রকৃত ধরন ও ফাইলের ধরন মিলছে না');
}
export function requestDigest(body: Buffer, contentType: string): string {
  return createHash('sha256').update(contentType).update('\0').update(body).digest('hex');
}
export function binaryDigest(body: Buffer): string {
  return createHash('sha256').update(body).digest('hex');
}
export function imageUrl(shopId: string, productId: string): string {
  return '/api/shops/' + shopId + '/products/' + productId + '/image';
}
export function mapImageRow(shopId: string, productId: string, row: Record<string, unknown> | undefined): ProductImageMeta | null {
  if (!row) return null;
  return {
    url: imageUrl(shopId, productId),
    version: String(row.content_sha256),
    width: Number(row.width),
    height: Number(row.height),
    byteSize: Number(row.byte_size),
    mimeType: 'image/webp',
    updatedAt: new Date(String(row.updated_at)).toISOString()
  };
}
