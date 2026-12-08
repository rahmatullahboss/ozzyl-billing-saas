/**
 * Dealer Portal V1 — read-only API boundary.
 * Never consume merchant POS endpoints or accept a dealer ID from URL/query/body.
 * A03 derives active dealer context from the verified server session.
 */
export type DealerMe = {
  dealerId:string;name:string;user:{id:string;name:string};
  status:'ACTIVE';revoked:false;
};
export type DealerShop = {
  id:string;shop_id:string;shop_name:string;
  effective_from:string;subscription_indicator:string;
};
export type DealerTerritory = {
  id:string;code:string;display_name:string;effective_from:string;
  effective_to:string|null;exclusive:boolean;
};
export type DealerLead = {
  id:string;prospect_name:string;preferred_area:string;
  business_name:string|null;status:string;created_at:string;
};
export type Page<T,K extends string> = Record<K,T[]> & {hasNext:boolean;nextCursor:string|null};
export type PortalPage='shops'|'territories'|'leads';
export class DealerPortalError extends Error {
  constructor(public status:number,public code:string,message:string){
    super(message);this.name='DealerPortalError';
  }
}
const obj=(v:unknown):v is Record<string,unknown>=>
  v!==null&&typeof v==='object'&&!Array.isArray(v);
const str=(v:unknown):v is string=>typeof v==='string';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** Reject uncontracted payload fields instead of retaining new, possibly
 * merchant-only data in dealer browser memory. Revisit only after A03 approval. */
const hasOnly=(v:Record<string,unknown>,keys:readonly string[])=>
  Object.keys(v).every(key=>keys.includes(key));
const noData=():never=>{throw new DealerPortalError(502,'INVALID_RESPONSE','সার্ভারের ডিলার তথ্য নিরাপদে যাচাই করা যায়নি।');};
const allowedUrls=new Set(['/me','/memberships','/shops','/territories','/leads','/commissions','/payouts']);
function pathFor(kind:string,cursor?:string,limit=20):string{
  if(!allowedUrls.has(kind))throw new Error('Dealer API path not allowed');
  if(kind==='/me'||kind==='/memberships')return kind;
  if(!Number.isSafeInteger(limit)||limit<1||limit>50)throw Error('Invalid page limit');
  const q=new URLSearchParams({limit:String(limit)});
  if(cursor){
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cursor))throw Error('Invalid cursor');
    q.set('cursor',cursor);
  }
  return kind+'?'+q;
}
export async function dealerRead(path:string,selectedDealerId?:string):Promise<unknown>{
  if(selectedDealerId!==undefined&&!uuid.test(selectedDealerId))throw new Error('Unverified dealer selector format');
  if(!path.startsWith('/')||path.startsWith('//')||path.includes('#'))
    throw new Error('Invalid dealer path');
  const url=new URL(path,'https://dealer.local');
  // URL() can normalize /../ and percent-encoded dot segments. Reject any
  // request whose original route spelling differs from the verified path.
  const originalPath=path.split('?')[0];
  if(url.origin!=='https://dealer.local'||url.pathname!==originalPath||
      !allowedUrls.has(url.pathname))
    throw new Error('Dealer API path not allowed');
  // A dealer ID from URL or user input is never a credential or selector.
  // This client accepts only bounded list pagination; /me cannot carry params.
  const listQuery=['limit','cursor'];
  const seen=new Set<string>();
  if((['/me','/memberships'].includes(url.pathname)&&url.search!=='' )||
    [...url.searchParams.entries()].some(([key,value])=>{
      if(!listQuery.includes(key)||seen.has(key))return true;
      seen.add(key);
      if(key==='limit')return !/^(?:[1-9]|[1-4][0-9]|50)$/.test(value);
      return !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
    }))throw new Error('Dealer API query not allowed');
  let response:Response;
  try{
    response=await fetch('/api/dealer'+path,{
      credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{Accept:'application/json','x-ozzyl-client':'1',
        ...(selectedDealerId?{'x-dealer-id':selectedDealerId}:{})}
    });
  }catch{
    throw new DealerPortalError(0,'NETWORK_UNAVAILABLE','ডিলার সেবা পাওয়া যাচ্ছে না; কোনো তথ্য নিশ্চিত করা হয়নি।');
  }
  const data:unknown=await response.json().catch(()=>null);
  if(!response.ok){
    const knownCodes=new Set(['DEALER_CONTEXT_REQUIRED','CONFLICT',
      'RETRY_LATER','DEALER_NOT_AVAILABLE','UNAUTHORIZED','FORBIDDEN','RATE_LIMITED']);
    const code=obj(data)&&str(data.code)&&knownCodes.has(data.code)?
      data.code:'HTTP_'+response.status;
    const message=response.status===401?'ডিলার সেশনের মেয়াদ শেষ। আবার লগইন করুন।':
      response.status===403?'এই ডিলার তথ্য দেখার অনুমতি নেই।':
      response.status===409?'একাধিক ডিলার পরিচয় থাকলে যাচাইকৃত অ্যাকাউন্ট নির্বাচন প্রয়োজন।':
      'ডিলার সেবা এখন উপলব্ধ নয়।';
    throw new DealerPortalError(response.status,code,message);
  }
  if(!obj(data))noData();
  return data;
}
export type DealerMembershipChoice={dealerId:string;name:string};
export async function loadDealerMembershipChoices():Promise<DealerMembershipChoice[]>{
  const data=await dealerRead('/memberships');
  if(!obj(data)||!hasOnly(data,['choices'])||!Array.isArray(data.choices)||
     data.choices.length>20)noData();
  const seen=new Set<string>();
  const choices=(data as {choices:unknown[]}).choices;
  return choices.map(v=>{
    if(!obj(v))return noData();
    const id=v.dealerId,name=v.name;
    if(!hasOnly(v,['dealerId','name'])||!str(id)||!uuid.test(id)||
       !str(name)||name.length<1||name.length>180||seen.has(id))return noData();
    seen.add(id);
    return {dealerId:id,name};
  });
}

