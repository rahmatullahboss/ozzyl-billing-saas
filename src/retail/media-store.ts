import { constants } from 'node:fs';
import { access, lstat, open, readFile, realpath, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { MEDIA_MAX_OUTPUT_BYTES, MEDIA_MAX_PIXELS, MEDIA_MAX_DIMENSION, MEDIA_MAX_EDGE, checkImageEnvelope, mediaError, mediaObjectKey } from './media-schema.js';

export interface MediaStore {
  write(bytes: Buffer): Promise<string>;
  read(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}
export type StoredImage = {
  bytes: Buffer;
  width: number;
  height: number;
};
interface SharpImage {
  metadata(): Promise<{format?: string; width?: number; height?: number; pages?: number}>;
  rotate(): SharpImage;
  resize(options: Record<string, unknown>): SharpImage;
  webp(options: Record<string, unknown>): SharpImage;
  toBuffer(): Promise<Buffer>;
}
type SharpFactory = (bytes: Buffer, options?: Record<string, unknown>) => SharpImage;
let sharpLoader: Promise<SharpFactory> | undefined;

/** No fallback to copying raw input: the decoder is a mandatory security boundary. */
async function getSharp(): Promise<SharpFactory> {
  if (!sharpLoader) sharpLoader = (async () => {
    try {
      // Master Agent 00 must add sharp to package.json and package-lock.json;
      // R02 does not edit the shared dependency manifests.
      const specifier = 'sharp';
      const module: unknown = await import(specifier);
      const factory = (module as {default?: unknown}).default;
      if (typeof factory !== 'function') throw new Error('sharp decoder not available');
      return factory as SharpFactory;
    } catch {
      mediaError(503, 'IMAGE_PROCESSOR_NOT_CONFIGURED', 'নিরাপদ ইমেজ প্রসেসর কনফিগার করা নেই');
    }
  })();
  return sharpLoader;
}
export async function normalizeImage(bytes: Buffer, declaredType: string): Promise<StoredImage> {
  checkImageEnvelope(bytes, declaredType);
  const sharp = await getSharp();
  try {
    // Limit decoded pixels before allocating; reject animation/multiple pages and
    // corrupt content rather than attempting header-only acceptance.
    const decoder = sharp(bytes, { failOn: 'error', limitInputPixels: MEDIA_MAX_PIXELS, pages: 1 });
    const header = await decoder.metadata();
    const expected = declaredType === 'image/png' ? 'png' : declaredType === 'image/jpeg' ? 'jpeg' : 'webp';
    if (header.format !== expected || !header.width || !header.height ||
      header.width > MEDIA_MAX_DIMENSION || header.height > MEDIA_MAX_DIMENSION ||
      header.width * header.height > MEDIA_MAX_PIXELS || (header.pages ?? 1) !== 1) {
      mediaError(422, 'UNSAFE_IMAGE', 'ছবির আকার বা প্রকৃত ফরম্যাট গ্রহণযোগ্য নয়');
    }
    // Always re-encode server-side, regardless of browser compression.
    // Adaptive fallback prevents valid, noisy WebP inputs from failing merely
    // because re-encoding at fixed quality 75 made the payload too large.
    // Sharp discards source EXIF/comments/ICC; rotate() honors EXIF orientation.
    let output: Buffer | null = null;
    const attempts = [
      {edge: MEDIA_MAX_EDGE, quality: 75},
      {edge: MEDIA_MAX_EDGE, quality: 58},
      {edge: 896, quality: 50},
      {edge: 768, quality: 44},
      {edge: 640, quality: 38},
      {edge: 512, quality: 32}
    ];
    for (const attempt of attempts) {
      const result = await sharp(bytes, {failOn: 'error', limitInputPixels: MEDIA_MAX_PIXELS, pages: 1})
        .rotate().resize({width: attempt.edge, height: attempt.edge, fit: 'inside', withoutEnlargement: true})
        .webp({quality: attempt.quality, effort: 4, animated: false}).toBuffer();
      if (result.byteLength >= 16 && result.byteLength <= MEDIA_MAX_OUTPUT_BYTES) {
        output = result;
        break;
      }
    }
    if (!output) mediaError(422, 'IMAGE_OUTPUT_TOO_LARGE', 'ছবিটি যথেষ্ট ছোট করা যায়নি');
    const processed = await sharp(output, {limitInputPixels: MEDIA_MAX_PIXELS}).metadata();
    if (processed.format !== 'webp' || !processed.width || !processed.height ||
      processed.width > MEDIA_MAX_EDGE || processed.height > MEDIA_MAX_EDGE) {
      mediaError(422, 'UNSAFE_IMAGE', 'ছবিটি রূপান্তর করা যায়নি');
    }
    return {bytes: output, width: processed.width, height: processed.height};
  } catch (error) {
    if (error instanceof Error && error.name === 'MediaError') throw error;
    mediaError(422, 'CORRUPT_IMAGE', 'ছবিটি ভাঙা অথবা নিরাপদে পড়া যাচ্ছে না');
  }
}
function validatedKey(key: string): string {
  if (!mediaObjectKey.safeParse(key).success) mediaError(422,'INVALID_MEDIA_KEY','অবৈধ মিডিয়া কী');
  return key;
}
function isEphemeralPath(path: string): boolean {
  return ['/tmp', '/var/tmp', '/dev/shm'].some(base => path === base || path.startsWith(base + sep));
}
/** Pre-provision a private, durable local directory mounted into the runtime container.
 * The backup R2 bucket is intentionally unsupported as product image storage.
 */
export async function createLocalMediaStore(directory: string, options?: {allowEphemeralTestPath?: boolean}): Promise<MediaStore> {
  if (!isAbsolute(directory) || resolve(directory) !== directory || directory === sep ||
    (!options?.allowEphemeralTestPath && isEphemeralPath(directory))) {
    mediaError(503,'MEDIA_STORAGE_NOT_CONFIGURED','নিরাপদ স্থায়ী মিডিয়া ভলিউম দেওয়া হয়নি');
  }
  let info;
  let canonical;
  try {
    info = await lstat(directory);
    canonical = await realpath(directory);
    await access(directory, constants.R_OK | constants.W_OK | constants.X_OK);
  } catch {
    mediaError(503,'MEDIA_STORAGE_NOT_CONFIGURED','মিডিয়া ভলিউম প্রস্তুত নয়');
  }
  if (!info.isDirectory() || info.isSymbolicLink() || canonical !== directory ||
    (info.mode & 0o022) !== 0 ||
    (process.getuid && info.uid !== process.getuid())) {
    mediaError(503,'MEDIA_STORAGE_NOT_CONFIGURED','মিডিয়া ডিরেক্টরি নিরাপদ নয় (owner/mode/path)');
  }
  const location = (key: string) => join(directory, validatedKey(key));
  return {
    async write(bytes) {
      if (bytes.length === 0 || bytes.length > MEDIA_MAX_OUTPUT_BYTES) mediaError(422,'INVALID_MEDIA_SIZE','ছবির আকার সীমার বাইরে');
      const key = randomBytes(32).toString('hex') + '.webp';
      const file = await open(location(key), constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
      try {
        await file.writeFile(bytes);
        await file.sync();
      } catch (error) {
        await file.close();
        await unlink(location(key)).catch(() => undefined);
        throw error;
      }
      await file.close();
      return key;
    },
    async read(key) {
      return readFile(location(key), {flag: constants.O_RDONLY | constants.O_NOFOLLOW});
    },
    async remove(key) {
      try { await unlink(location(key)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
  };
}
export async function configuredMediaStore(): Promise<MediaStore> {
  if (process.env.OZZYL_MEDIA_STORAGE !== 'local' || !process.env.OZZYL_MEDIA_DIR) {
    mediaError(503,'MEDIA_STORAGE_NOT_CONFIGURED','মিডিয়া স্টোরেজ কনফিগার করতে হবে');
  }
  return createLocalMediaStore(process.env.OZZYL_MEDIA_DIR);
}
