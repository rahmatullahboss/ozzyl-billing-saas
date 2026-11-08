/** WebP output is mandatory. Original image bytes never leave the browser.
 * The server decodes and re-encodes all uploaded WebP again as a security boundary.
 */
export const PRODUCT_IMAGE_INPUT_MAX_BYTES = 24 * 1024 * 1024;
export const PRODUCT_IMAGE_UPLOAD_MAX_BYTES = 512 * 1024;
const INPUT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function fitProductImage(width: number, height: number, edge: number): {width:number;height:number} {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1 || edge < 1)
    throw new Error('ছবির দৈর্ঘ্য বা প্রস্থ সঠিক নয়');
  const scale = Math.min(1, edge / Math.max(width, height));
  return {width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale))};
}

function toWebp(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob || blob.type !== 'image/webp') {
        reject(new Error('এই ব্রাউজারে WebP কম্প্রেশন সমর্থিত নয়। আপডেটেড Chrome/Edge ব্যবহার করুন'));
        return;
      }
      resolve(blob);
    }, 'image/webp', quality);
  });
}

/** Every accepted image (even an existing WebP) is recompressed locally first.
 * Starting with larger source files is fine; the *converted* file must satisfy
 * the server's 4 MiB input and 512 KiB normalized output limits.
 */
export async function compressProductImage(file: File): Promise<File> {
  if (!INPUT_TYPES.has(file.type))
    throw new Error('শুধু JPEG, PNG বা WebP ছবি নির্বাচন করুন');
  if (!file.size || file.size > PRODUCT_IMAGE_INPUT_MAX_BYTES)
    throw new Error('মূল ছবি সর্বোচ্চ ২৪ MB হতে পারবে');
  if (typeof createImageBitmap !== 'function')
    throw new Error('এই ব্রাউজারে ছবি কম্প্রেশন সমর্থিত নয়');

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('ছবিটি খোলা যাচ্ছে না। সঠিক JPEG, PNG বা WebP দিন');
  }
  try {
    if (bitmap.width > 10000 || bitmap.height > 10000 || bitmap.width * bitmap.height > 40_000_000)
      throw new Error('ছবির রেজল্যুশন অত্যধিক বড়; ছোট ছবি দিন');

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('ব্রাউজারে ছবি প্রসেস করা যাচ্ছে না');
    for (const edge of [1024, 896, 768, 640, 512]) {
      const size = fitProductImage(bitmap.width, bitmap.height, edge);
      canvas.width = size.width;
      canvas.height = size.height;
      context.clearRect(0, 0, size.width, size.height);
      context.drawImage(bitmap, 0, 0, size.width, size.height);
      for (const quality of [0.76, 0.62, 0.46, 0.32]) {
        const blob = await toWebp(canvas, quality);
        if (blob.size > 0 && blob.size <= PRODUCT_IMAGE_UPLOAD_MAX_BYTES) {
          const base = file.name.replace(/\.[^.]*$/, '').slice(0, 100) || 'product';
          return new File([blob], base + '.webp', {type:'image/webp', lastModified: Date.now()});
        }
      }
    }
    throw new Error('ছবিটি ৫১২ KB-এর নিচে কম্প্রেস করা যায়নি। অন্য ছবি দিন');
  } finally {
    bitmap.close();
  }
}
