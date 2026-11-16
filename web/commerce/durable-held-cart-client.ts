/**
 * G12 opt-in HTTP client for existing React/Vite web + Capacitor.
 *
 * Imported by the shared React/Capacitor Billing UI. The backend feature is
 * default-OFF until A00 migration/RLS and security release checks pass. This client NEVER
 * posts sales, payments, stock, credit, refunds or delivery.
 *
 * The caller owns unsynced state. A network timeout does NOT prove a draft was
 * saved; retry a create with the EXACT same UUID + editor (no new create ID).
 */
import {z,ZodError} from 'zod';
import {heldCartEditor,parseHeldCartEditor,type HeldCartEditor} from '../../src/commerce/held-cart-contract.js';

const uuid=z.string().uuid();
const iso=z.string().datetime({offset:true});
const durableCart=z.strictObject({
  shopId:uuid,id:uuid,ownerUserId:uuid,
  revision:z.number().int().safe().min(1),
  editor:heldCartEditor,
  createdAt:iso,updatedAt:iso,expiresAt:iso,
  financialState:z.literal('DRAFT_ONLY'),
  postingAllowed:z.literal(false)
});
export type DurableCartDto=z.infer<typeof durableCart>;
const cartList=z.strictObject({
  drafts:z.array(durableCart).max(100),
  financialState:z.literal('DRAFT_ONLY'),
  postingAllowed:z.literal(false)
});
const cartEnvelope=z.strictObject({draft:durableCart});
const restoreProduct=z.strictObject({
  shopId:uuid,id:uuid,name:z.string().max(200),active:z.boolean(),
  unitCode:z.enum(['PCS','KG','G','L','ML','M','CM']),
  unitPriceMinor:z.number().int().safe().nonnegative(),
  trackStock:z.boolean(),stockOnHand:z.number().int().safe().nonnegative(),
  reservedPieces:z.number().int().safe().nonnegative(),
  availableBaseUnits:z.number().int().safe()
});
const restoreReview=z.strictObject({
  postingAllowed:z.literal(false),requiresFreshCheckoutQuote:z.literal(true),
  issues:z.array(z.strictObject({
    code:z.enum(['PRODUCT_UNAVAILABLE','PRODUCT_INACTIVE','QUANTITY_INVALID',
      'PRICE_REVALIDATION','PRICE_CHANGED','STOCK_SHORTAGE','CUSTOMER_RECHECK',
      'MANUAL_LINE_REVIEW','LINE_INCOMPLETE','MUS_UNIT_RECHECK',
      'CHECKOUT_SERVER_QUOTE_REQUIRED','UNIT_UNAVAILABLE','BUNDLE_UNAVAILABLE']),
    rowId:uuid.optional(),productId:uuid.optional()
  })).max(500) // 50 MUS rows can each emit multiple advisory review issues.
});
const restoreEnvelope=z.strictObject({
  draft:durableCart,products:z.array(restoreProduct).max(50),review:restoreReview
});

const createEnvelope=z.strictObject({draft:durableCart,replayed:z.boolean()});
const discardEnvelope=z.strictObject({
  discarded:z.literal(true),draftId:uuid,revision:z.number().int().safe().min(1)
});
type RequestOptions={signal?:AbortSignal};
export type HeldCartClientErrorKind=
  'OFFLINE_OR_NETWORK'|'ABORTED'|'SESSION'|'FORBIDDEN'|'NOT_FOUND'|'EXPIRED'|
  'STALE_VERSION'|'CONFLICT'|'INVALID_INPUT'|'UNAVAILABLE'|'SERVER'|'BAD_RESPONSE';