export async function loadDealerMe(selectedDealerId?:string):Promise<DealerMe>{
  const d=await dealerRead('/me',selectedDealerId);
  if(!obj(d)||!hasOnly(d,['dealerId','name','user','status','revoked'])||
      !str(d.dealerId)||!uuid.test(d.dealerId)||!str(d.name)||!obj(d.user)||
      !hasOnly(d.user,['id','name'])||
      !str(d.user.id)||!uuid.test(d.user.id)||!str(d.user.name)||
      d.status!=='ACTIVE'||d.revoked!==false)noData();
  return d as unknown as DealerMe;
}
function page<T,K extends 'shops'|'territories'|'leads'>(
  data:unknown,key:K,validate:(v:unknown)=>v is T
):Page<T,K>{
  const record:Record<string,unknown> = obj(data) ? data : noData();
  if(!hasOnly(record,[key,'hasNext','nextCursor'])||
      !Array.isArray(record[key])||typeof record.hasNext!=='boolean'||
      !(record.nextCursor===null||str(record.nextCursor))||
      (record[key] as unknown[]).length>50||
      !(record[key] as unknown[]).every(validate))noData();
  const rows=record[key] as unknown[];
  if(record.hasNext){
    // A03 creates this cursor from the final returned row's immutable UUID.
    // Reject malformed/unrelated cursors: never advance to an unverified page.
    const last=rows[rows.length-1];
    if(!obj(last)||!str(last.id)||!str(record.nextCursor)||
      !uuid.test(record.nextCursor)||record.nextCursor!==last.id)noData();
  }else if(record.nextCursor!==null)noData();
  return record as unknown as Page<T,K>;
}
const shop=(v:unknown):v is DealerShop=>obj(v)&&
  hasOnly(v,['id','shop_id','shop_name','effective_from','subscription_indicator'])&&
  str(v.id)&&uuid.test(v.id)&&str(v.shop_id)&&uuid.test(v.shop_id)&&
  str(v.shop_name)&&str(v.effective_from)&&
  str(v.subscription_indicator)&&
  ['DISABLED','ONGOING_UNVERIFIED','EXPIRED','TRIAL','ACTIVE_UNVERIFIED'].includes(v.subscription_indicator);
const territory=(v:unknown):v is DealerTerritory=>obj(v)&&
  hasOnly(v,['id','code','display_name','effective_from','effective_to','exclusive'])&&
  str(v.id)&&uuid.test(v.id)&&str(v.code)&&str(v.display_name)&&str(v.effective_from)&&
  (v.effective_to===null||str(v.effective_to))&&typeof v.exclusive==='boolean';
const lead=(v:unknown):v is DealerLead=>obj(v)&&
  hasOnly(v,['id','prospect_name','preferred_area','business_name','status','created_at'])&&
  str(v.id)&&uuid.test(v.id)&&str(v.prospect_name)&&str(v.preferred_area)&&
  (v.business_name===null||str(v.business_name))&&str(v.status)&&str(v.created_at);
export function loadDealerPage(kind:'shops',cursor?:string,limit?:number,selectedDealerId?:string):Promise<Page<DealerShop,'shops'>>;
export function loadDealerPage(kind:'territories',cursor?:string,limit?:number,selectedDealerId?:string):Promise<Page<DealerTerritory,'territories'>>;
export function loadDealerPage(kind:'leads',cursor?:string,limit?:number,selectedDealerId?:string):Promise<Page<DealerLead,'leads'>>;
export function loadDealerPage(kind:PortalPage,cursor?:string,limit?:number,selectedDealerId?:string):Promise<
  Page<DealerShop,'shops'>|Page<DealerTerritory,'territories'>|Page<DealerLead,'leads'>>;
export async function loadDealerPage(kind:PortalPage,cursor?:string,limit=20,selectedDealerId?:string){
  const data=await dealerRead(pathFor('/'+kind,cursor,limit),selectedDealerId);
  if(kind==='shops')return page(data,'shops',shop);
  if(kind==='territories')return page(data,'territories',territory);
  return page(data,'leads',lead);
}
export async function loadUnavailableFinance(kind:'commissions'|'payouts'){
  // A03 has exactly these fail-closed placeholders. Never retain arbitrary
  // free-form reason text from a future server in browser memory.
  const expectedReason=kind==='commissions'?
    'VERIFIED_COLLECTION_NOT_CERTIFIED':'PAYOUT_DISABLED';
  const result=await dealerRead(pathFor('/'+kind));
  if(!obj(result)||!hasOnly(result,['available','reason','items','nextCursor'])||
      result.available!==false||result.reason!==expectedReason||
      result.nextCursor!==null||!Array.isArray(result.items)||
      result.items.length!==0)noData();
  return {available:false as const,reason:expectedReason};
}
