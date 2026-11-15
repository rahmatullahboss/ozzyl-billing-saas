/**
 * G15 opt-in offline-to-G12 DRAFT bridge. Zero financial POSTs and no auto-sync.
 * A00 must mount the review UI and approve auth/checkout integration separately.
 */
import {parseHeldCartEditor,type HeldCartEditor} from '../../src/commerce/held-cart-contract.js';
import {quantityToBaseUnits} from '../../shared/quantity-units.js';
import type {createHeldCartClient,DurableCartDto} from './durable-held-cart-client.js';
import {
  G15LocalRepository,parseG15Lines,type G15Identity,type G15Draft,type G15Product,type G15Line
} from './g15-offline-store.js';

type G12Client=Pick<ReturnType<typeof createHeldCartClient>,'create'|'get'>;
type AuthenticatedIdentity=G15Identity&{authorized:boolean};
export type G15Authority={
  /** Must resolve from authenticated server session, NEVER local account IDs. */
  currentIdentity:()=>Promise<AuthenticatedIdentity>;
  /** Fresh read from authenticated server, not the offline cache. */
  loadProducts:(shopId:string,productIds:string[])=>Promise<G15Product[]>;
};
export type G15Issue='SESSION_RECHECK'|'PRODUCT_MISSING'|'PRODUCT_INACTIVE'|
  'UNIT_CHANGED'|'PRICE_CHANGED'|'STOCK_SHORTAGE'|'QUANTITY_INVALID'|
  'CATALOG_CHANGED'|'EDITOR_INVALID'|'CUSTOMER_REENTRY'|'PRICE_REVIEW'|'SERVER_QUOTE_REQUIRED';
export type G15Review={
  operationId:string;localRevision:number;reviewToken:string;
  issues:G15Issue[];blocking:boolean;
  editor:HeldCartEditor;
  /** Advisory only. This never allows invoice checkout by itself. */
  postingAllowed:false;requiresFreshCheckoutQuote:true;
};
export type G15SyncOutcome=
  | {status:'CONFIRMED_SERVER_DRAFT';draft:G15Draft;server:DurableCartDto}
  | {status:'SYNC_OUTCOME_UNKNOWN'|'REVIEW_REQUIRED';draft:G15Draft}
  | {status:'SESSION_CHANGED'};
const hardIssues=new Set<G15Issue>([
  'SESSION_RECHECK','PRODUCT_MISSING','PRODUCT_INACTIVE','UNIT_CHANGED',
  'STOCK_SHORTAGE','QUANTITY_INVALID','CATALOG_CHANGED','EDITOR_INVALID'
]);

