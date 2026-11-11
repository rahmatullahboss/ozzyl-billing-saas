import {Capacitor,registerPlugin} from '@capacitor/core';

type NativeMedia={
  getImage:(args:{shopId:string;productId:string})=>Promise<{base64:string}>;
  uploadImage:(args:{shopId:string;productId:string;base64:string;idempotencyKey:string})=>
    Promise<{json:string}>;
};
const plugin=registerPlugin<NativeMedia>('OzzylNativeMedia');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const nativeMediaAvailable=()=>Capacitor.getPlatform()==='android';

export function assertProductScope(shopId:string,productId:string):void {
  if(!uuid.test(shopId)||!uuid.test(productId))throw Error('পণ্যের পরিচয় সঠিক নয়');
}
export function webpToBase64(bytes:Uint8Array):string{
  if(bytes.length<16||bytes.length>512*1024||
    String.fromCharCode(...bytes.slice(0,4))!=='RIFF'||
    String.fromCharCode(...bytes.slice(8,12))!=='WEBP')throw Error('WebP ছবির ডেটা সঠিক নয়');
  const chunks:string[]=[];
  for(let i=0;i<bytes.length;i+=8192)
    chunks.push(String.fromCharCode(...bytes.subarray(i,Math.min(i+8192,bytes.length))));
  return btoa(chunks.join(''));
}
export async function nativeProductImageSrc(shopId:string,productId:string):Promise<string>{
  if(!nativeMediaAvailable())throw Error('Android অ্যাপ প্রয়োজন');
  assertProductScope(shopId,productId);
  const res=await plugin.getImage({shopId,productId});
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(res.base64)||res.base64.length>720000)
    throw Error('সার্ভারের ছবির ডেটা সঠিক নয়');
  return 'data:image/webp;base64,'+res.base64;
}
export async function nativeUploadProductImage(shopId:string,productId:string,
  file:File,key:string):Promise<{image:unknown|null}>{
  if(!nativeMediaAvailable())throw Error('Android অ্যাপ প্রয়োজন');
  assertProductScope(shopId,productId);
  if(!/^[A-Za-z0-9._:-]{1,128}$/.test(key))throw Error('রিকোয়েস্ট আইডি সঠিক নয়');
  if(file.type!=='image/webp')throw Error('শুধু WebP ছবি আপলোড করুন');
  const result=await plugin.uploadImage({
    shopId,productId,base64:webpToBase64(new Uint8Array(await file.arrayBuffer())),
    idempotencyKey:key
  });
  const json=JSON.parse(result.json) as {image?:unknown|null};
  return {image:json.image??null};
}