const heldCartErrorMessage:Record<HeldCartClientErrorKind,string>={
  OFFLINE_OR_NETWORK:'নেটওয়ার্ক পাওয়া যাচ্ছে না। Hold সার্ভারে সেভ হয়েছে ধরে নেবেন না; একই অনুরোধ যাচাই করুন।',
  ABORTED:'Hold অনুরোধ বাতিল হয়েছে; সার্ভারে সংরক্ষণ নিশ্চিত নয়।',
  SESSION:'লগইন সেশনের মেয়াদ শেষ বা বাতিল হয়েছে। আবার লগইন করে Hold তালিকা Refresh করুন।',
  FORBIDDEN:'এই Hold দেখার বা পরিবর্তনের অনুমতি নেই।',
  NOT_FOUND:'এই Hold পাওয়া যায়নি বা অন্য ব্যবহারকারীর।',
  EXPIRED:'এই Hold-এর মেয়াদ শেষ হয়েছে। পুরোনো কার্ট দিয়ে সরাসরি বিল করা যাবে না।',
  STALE_VERSION:'Hold অন্য ডিভাইসে পরিবর্তিত হয়েছে। Refresh করে নতুন সংস্করণ পর্যালোচনা করুন।',
  CONFLICT:'Hold সংস্করণ বা পরিচয়ে সংঘর্ষ হয়েছে। অন্য ডিভাইসের তথ্য যাচাই ছাড়া ওভাররাইট করবেন না।',
  INVALID_INPUT:'Hold-এর কার্টের তথ্য বৈধ নয়।',
  UNAVAILABLE:'Hold সার্ভার এখনো চালু নয় বা পাওয়া যাচ্ছে না।',
  SERVER:'Hold সার্ভারে সমস্যা হয়েছে; সেভ নিশ্চিত নয়।',
  BAD_RESPONSE:'Hold সার্ভারের উত্তর যাচাই করা যায়নি; সেভ নিশ্চিত নয়।'
};
export class HeldCartClientError extends Error{
  constructor(readonly kind:HeldCartClientErrorKind,readonly status:number|null,
    readonly serverCode:string|null=null){
    super(heldCartErrorMessage[kind]);
    this.name='HeldCartClientError';
  }
}
/** Human-facing UI should translate kind, never trust an arbitrary server message. */
function fail(kind:HeldCartClientErrorKind,status:number|null,code:string|null=null):never{
  throw new HeldCartClientError(kind,status,code);
}
function requestInput<T>(value:unknown,schema:z.ZodType<T>):T{
  try{return schema.parse(value);}
  catch(error){
    if(error instanceof ZodError)return fail('INVALID_INPUT',null);
    throw error;
  }
}
function validateEditor(raw:unknown):HeldCartEditor{
  try{return parseHeldCartEditor(raw);}
  catch{return fail('INVALID_INPUT',null);}
}
function responseData<T>(raw:unknown,schema:z.ZodType<T>):T{
  const result=schema.safeParse(raw);
  if(!result.success)return fail('BAD_RESPONSE',null);
  return result.data;
}
function scopedShop(value:string):string{
  return requestInput(value,uuid);
}
function scopedDraft(value:string):string{
  return requestInput(value,uuid);
}
function assertCart(cart:DurableCartDto,shopId:string,id?:string):DurableCartDto{
  if(cart.shopId!==shopId||(id!==undefined&&cart.id!==id))
    return fail('BAD_RESPONSE',null);
  return cart;
}
function assertEditorMatch(cart:DurableCartDto,editor:HeldCartEditor):void{
  // Both values pass the same strict Zod schema, which produces stable key order
  // even if PostgreSQL JSONB reordered the stored object.
  if(JSON.stringify(cart.editor)!==JSON.stringify(editor))
    fail('BAD_RESPONSE',null);
}
function prefix(shopId:string){
  return '/api/shops/'+encodeURIComponent(scopedShop(shopId))+'/held-carts';
}
function endpoint(shopId:string,id:string){
  return prefix(shopId)+'/'+encodeURIComponent(scopedDraft(id));
}
function serverErrorKind(status:number,code:string|null):HeldCartClientErrorKind{
  if(status===401)return 'SESSION';
  if(status===403)return 'FORBIDDEN';
  if(status===404)return code==='DRAFT_NOT_FOUND'?'NOT_FOUND':'UNAVAILABLE';
  if(status===410)return 'EXPIRED';
  if(status===409)return code==='DRAFT_STALE_VERSION'?'STALE_VERSION':'CONFLICT';
  if(status===422)return 'INVALID_INPUT';
  if(status===501||status===503)return 'UNAVAILABLE';
  return 'SERVER';
}
type HttpFetch=typeof fetch;
export function createHeldCartClient(http:HttpFetch=fetch){
  async function run(path:string,method:'GET'|'POST'|'PUT'|'DELETE',
    body:unknown,options:RequestOptions={}):Promise<unknown>{
    let response:Response;
    try{
      response=await http(path,{
        method,
        credentials:'same-origin',
        cache:'no-store',
        headers:{'content-type':'application/json','x-ozzyl-client':'1'},
        ...(body===undefined?{}:{body:JSON.stringify(body)}),
        ...(options.signal?{signal:options.signal}:{})
      });
    }catch(error){
      if(error instanceof Error&&error.name==='AbortError')
        return fail('ABORTED',null);
      return fail('OFFLINE_OR_NETWORK',null);
    }
    let json:unknown;
    try{json=await response.json();}
    catch{return fail('BAD_RESPONSE',response.status);}
    if(!response.ok){
      const code=z.object({code:z.string().max(100)}).safeParse(json);
      const serverCode=code.success?code.data.code:null;
      return fail(serverErrorKind(response.status,serverCode),response.status,serverCode);
    }
    return json;
  }
  return {
    /** Read-only retrieval; an offline failure does not imply locally saved/synced. */
    async list(shopId:string,options:RequestOptions={}):Promise<DurableCartDto[]>{
      const shop=scopedShop(shopId);
      const raw=await run(prefix(shop),'GET',undefined,options);
      const body=responseData(raw,cartList);
      return body.drafts.map(cart=>assertCart(cart,shop));
    },
    /** Exact referenced products, not the cashier's paginated catalog first 200. */
    async restore(shopId:string,id:string,options:RequestOptions={}){
      const shop=scopedShop(shopId),draftId=scopedDraft(id);
      const raw=await run(endpoint(shop,draftId)+'/restore-review','GET',undefined,options);
      const body=responseData(raw,restoreEnvelope);
      assertCart(body.draft,shop,draftId);
      if(body.products.some(p=>p.shopId!==shop))return fail('BAD_RESPONSE',null);
      const requested=new Set(body.draft.editor.rows.flatMap(r=>r.productId?[r.productId]:[]));
      if(body.products.some(p=>!requested.has(p.id)))return fail('BAD_RESPONSE',null);
      return body;
    },
    async get(shopId:string,id:string,options:RequestOptions={}):Promise<DurableCartDto>{
      const shop=scopedShop(shopId),draftId=scopedDraft(id);
      const raw=await run(endpoint(shop,draftId),'GET',undefined,options);
      return assertCart(responseData(raw,cartEnvelope).draft,shop,draftId);
    },
    /** Use a stable UUID on retry: an unknown outcome is not confirmed saved. */
    async create(shopId:string,id:string,rawEditor:unknown,options:RequestOptions={}):
      Promise<{draft:DurableCartDto;replayed:boolean}>{
      const shop=scopedShop(shopId),draftId=scopedDraft(id);
      const editor=validateEditor(rawEditor);
      const raw=await run(prefix(shop),'POST',{id:draftId,editor},options);
      const body=responseData(raw,createEnvelope);
      const draft=assertCart(body.draft,shop,draftId);
      assertEditorMatch(draft,editor);
      return {draft,replayed:body.replayed};
    },
    async update(shopId:string,id:string,expectedRevision:number,rawEditor:unknown,
      options:RequestOptions={}):Promise<DurableCartDto>{
      const shop=scopedShop(shopId),draftId=scopedDraft(id);
      const version=requestInput(expectedRevision,z.number().int().safe().min(1)
        .max(Number.MAX_SAFE_INTEGER-1));
      const editor=validateEditor(rawEditor);
      const raw=await run(endpoint(shop,draftId),'PUT',
        {expectedRevision:version,editor},options);
      const draft=assertCart(responseData(raw,cartEnvelope).draft,shop,draftId);
      if(draft.revision!==version+1)return fail('BAD_RESPONSE',null);
      assertEditorMatch(draft,editor);
      return draft;
    },
    async discard(shopId:string,id:string,expectedRevision:number,
      options:RequestOptions={}):Promise<{discarded:true;draftId:string;revision:number}>{
      const shop=scopedShop(shopId),draftId=scopedDraft(id);
      const version=requestInput(expectedRevision,z.number().int().safe().min(1));
      const raw=await run(endpoint(shop,draftId),'DELETE',
        {expectedRevision:version},options);
      const result=responseData(raw,discardEnvelope);
      if(result.draftId!==draftId||result.revision!==version)return fail('BAD_RESPONSE',null);
      return result;
    }
  };
}