function signature(products:readonly G15Product[]):string{
  return JSON.stringify(products.slice().sort((a,b)=>a.id.localeCompare(b.id)));
}
async function digest(value:unknown):Promise<string>{
  if(!globalThis.crypto?.subtle)throw new Error('G15_CRYPTO_REQUIRED');
  const raw=new TextEncoder().encode(JSON.stringify(value));
  const bytes=await globalThis.crypto.subtle.digest('SHA-256',raw);
  return [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
function buildEditor(lines:readonly G15Line[],products:G15Product[]):HeldCartEditor{
  const byId=new Map(products.map(p=>[p.id,p]));
  const rows=lines.map(item=>{
    const product=byId.get(item.productId);
    if(!product)throw Error('G15_PRODUCT_MISSING');
    return {id:item.rowId,productId:item.productId,
      description:product.name,quantity:item.quantity,
      price:(BigInt(product.unitPriceMinor)/100n).toString()+'.'+
        (BigInt(product.unitPriceMinor)%100n).toString().padStart(2,'0')};
  });
  return parseHeldCartEditor({rows,
    customer:{name:'',phone:'',address:''},
    discountMode:'NONE',discountValue:'',method:'CASH'});
}
function reviewIssues(lines:readonly G15Line[],fresh:G15Product[],
  cached:G15Product[]):G15Issue[]{
  const issues=new Set<G15Issue>(['CUSTOMER_REENTRY','PRICE_REVIEW','SERVER_QUOTE_REQUIRED']);
  const current=new Map(fresh.map(p=>[p.id,p]));
  const old=new Map(cached.map(p=>[p.id,p]));
  const totals=new Map<string,number>();
  for(const line of lines){
    const product=current.get(line.productId);
    if(!product){issues.add('PRODUCT_MISSING');continue;}
    if(!product.active){issues.add('PRODUCT_INACTIVE');continue;}
    if(product.unitCode!==line.unitCode){issues.add('UNIT_CHANGED');continue;}
    if(old.get(product.id)?.unitPriceMinor!==product.unitPriceMinor)
      issues.add('PRICE_CHANGED');
    try{
      const base=quantityToBaseUnits(line.quantity,product.unitCode);
      if(base<=0)throw Error('INVALID_QUANTITY');
      totals.set(product.id,(totals.get(product.id)??0)+base);
    }catch{issues.add('QUANTITY_INVALID');}
  }
  for(const [id,units] of totals){
    const product=current.get(id)!;
    if(product.trackStock&&units>product.availableBaseUnits)
      issues.add('STOCK_SHORTAGE');
  }
  return [...issues];
}
const sameIdentity=(left:G15Identity,right:G15Identity)=>
  left.shopId===right.shopId&&left.actorId===right.actorId;

export class G15DraftSyncCoordinator{
  private identity:G15Identity|null=null;
  private epoch=0;
  private busy=new Set<string>();
  private reviews=new Map<string,{token:string;revision:number;fingerprint:string;
    editor:HeldCartEditor;issues:G15Issue[]}>();
  private unresolvedEditor=new Map<string,HeldCartEditor>();
  constructor(private readonly local:G15LocalRepository,
    private readonly client:G12Client,private readonly authority:G15Authority){}
  /** Login/logout/shop switch clears all PII from memory; stored drafts are IDs only. */
  bind(identity:G15Identity|null):void{
    if(identity&&this.identity&&sameIdentity(this.identity,identity))return;
    this.identity=identity?{...identity}:null;
    this.epoch++;this.reviews.clear();this.unresolvedEditor.clear();
    this.local.clearSensitiveMemory();
  }
  private assertBound():G15Identity{
    if(!this.identity)throw Error('G15_NO_SESSION');
    return this.identity;
  }
  private async assertFreshSession(identity:G15Identity):Promise<void>{
    const current=await this.authority.currentIdentity();
    if(!current.authorized||!sameIdentity(current,identity))throw Error('G15_ACCESS_DENIED');
  }
  async createOffline(lines:unknown):Promise<G15Draft>{
    const identity=this.assertBound();
    return this.local.create(identity,lines);
  }
  async list():Promise<G15Draft[]>{return this.local.list(this.assertBound());}
  async edit(id:string,expectedRevision:number,lines:unknown):Promise<G15Draft>{
    const identity=this.assertBound(),epoch=this.epoch;
    const current=await this.local.get(identity,id);
    if(epoch!==this.epoch)throw Error('G15_SESSION_CHANGED');
    if(!current)throw Error('G15_DRAFT_NOT_FOUND');
    if(current.state==='SYNC_OUTCOME_UNKNOWN'||current.state==='CONFIRMED_SERVER_DRAFT')
      throw Error('G15_IMMUTABLE_ATTEMPT');
    if(current.revision!==expectedRevision)throw Error('G15_REVISION_CONFLICT');
    // Parse first so a failed update cannot poison the previous draft.
    const safe=parseG15Lines(lines);
    if(new Set(safe.map(x=>x.rowId)).size!==safe.length)throw Error('G15_DUPLICATE_ROW');
    const updated=await this.local.change(identity,current,{
      lines:safe,state:'UNSYNCED',editorDigest:undefined,serverRevision:undefined
    });
    this.reviews.delete(id);
    return updated;
  }
  async prepareReview(id:string):Promise<G15Review>{
    const identity=this.assertBound(),epoch=this.epoch;
    const draft=await this.local.get(identity,id);
    if(!draft)throw Error('G15_DRAFT_NOT_FOUND');
    if(draft.state==='SYNC_OUTCOME_UNKNOWN'||draft.state==='CONFIRMED_SERVER_DRAFT')
      throw Error('G15_IMMUTABLE_ATTEMPT');
    if(this.local.isExpired(draft))throw Error('G15_DRAFT_EXPIRED');
    await this.assertFreshSession(identity);
    const ids=[...new Set(draft.lines.map(x=>x.productId))];
    const products=await this.authority.loadProducts(identity.shopId,ids);
    if(epoch!==this.epoch)throw Error('G15_SESSION_CHANGED');
    if(products.some(p=>p.shopId!==identity.shopId)||new Set(products.map(p=>p.id)).size!==products.length)
      throw Error('G15_UNTRUSTED_CATALOG');
    const cached=(await this.local.catalog(identity)).catalog?.products??[];
    if(epoch!==this.epoch)throw Error('G15_SESSION_CHANGED');
    const issues=reviewIssues(draft.lines,products,cached);
    let editor:HeldCartEditor;
    try{editor=buildEditor(draft.lines,products);}
    catch{
      // A fallback is only for disabled REVIEW rendering, NEVER for sync.
      // Oversize editor, out-of-range price, or missing product must hard-block.
      issues.push('EDITOR_INVALID');
      editor=parseHeldCartEditor({rows:[{id:draft.lines[0].rowId,productId:draft.lines[0].productId,
        description:'Invalid product — cannot sync',quantity:draft.lines[0].quantity,price:'0'}],
        customer:{name:'',phone:'',address:''},discountMode:'NONE',
        discountValue:'',method:'CASH'});
    }
    const token=crypto.randomUUID();
    this.reviews.set(id,{token,revision:draft.revision,
      fingerprint:signature(products),editor,issues});
    return {operationId:id,localRevision:draft.revision,reviewToken:token,
      issues,blocking:issues.some(issue=>hardIssues.has(issue)),editor,
      postingAllowed:false,requiresFreshCheckoutQuote:true};
  }
  /**
   * Explicit operator click only. Synchronizes to G12 server-held DRAFT,
   * NEVER to /bills. Price changes require a separate affirmative acknowledgement.
   */
  async confirmServerDraft(id:string,reviewToken:string,options:{
    operatorConfirmed:boolean;priceChangeAcknowledged:boolean
  }):Promise<G15SyncOutcome>{
    const identity=this.assertBound(),epoch=this.epoch;
    if(!options.operatorConfirmed)throw Error('G15_CONFIRMATION_REQUIRED');
    if(this.busy.has(id))throw Error('G15_IN_FLIGHT');
    const review=this.reviews.get(id);
    if(!review||review.token!==reviewToken)throw Error('G15_REVIEW_REQUIRED');
    this.busy.add(id);
    try{
      const existing=await this.local.get(identity,id);
      if(!existing||existing.revision!==review.revision||existing.state==='SYNC_OUTCOME_UNKNOWN')
        throw Error('G15_REVISION_CONFLICT');
      await this.assertFreshSession(identity);
      const fresh=await this.authority.loadProducts(identity.shopId,
        [...new Set(existing.lines.map(x=>x.productId))]);
      if(epoch!==this.epoch)return {status:'SESSION_CHANGED'};
      if(signature(fresh)!==review.fingerprint){
        const next=await this.local.change(identity,existing,{state:'REVIEW_REQUIRED'});
        return {status:'REVIEW_REQUIRED',draft:next};
      }
      if(review.issues.some(issue=>hardIssues.has(issue))||
         (review.issues.includes('PRICE_CHANGED')&&!options.priceChangeAcknowledged)){
        const next=await this.local.change(identity,existing,{state:'REVIEW_REQUIRED'});
        return {status:'REVIEW_REQUIRED',draft:next};
      }
      const body=parseHeldCartEditor(review.editor);
      const hash=await digest(body);
      if(epoch!==this.epoch)return {status:'SESSION_CHANGED'};
      // Persist the stable ID and exact-editor hash BEFORE any network request.
      const pending=await this.local.change(identity,existing,{
        state:'SYNC_OUTCOME_UNKNOWN',editorDigest:hash
      });
      if(epoch!==this.epoch)return {status:'SESSION_CHANGED'};
      this.unresolvedEditor.set(id,body);
      this.reviews.delete(id);
      try{
        const saved=await this.client.create(identity.shopId,id,body);
        if(epoch!==this.epoch)return {status:'SESSION_CHANGED'};
        if(saved.draft.ownerUserId!==identity.actorId||
           saved.draft.financialState!=='DRAFT_ONLY'||saved.draft.postingAllowed!==false||
           saved.draft.id!==id||saved.draft.shopId!==identity.shopId||
           await digest(parseHeldCartEditor(saved.draft.editor))!==hash)
          throw Error('G15_UNTRUSTED_SERVER_DRAFT');
        if(epoch!==this.epoch)return {status:'SESSION_CHANGED'};
        const final=await this.local.change(identity,pending,{
          state:'CONFIRMED_SERVER_DRAFT',serverRevision:saved.draft.revision
        });
        this.unresolvedEditor.delete(id);
        return {status:'CONFIRMED_SERVER_DRAFT',draft:final,server:saved.draft};
      }catch{
        // The POST might have committed; NEVER mark failed or generate a new ID.
        return {status:'SYNC_OUTCOME_UNKNOWN',draft:pending};
      }
    }finally{this.busy.delete(id);}
  }
  /** Unknown read-back; 404 is NOT proof a delayed POST cannot commit. */
  async resolveUnknown(id:string):Promise<G15SyncOutcome>{
    const identity=this.assertBound(),epoch=this.epoch;
    if(this.busy.has(id))throw Error('G15_IN_FLIGHT');
    const draft=await this.local.get(identity,id);
    if(!draft||draft.state!=='SYNC_OUTCOME_UNKNOWN'||!draft.editorDigest)
      throw Error('G15_NOT_UNRESOLVED');
    await this.assertFreshSession(identity);
    this.busy.add(id);
    try{
      let server:DurableCartDto;
      try{server=await this.client.get(identity.shopId,id);}
      catch{return {status:'SYNC_OUTCOME_UNKNOWN',draft};}
      if(epoch!==this.epoch)return {status:'SESSION_CHANGED'};
      if(server.id!==id||server.shopId!==identity.shopId||
         server.ownerUserId!==identity.actorId||
         server.financialState!=='DRAFT_ONLY'||server.postingAllowed!==false||
         await digest(parseHeldCartEditor(server.editor))!==draft.editorDigest)
        throw Error('G15_SERVER_DRAFT_CONFLICT');
      if(epoch!==this.epoch)return {status:'SESSION_CHANGED'};
      const confirmed=await this.local.change(identity,draft,{
        state:'CONFIRMED_SERVER_DRAFT',serverRevision:server.revision
      });
      this.unresolvedEditor.delete(id);
      return {status:'CONFIRMED_SERVER_DRAFT',draft:confirmed,server};
    }finally{this.busy.delete(id);}
  }
  async discard(id:string):Promise<void>{
    const identity=this.assertBound();
    await this.local.discard(identity,id);
    this.reviews.delete(id);this.unresolvedEditor.delete(id);
  }
}
export function g15StatusText(state:G15Draft['state'],lang:'bn'|'en'='bn'):string{
  const copy={
    UNSYNCED:['অফলাইনে খসড়া — বিল বা পেমেন্ট হয়নি','Offline draft — not billed or paid'],
    REVIEW_REQUIRED:['মূল্য/স্টক/অনুমতি পুনরায় যাচাই দরকার','Price, stock or access review required'],
    SYNC_OUTCOME_UNKNOWN:['সেভ অনিশ্চিত — একই ID যাচাই; না মিললে Owner-এর সহায়তা নিন','Save uncertain — reconcile original ID; contact Owner if unresolved'],
    FAILED:['স্থানীয় খসড়া ব্যর্থ — বিক্রি হয়নি','Local draft failed — no sale'],
    CONFIRMED_SERVER_DRAFT:['সার্ভারে Hold সেভ হয়েছে — বিল হয়নি','Saved on server as Hold — not invoiced']
  } satisfies Record<G15Draft['state'],[string,string]>;
  return copy[state][lang==='bn'?0:1];
}
