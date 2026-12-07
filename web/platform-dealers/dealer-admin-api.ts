/**
 * Agent 05 — private Platform Admin client. No merchant/portal/public routes here.
 * A00 supplies authenticated platform session and owns actual route registration.
 * All requests use existing same-origin cookie + x-ozzyl-client CSRF convention.
 */
export type DealerCapabilities={
  adminReady:boolean;writesReady:boolean;privateContractsReady:boolean
};
export type DealerStatus = 'PENDING' | 'ACTIVE' | 'SUSPENDED';
export type DealerFilter = 'ALL' | DealerStatus;
export type DealerSummary = {id:string;display_name:string;status:DealerStatus;created_at:string};
export type DealerDetail = DealerSummary & {
  legal_name:string;phone:string;email:string|null;
};
export type DealerApplication = {
  id:string;name:string;phone:string;email:string|null;preferred_area:string;
  business_name:string|null;privacy_version:string;marketing_consent:boolean;
  status:'PENDING'|'APPROVED'|'REJECTED';created_at:string;purge_after:string;
};
export type DealerTerritory={id:string;code:string;display_name:string};
export type DealerTerritoryGrant={
  id:string;territory_id:string;code:string;display_name:string;contract_id:string;
  effective_from:string;effective_to:string|null;exclusive:boolean;status:'ACTIVE'|'CLOSED'
};
export type TerritoryCatalogPage=CursorPage<DealerTerritory,'territories'>;
export type TerritoryGrantPage=CursorPage<DealerTerritoryGrant,'grants'>;
export type DealerContract = {
  id:string;version:number;status:'DRAFT'|'SIGNED';term_start:string;term_end:string;
  terms_hash:string;fee_quote_minor:string;commission_bps:number;created_at:string;
};
export type DealerAnalytics = {
  active_dealers:number;attributed_shops:number;submitted_leads:number;
  activePaidShops:null;eligibleCollectionMinor:null;commissionMinor:null;collectionVerified:false;
};
export type CursorPage<T,K extends string> = {hasNext:boolean;nextCursor:string|null} & Record<K,T[]>;
export type DealerPage = CursorPage<DealerSummary,'dealers'>;
export type ApplicationPage = CursorPage<DealerApplication,'applications'>;
export type ContractPage = CursorPage<DealerContract,'contracts'>;

export class DealerAdminApiError extends Error {
  constructor(public readonly status:number, public readonly code:string, message:string) {
    super(message);
    this.name='DealerAdminApiError';
  }
}
const blockedMessage=(status:number)=>{
  if(status===401)return 'সেশন শেষ হয়েছে। আবার অনুমোদিত প্ল্যাটফর্ম অ্যাডমিন হিসেবে লগইন করুন।';
  if(status===403)return 'এই ডিলার তথ্য দেখার অনুমতি নেই।';
  if(status===503)return 'ডিলার অ্যাডমিন সেবা এখনো চালু বা যাচাইকৃত নয়।';
  return null;
};
const object=(value:unknown):value is Record<string,unknown>=>
  typeof value==='object' && value!==null && !Array.isArray(value);
