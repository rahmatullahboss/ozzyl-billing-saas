import type {FastifyReply,FastifyRequest} from 'fastify';
import {HttpError} from './http-error.js';
import {findActiveCustomStore,isPrimaryStorefrontHost,canonicalHost} from './storefront-custom-domains.js';

export function storefrontPath(url:string):string{
  return url.split('?',1)[0]||'/';
}
/**
 * All storefront custom-domain traffic is bound to the one TLS-active shop.
 * x-forwarded-host is never trusted; the edge must preserve validated Host.
 * Authenticated POS / management API is not served from merchant-owned hosts.
 */
export async function guardStorefrontHost(request:FastifyRequest,reply:FastifyReply):
 Promise<{customOrigin:string|null;slug:string|null}>{
  if(isPrimaryStorefrontHost(request.headers.host))return {customOrigin:null,slug:null};
  const hostname=canonicalHost(request.headers.host);
  if(!hostname)throw new HttpError(404,'UNKNOWN_HOST','অজানা ওয়েব ঠিকানা');
  const path=storefrontPath(request.url);
  const staticAsset=path.startsWith('/assets/')||path.startsWith('/branding/')||
    path==='/favicon.ico'||path==='/robots.txt'||path==='/manifest.webmanifest';
  // Static build assets contain no tenant data; serving them should not need a
  // PostgreSQL lookup per JS/CSS request when using merchant domains.
  if(staticAsset&&request.method==='GET')return {customOrigin:null,slug:null};
  const mapping=await findActiveCustomStore(request.headers.host);
  if(!mapping)throw new HttpError(404,'CUSTOM_HOST_NOT_ACTIVE','এই ডোমেইনে স্টোর এখন চালু নয়');
  const base='/api/storefront/'+mapping.slug;
  const publicPath=path===base||path.startsWith(base+'/')||path==='/api/storefront/host';
  const shopPage=path==='/store/'+mapping.slug||path==='/store/'+mapping.slug+'/';
  if(path==='/'&&request.method==='GET'){
    reply.redirect('/store/'+mapping.slug,302);
  }else if(!staticAsset&&!publicPath&&!shopPage){
    throw new HttpError(404,'HOST_SHOP_MISMATCH','অন্য দোকানের তথ্য এই ডোমেইনে দেখানো যাবে না');
  }
  // Verified edge + active shop binding authorizes this hostname only; it does
  // not authorize POS authentication or mutations from unrelated custom origins.
  return {customOrigin:'https://'+hostname,slug:mapping.slug};
}
export function customHostAllowsMutation(url:string,method:string,slug:string|null):boolean{
  return method==='POST'&&slug!==null&&storefrontPath(url)==='/api/storefront/'+slug+'/orders';
}