const str=(value:unknown):value is string=>typeof value==='string';
// Admin APIs still return intentionally minimal projections. Do not cache or
// render an uncontracted new field (e.g. contact, POS or private fee metadata).
const only=(obj:Record<string,unknown>,keys:readonly string[])=>
  Object.keys(obj).every(key=>keys.includes(key));
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const integer=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
const missing=()=>new DealerAdminApiError(502,'INVALID_RESPONSE','সার্ভারের তথ্য যাচাই করা যায়নি। কোনো পরিবর্তন নিশ্চিত নয়।');
// This client has no authority to call other Platform Admin APIs. Dynamic
// identifiers are PG UUIDs, never raw URL paths or arbitrary dealer selectors.
const id=(value:string)=>{
  if(!uuid.test(value))throw new Error('অবৈধ ডিলার/আবেদন আইডি');
  return value;
};
const params=(entries:Record<string,string|undefined>)=>{
  const search=new URLSearchParams();
  for(const [key,value] of Object.entries(entries))if(value!==undefined)search.set(key,value);
  return '?'+search.toString();
};
const apiRoot='/api/platform';
const isUuid=(value:string)=>uuid.test(value);
function approvedRequestPath(path:string,method:string):void{
  if(!path.startsWith('/')||path.startsWith('//')||path.includes('#'))
    throw new Error('অবৈধ API path');
  const url=new URL(path,'https://dealer-client.invalid');
  // URL() normalizes /../ and encoded dot segments. Refuse the original
  // spelling if normalization would silently change the requested endpoint.
  const originalPath=path.split('?')[0];
  if(url.origin!=='https://dealer-client.invalid'||url.pathname!==originalPath)
    throw new Error('অবৈধ API path');
  const pieces=url.pathname.split('/').filter(Boolean);
  const dealer=pieces[0]==='dealers'&&pieces.length>=2&&isUuid(pieces[1]);
  const application=pieces[0]==='dealer-applications'&&pieces.length>=2&&isUuid(pieces[1]);
  let keys:string[]=[];
  let permitted=false;
  if(method==='GET'){
    if(url.pathname==='/dealer-capabilities'){permitted=true;}
    else if(url.pathname==='/dealer-commission-settings'){permitted=true;}
    else if(url.pathname==='/dealer-analytics'){permitted=true;keys=['limit'];}
    else if(url.pathname==='/dealer-territories'){permitted=true;keys=['cursor','limit'];}
    else if(url.pathname==='/dealers'){permitted=true;keys=['status','cursor','limit'];}
    else if(url.pathname==='/dealer-applications'){permitted=true;keys=['cursor','limit'];}
    else if(dealer&&pieces.length===2){permitted=true;}
    else if(dealer&&pieces.length===3&&pieces[2]==='territory-grants'){
      permitted=true;keys=['cursor','limit'];
    }
    else if(dealer&&pieces.length===3&&pieces[2]==='contracts'){
      permitted=true;keys=['cursor','limit'];
    }
  }else if(method==='POST'){
    permitted=url.pathname==='/dealer-commission-settings'||url.pathname==='/dealer-commission-settings/preview'||url.pathname==='/dealers'||
      (dealer&&pieces.length===3&&
      ['approve','suspend','contracts','territory-grants'].includes(pieces[2]))||
      (application&&pieces.length===3&&pieces[2]==='decision');
  }
  if(!permitted)throw new Error('ডিলার API route অনুমোদিত নয়');
  const seen=new Set<string>();
  for(const [key,value] of url.searchParams){
    if(!keys.includes(key)||seen.has(key))throw new Error('ডিলার API query অনুমোদিত নয়');
    seen.add(key);
    if(key==='limit'&&!/^(?:[1-9]|[1-4][0-9]|50)$/.test(value))
      throw new Error('অবৈধ page limit');
    if(key==='cursor'&&!isUuid(value))throw new Error('অবৈধ pagination cursor');
    if(key==='status'&&!['ALL','PENDING','ACTIVE','SUSPENDED'].includes(value))
      throw new Error('অবৈধ ডিলার ফিল্টার');
  }
}

export async function dealerAdminRequest<T>(path:string, init:RequestInit={}):Promise<T>{
  const method=(init.method??'GET').toUpperCase();
  approvedRequestPath(path,method);
  if(method==='GET'&&init.body!==undefined)throw new Error('GET অনুরোধে body নিষিদ্ধ');
  // Intentionally ignore ALL caller-supplied headers: the Dealer Admin
  // interface has no Authorization override, forwarding or custom-header API.
  const normalized=new Headers({
    Accept:'application/json',
    'content-type':'application/json',
    'x-ozzyl-client':'1'
  });
  let response:Response;
  try{
    response=await fetch(apiRoot+path,{
      ...init,credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:Object.fromEntries(normalized.entries())
    });
  }catch{
    throw new DealerAdminApiError(0,'NETWORK_UNCERTAIN',
      'সার্ভারের উত্তর পাওয়া যায়নি। পরিবর্তনটি সম্পন্ন হয়েছে কি না নিশ্চিত নই; একই অনুরোধ দিয়ে পুনরায় চেষ্টা করুন।');
  }
  const data:unknown=await response.json().catch(()=>null);
  if(!response.ok){
    // Never retain an arbitrary server-side error identifier in browser state.
    const allowedCodes=new Set(['CONFLICT','RETRY_LATER','DEALER_NOT_AVAILABLE',
      'UNAUTHORIZED','FORBIDDEN','NOT_FOUND','RATE_LIMITED','IDEMPOTENCY_CONFLICT']);
    const code=object(data)&&str(data.code)&&allowedCodes.has(data.code)?
      data.code:'HTTP_'+response.status;
    const safe=blockedMessage(response.status);
    // A public-facing browser must not surface unreviewed DB/provider errors,
    // even when a future server accidentally returns an internal message.
    const message=safe ?? 'অনুরোধ সফল হয়নি। সার্ভারের অবস্থা পুনরায় যাচাই করুন।';
    throw new DealerAdminApiError(response.status,code,message);
  }
  if(!object(data))throw missing();
  return data as T;
}
function page<T>(value:unknown,key:string,isItem:(item:unknown)=>item is T):CursorPage<T,typeof key>{
  if(!object(value)||!only(value,[key,'hasNext','nextCursor'])||
      !Array.isArray(value[key])||typeof value.hasNext!=='boolean'||
      !(value.nextCursor===null||str(value.nextCursor))||
      (value[key] as unknown[]).length>50||
      !(value[key] as unknown[]).every(isItem))throw missing();
  const rows=value[key] as Array<T & {id:string}>;
  if(value.hasNext){
    const final=rows[rows.length-1];
    // A03 page() always produces the final returned id; a forged cursor or
    // stale page must not lead an Admin into unrelated private records.
    if(!final||!uuid.test(final.id)||value.nextCursor!==final.id)throw missing();
  }else if(value.nextCursor!==null)throw missing();
  return value as unknown as CursorPage<T,typeof key>;
}
/** Pure security-scope helpers, shared by UI and regression tests.
 * The scope is an A00-issued non-secret revision, not authority or a cookie.
 * A pending write may ONLY retry with its original exact scope and permissions.
 */
export function dealerAdminAccessKey(enableWrites:boolean,allowPrivateContracts:boolean):string{
  return JSON.stringify([enableWrites,allowPrivateContracts]);
}
export function canRetryDealerMutation(
  pending:{scope:string;accessKey:string}|null,
  current:{scope:string;accessKey:string;authorized:boolean}
):boolean{
  return !!pending && current.authorized && pending.scope===current.scope &&
    pending.accessKey===current.accessKey;
}

export const isDealerSummary=(v:unknown):v is DealerSummary=>
  object(v)&&only(v,['id','display_name','status','created_at'])&&
  str(v.id)&&uuid.test(v.id)&&str(v.display_name)&&str(v.created_at)&&
  (v.status==='PENDING'||v.status==='ACTIVE'||v.status==='SUSPENDED');
const isDealerDetail=(v:unknown):v is DealerDetail=>
  object(v)&&only(v,['id','display_name','status','created_at','legal_name','phone','email'])&&
  str(v.id)&&uuid.test(v.id)&&str(v.display_name)&&str(v.created_at)&&
  str(v.legal_name)&&str(v.phone)&&(v.email===null||str(v.email))&&
  (v.status==='PENDING'||v.status==='ACTIVE'||v.status==='SUSPENDED');
const isApplication=(v:unknown):v is DealerApplication=>
  object(v)&&only(v,['id','name','phone','email','preferred_area','business_name',
    'privacy_version','marketing_consent','status','created_at','purge_after'])&&
  str(v.id)&&uuid.test(v.id)&&str(v.name)&&str(v.phone)&&str(v.preferred_area)&&
  str(v.privacy_version)&&str(v.created_at)&&str(v.purge_after)&&
  (v.status==='PENDING'||v.status==='APPROVED'||v.status==='REJECTED')&&
  typeof v.marketing_consent==='boolean'&&(v.email===null||str(v.email))&&
  (v.business_name===null||str(v.business_name));
const isContract=(v:unknown):v is DealerContract=>
  object(v)&&only(v,['id','version','status','term_start','term_end',
    'terms_hash','fee_quote_minor','commission_bps','created_at'])&&
  str(v.id)&&uuid.test(v.id)&&integer(v.version)&&str(v.term_start)&&str(v.term_end)&&
  str(v.terms_hash)&&str(v.fee_quote_minor)&&/^(0|[1-9]\d*)$/.test(v.fee_quote_minor)&&
  integer(v.commission_bps)&&str(v.created_at)&&(v.status==='DRAFT'||v.status==='SIGNED');

/** Fail closed on missing/extra/untrusted readiness fields. No cached roles or leaked fees. */
export async function loadDealerCapabilities():Promise<DealerCapabilities>{
  const value=await dealerAdminRequest<unknown>('/dealer-capabilities');
  if(!object(value)||!only(value,['adminReady','writesReady','privateContractsReady'])||
    typeof value.adminReady!=='boolean'||typeof value.writesReady!=='boolean'||
    typeof value.privateContractsReady!=='boolean'||
    (!value.adminReady&&(value.writesReady||value.privateContractsReady)))
    throw missing();
  return value as DealerCapabilities;
}
export async function loadDealerAnalytics():Promise<DealerAnalytics>{
  const data=await dealerAdminRequest<unknown>('/dealer-analytics?limit=20');
  if(!object(data)||!only(data,['active_dealers','attributed_shops','submitted_leads',
    'activePaidShops','eligibleCollectionMinor','commissionMinor','collectionVerified'])||
      !integer(data.active_dealers)||!integer(data.attributed_shops)||
      !integer(data.submitted_leads)||data.collectionVerified!==false||
      data.activePaidShops!==null||data.eligibleCollectionMinor!==null||data.commissionMinor!==null)
    throw missing();
  return data as unknown as DealerAnalytics;
}
export async function loadDealerPage(status:DealerFilter='ALL',cursor?:string,limit=20):Promise<DealerPage>{
  const data=await dealerAdminRequest<unknown>('/dealers'+params({status,cursor,limit:String(limit)}));
  return page(data,'dealers',isDealerSummary) as DealerPage;
}
export async function loadApplicationPage(cursor?:string,limit=20):Promise<ApplicationPage>{
  const data=await dealerAdminRequest<unknown>('/dealer-applications'+params({cursor,limit:String(limit)}));
  return page(data,'applications',isApplication) as ApplicationPage;
}
export async function loadDealerDetail(dealerId:string):Promise<DealerDetail>{
  const data=await dealerAdminRequest<unknown>('/dealers/'+id(dealerId));
  if(!isDealerDetail(data))throw missing();
  return data;
}
const isTerritory=(v:unknown):v is DealerTerritory=>
  object(v)&&only(v,['id','code','display_name'])&&
  str(v.id)&&uuid.test(v.id)&&str(v.code)&&str(v.display_name);
const isGrant=(v:unknown):v is DealerTerritoryGrant=>
  object(v)&&only(v,['id','territory_id','code','display_name','contract_id',
    'effective_from','effective_to','exclusive','status'])&&
  str(v.id)&&uuid.test(v.id)&&str(v.territory_id)&&uuid.test(v.territory_id)&&
  str(v.contract_id)&&uuid.test(v.contract_id)&&str(v.code)&&str(v.display_name)&&
  str(v.effective_from)&&(v.effective_to===null||str(v.effective_to))&&
  typeof v.exclusive==='boolean'&&(v.status==='ACTIVE'||v.status==='CLOSED');
export async function loadTerritoryCatalog(cursor?:string,limit=20):Promise<TerritoryCatalogPage>{
  const data=await dealerAdminRequest<unknown>('/dealer-territories'+params({cursor,limit:String(limit)}));
  return page(data,'territories',isTerritory) as TerritoryCatalogPage;
}
export async function loadDealerTerritoryGrants(dealerId:string,cursor?:string,limit=20):Promise<TerritoryGrantPage>{
  const data=await dealerAdminRequest<unknown>('/dealers/'+id(dealerId)+'/territory-grants'+
    params({cursor,limit:String(limit)}));
  return page(data,'grants',isGrant) as TerritoryGrantPage;
}
export async function loadDealerContracts(dealerId:string,cursor?:string,limit=20):Promise<ContractPage>{
  const data=await dealerAdminRequest<unknown>('/dealers/'+id(dealerId)+'/contracts'+
    params({cursor,limit:String(limit)}));
  return page(data,'contracts',isContract) as ContractPage;
}

export type RegisterCommand={
  displayName:string;legalName:string;phone:string;email?:string;
  reason:string;requestKey:string
};
export type TerritoryGrantCommand={territoryId:string;effectiveFrom:string;effectiveTo:string;
  exclusive:boolean;reason:string;requestKey:string};
export type ApproveCommand={userId:string;reason:string;requestKey:string};
export type ReasonCommand={reason:string;requestKey:string};
export type DecisionCommand=ReasonCommand&{decision:'APPROVE'|'REJECT'};
export type DraftContractCommand=ReasonCommand&{
  version:number;termStart:string;termEnd:string;termsHash:string;
  feeQuoteMinor:string;commissionBps:number;status:'DRAFT';
};
// Successful mutation responses are untrusted too. TypeScript generics do not
// validate JSON. Bind each response to the intended target and exact fields.
async function postVerified<T>(path:string,body:unknown,
  valid:(value:unknown)=>value is T):Promise<T>{
  const response=await dealerAdminRequest<unknown>(path,{method:'POST',body:JSON.stringify(body)});
  if(!valid(response))throw missing();
  return response;
}
export const dealerAdminCommands={
  register:(command:RegisterCommand)=>
    postVerified('/dealers',command,
      (v):v is {dealerId:string;status:'PENDING'}=>
        object(v)&&only(v,['dealerId','status'])&&
        str(v.dealerId)&&uuid.test(v.dealerId)&&v.status==='PENDING'),
  grantTerritory:(dealerId:string,command:TerritoryGrantCommand)=>
    postVerified('/dealers/'+id(dealerId)+'/territory-grants',command,
      (v):v is {grantId:string;dealerId:string;territoryId:string}=>
        object(v)&&only(v,['grantId','dealerId','territoryId'])&&
        str(v.grantId)&&uuid.test(v.grantId)&&v.dealerId===dealerId&&
        v.territoryId===command.territoryId&&uuid.test(v.territoryId)),
  approve:(dealerId:string,command:ApproveCommand)=>
    postVerified('/dealers/'+id(dealerId)+'/approve',command,
      (v):v is {dealerId:string;status:'ACTIVE';userId:string}=>
        object(v)&&only(v,['dealerId','status','userId'])&&
        v.dealerId===dealerId&&v.status==='ACTIVE'&&
        v.userId===command.userId&&str(v.userId)&&uuid.test(v.userId)),
  suspend:(dealerId:string,command:ReasonCommand)=>
    postVerified('/dealers/'+id(dealerId)+'/suspend',command,
      (v):v is {dealerId:string;status:'SUSPENDED'}=>
        object(v)&&only(v,['dealerId','status'])&&
        v.dealerId===dealerId&&v.status==='SUSPENDED'),
  decide:(applicationId:string,command:DecisionCommand)=>
    postVerified('/dealer-applications/'+id(applicationId)+'/decision',command,
      (v):v is {applicationId:string;status:'APPROVED'|'REJECTED'}=>
        object(v)&&only(v,['applicationId','status'])&&
        v.applicationId===applicationId&&
        v.status===(command.decision==='APPROVE'?'APPROVED':'REJECTED')),
  draftContract:(dealerId:string,command:DraftContractCommand)=>
    postVerified('/dealers/'+id(dealerId)+'/contracts',command,
      (v):v is {contractId:string;dealerId:string;version:number;status:'DRAFT'}=>
        object(v)&&only(v,['contractId','dealerId','version','status'])&&
        str(v.contractId)&&uuid.test(v.contractId)&&
        v.dealerId===dealerId&&v.version===command.version&&v.status==='DRAFT')
};

/**
 * One pending operation retains its original body/requestKey across network/503 retries.
 * A changed body is never silently paired with the same key. Never retry concurrently.
 */
export function createCommandGuard<T extends Record<string,unknown>,R>(
  sender:(body:T&{requestKey:string})=>Promise<R>,verify:(result:R)=>boolean
){
  let pending:{signature:string;body:T&{requestKey:string}}|null=null;
  let busy=false;
  return {
    get hasPending(){return pending!==null;},
    get isBusy(){return busy;},
    async execute(body:T):Promise<R>{
      if(busy)throw new Error('আগের অনুরোধ এখনো চলছে।');
      const signature=JSON.stringify(body);
      if(pending&&pending.signature!==signature)
        throw new Error('আগের অনুরোধের ফল অনিশ্চিত। একই তথ্য দিয়ে Retry করুন অথবা রিফ্রেশ করে যাচাই করুন।');
      if(!pending){
        const requestKey=crypto.randomUUID().replace(/-/g,'');
        pending={signature,body:{...body,requestKey}};
      }
      busy=true;
      try{
        const result=await sender(pending.body);
        if(!verify(result))throw missing();
        pending=null;
        return result;
      }finally{busy=false;}
    }
  };
}
/** Private fee: exact integer poisha only; never use Number for an amount. */
export function formatPrivateFee(minor:string):string{
  if(!/^(0|[1-9]\d{0,15})$/.test(minor))return 'যাচাই করা যায়নি';
  const amount=BigInt(minor);
  return '৳'+(amount/100n).toLocaleString('bn-BD')+'.'+(amount%100n).toString().padStart(2,'0');
}
