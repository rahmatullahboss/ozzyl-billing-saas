/**
 * G15 offline storage: ONLY non-financial, non-PII catalog hints and cart item IDs.
 * No session tokens, customer details, negotiated prices, payments, invoices or
 * delivery information may be persisted here. The existing G12 server owns Hold.
 * IndexedDB is not a secure vault: a future sensitive Android queue needs Keystore.
 */
import {z} from 'zod';

const uuid=z.string().uuid();
const unit=z.enum(['PCS','KG','G','L','ML','M','CM']);
const lineSchema=z.strictObject({
  rowId:uuid,productId:uuid,quantity:z.string().regex(/^(?:[0-9]{1,7})(?:\.[0-9]{1,3})?$/).max(20),
  unitCode:unit,
  /** MUS identity is nonfinancial; never infer pack conversion from old price. */
  sellingUnitId:uuid.optional(),
  sellingUnitRevision:z.number().int().safe().positive().optional()
}).superRefine((value,ctx)=>{
  if(Boolean(value.sellingUnitId)!==Boolean(value.sellingUnitRevision))
    ctx.addIssue({code:'custom',message:'G15_MUS_SELECTION_INCOMPLETE'});
});
const productSchema=z.strictObject({
  shopId:uuid,id:uuid,name:z.string().min(1).max(200),active:z.boolean(),
  unitCode:unit,unitPriceMinor:z.number().int().safe().nonnegative(),
  trackStock:z.boolean(),availableBaseUnits:z.number().int().safe()
});
// Catalog price is a merchant financial quote, not a safe offline hint.
// Fresh server product responses retain prices only in volatile memory.
const safeCatalogProductSchema=productSchema.omit({unitPriceMinor:true});
const legacyCatalogProductSchema=productSchema;
const stateSchema=z.enum(['UNSYNCED','REVIEW_REQUIRED','SYNC_OUTCOME_UNKNOWN',
  'FAILED','CONFIRMED_SERVER_DRAFT','TERMINALLY_RETIRED']);
const draftSchema=z.strictObject({
  version:z.literal(1),operationId:uuid,shopId:uuid,actorId:uuid,
  revision:z.number().int().min(1),createdAt:z.string().datetime({offset:true}),
  updatedAt:z.string().datetime({offset:true}),
  lines:z.array(lineSchema).min(1).max(50),
  state:stateSchema,editorDigest:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  serverRevision:z.number().int().positive().optional()
});
const catalogSchema=z.strictObject({
  version:z.literal(1),shopId:uuid,fetchedAt:z.string().datetime({offset:true}),
  products:z.array(safeCatalogProductSchema).max(200)
});
// Legacy v1 IndexedDB stored list price; on next authenticated read, scrub
// it via the same revision CAS rather than leaving historical pricing at rest.
const legacyCatalogSchema=catalogSchema.extend({
  products:z.array(legacyCatalogProductSchema).max(200)
});
export const parseG15Lines=(raw:unknown):G15Line[]=>z.array(lineSchema).min(1).max(50).parse(raw);
export const parseG15Products=(raw:unknown):G15Product[]=>z.array(productSchema).max(200).parse(raw);
export type G15Line=z.infer<typeof lineSchema>;
export type G15Product=z.infer<typeof productSchema>;
export type G15Draft=z.infer<typeof draftSchema>;
export type G15Status=z.infer<typeof stateSchema>;
export type G15Catalog=z.infer<typeof catalogSchema>;
export type G15Identity={shopId:string;actorId:string};
export type G15CustomerHint={id:string;name:string;phone:string};
export const G15_DRAFT_MAX_AGE_MS=7*24*60*60*1000;
export const G15_CATALOG_FRESH_MS=10*60*1000;
const MAX_VALUE_BYTES=120_000;
const MAX_LOCAL_DRAFTS=100;

export function requireG15Identity(identity:G15Identity):G15Identity{
  return {shopId:uuid.parse(identity.shopId),actorId:uuid.parse(identity.actorId)};
}
function scope(identity:G15Identity):string{
  const {shopId,actorId}=requireG15Identity(identity);
  return 'scope/'+shopId+'/'+actorId+'/';
}
const draftKey=(identity:G15Identity,id:string)=>scope(identity)+'draft/'+uuid.parse(id);
const catalogKey=(identity:G15Identity)=>scope(identity)+'catalog';

export interface G15KeyValueStore{
  get(key:string):Promise<unknown>;
  /** A transaction-scoped capacity check avoids two-tab overfill. */
  createWithinLimit(key:string,prefix:string,value:unknown,limit:number):
    Promise<'CREATED'|'LIMIT'|'CONFLICT'>;
  compareAndSet(key:string,expectedRevision:number|null,value:unknown):Promise<boolean>;
  keys(prefix:string):Promise<string[]>;
  /** Atomic read/check/delete. Never remove an in-flight or uncertain attempt. */
  compareAndDeleteSafeLocal(key:string,expectedRevision:number):Promise<boolean>;
}

/** IndexedDB CAS is transactional across tabs; never use localStorage for a queue. */
export class G15IndexedDbStore implements G15KeyValueStore{
  private async open():Promise<IDBDatabase>{
    if(typeof indexedDB==='undefined')throw new Error('G15_STORAGE_UNAVAILABLE');
    return new Promise((resolve,reject)=>{
      const r=indexedDB.open('ozzyl-g15-nonfinancial-v1',1);
      r.onupgradeneeded=()=>{
        if(!r.result.objectStoreNames.contains('values'))r.result.createObjectStore('values');
      };
      r.onsuccess=()=>resolve(r.result);
      r.onerror=()=>reject(new Error('G15_STORAGE_UNAVAILABLE'));
      r.onblocked=()=>reject(new Error('G15_STORAGE_BLOCKED'));
    });
  }
  private async transaction<T>(mode:IDBTransactionMode,
      work:(store:IDBObjectStore,finish:(value:T)=>void)=>void):Promise<T>{
    const db=await this.open();
    return new Promise<T>((resolve,reject)=>{
      let result:T,settled=false;
      const tx=db.transaction('values',mode);
      const fail=()=>{if(!settled){settled=true;db.close();reject(new Error('G15_STORAGE_FAILED'));}};
      tx.onabort=fail;tx.onerror=fail;
      tx.oncomplete=()=>{if(!settled){settled=true;db.close();resolve(result);}};
      try{work(tx.objectStore('values'),value=>{result=value;});}
      catch{try{tx.abort();}catch{fail();}}
    });
  }
  get(key:string):Promise<unknown>{
    return this.transaction('readonly',(store,finish)=>{
      const r=store.get(key);
      r.onsuccess=()=>finish(r.result);
    });
  }
  createWithinLimit(key:string,prefix:string,value:unknown,limit:number):
      Promise<'CREATED'|'LIMIT'|'CONFLICT'>{
    const json=JSON.stringify(value);
    if(!json||new TextEncoder().encode(json).byteLength>MAX_VALUE_BYTES)
      throw new Error('G15_STORAGE_LIMIT');
    return this.transaction('readwrite',(store,finish)=>{
      const keys=store.getAllKeys(IDBKeyRange.bound(prefix,prefix+'\uffff'));
      keys.onsuccess=()=>{
        if(keys.result.includes(key)){finish('CONFLICT');return;}
        if(keys.result.length>=limit){finish('LIMIT');return;}
        store.put(JSON.parse(json),key);finish('CREATED');
      };
    });
  }
  compareAndSet(key:string,expectedRevision:number|null,value:unknown):Promise<boolean>{
    const json=JSON.stringify(value);
    if(!json||new TextEncoder().encode(json).byteLength>MAX_VALUE_BYTES)
      throw new Error('G15_STORAGE_LIMIT');
    return this.transaction('readwrite',(store,finish)=>{
      const r=store.get(key);
      r.onsuccess=()=>{
        const current=r.result as {revision?:unknown}|undefined;
        if(expectedRevision===null?current!==undefined:
           current?.revision!==expectedRevision){finish(false);return;}
        store.put(JSON.parse(json),key);
        finish(true);
      };
    });
  }
  keys(prefix:string):Promise<string[]>{
    return this.transaction('readonly',(store,finish)=>{
      const r=store.getAllKeys(IDBKeyRange.bound(prefix,prefix+'\uffff'));
      r.onsuccess=()=>finish(r.result.map(String));
    });
  }
  compareAndDeleteSafeLocal(key:string,expectedRevision:number):Promise<boolean>{
    return this.transaction('readwrite',(store,finish)=>{
      const r=store.get(key);
      r.onsuccess=()=>{
        const current=r.result as {revision?:unknown;state?:unknown}|undefined;
        if(current?.revision!==expectedRevision||
          !['UNSYNCED','REVIEW_REQUIRED','FAILED','CONFIRMED_SERVER_DRAFT','TERMINALLY_RETIRED'].includes(String(current?.state))){
          finish(false);return;
        }
        store.delete(key);finish(true);
      };
    });
  }
}

/** Deterministic test double, not used for production synchronization. */
export class G15MemoryStore implements G15KeyValueStore{
  private readonly map=new Map<string,unknown>();
  async get(key:string){return structuredClone(this.map.get(key));}
  async createWithinLimit(key:string,prefix:string,value:unknown,limit:number){
    if(this.map.has(key))return 'CONFLICT' as const;
    if([...this.map.keys()].filter(k=>k.startsWith(prefix)).length>=limit)
      return 'LIMIT' as const;
    this.map.set(key,structuredClone(value));return 'CREATED' as const;
  }
  async compareAndSet(key:string,expectedRevision:number|null,value:unknown){
    const current=this.map.get(key) as {revision?:unknown}|undefined;
    if(expectedRevision===null?current!==undefined:current?.revision!==expectedRevision)return false;
    this.map.set(key,structuredClone(value));return true;
  }
  async keys(prefix:string){return [...this.map.keys()].filter(x=>x.startsWith(prefix));}
  async compareAndDeleteSafeLocal(key:string,expectedRevision:number){
    const current=this.map.get(key) as {revision?:unknown;state?:unknown}|undefined;
    if(current?.revision!==expectedRevision||
      !['UNSYNCED','REVIEW_REQUIRED','FAILED','CONFIRMED_SERVER_DRAFT','TERMINALLY_RETIRED'].includes(String(current?.state)))return false;
    this.map.delete(key);return true;
  }
}

export class G15LocalRepository{
  private readonly customers=new Map<string,{expires:number;rows:G15CustomerHint[]}>();
  constructor(private readonly storage:G15KeyValueStore=new G15IndexedDbStore(),
              private readonly now:()=>number=()=>Date.now()){}
  async create(identity:G15Identity,rawLines:unknown):Promise<G15Draft>{
    const parsed=parseG15Lines(rawLines);
    if(new Set(parsed.map(x=>x.rowId)).size!==parsed.length)throw Error('G15_DUPLICATE_ROW');
    if(typeof crypto==='undefined'||!crypto.randomUUID)throw Error('G15_CRYPTO_REQUIRED');
    const time=new Date(this.now()).toISOString();
    const result:draftSchemaType={
      version:1,operationId:crypto.randomUUID(),...requireG15Identity(identity),
      revision:1,createdAt:time,updatedAt:time,lines:parsed,state:'UNSYNCED'
    };
    const inserted=await this.storage.createWithinLimit(
      draftKey(identity,result.operationId),scope(identity)+'draft/',result,MAX_LOCAL_DRAFTS);
    if(inserted!=='CREATED')throw Error(inserted==='LIMIT'?'G15_DRAFT_LIMIT':'G15_COLLISION');
    return result;
  }
  async get(identity:G15Identity,id:string):Promise<G15Draft|null>{
    const raw=await this.storage.get(draftKey(identity,id));
    if(raw===undefined)return null;
    const parsed=draftSchema.parse(raw);
    if(parsed.shopId!==identity.shopId||parsed.actorId!==identity.actorId)
      throw Error('G15_SCOPE_MISMATCH');
    return parsed;
  }
  async list(identity:G15Identity):Promise<G15Draft[]>{
    const keys=await this.storage.keys(scope(identity)+'draft/');
    if(keys.length>MAX_LOCAL_DRAFTS)throw Error('G15_SCOPE_LIMIT');
    const records=await Promise.all(keys.map(async key=>this.storage.get(key)));
    return records.filter(row=>row!==undefined).map(row=>draftSchema.parse(row)).filter(row=>
      row.shopId===identity.shopId&&row.actorId===identity.actorId)
      .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
  }
  async change(identity:G15Identity,existing:G15Draft,
       changes:Partial<Pick<G15Draft,'lines'|'state'|'editorDigest'|'serverRevision'>>):Promise<G15Draft>{
    if(existing.shopId!==identity.shopId||existing.actorId!==identity.actorId)
      throw Error('G15_SCOPE_MISMATCH');
    const updated=draftSchema.parse({...existing,...changes,revision:existing.revision+1,
      updatedAt:new Date(this.now()).toISOString()});
    if(!await this.storage.compareAndSet(draftKey(identity,existing.operationId),
       existing.revision,updated))throw Error('G15_REVISION_CONFLICT');
    return updated;
  }
  async discard(identity:G15Identity,id:string):Promise<void>{
    const existing=await this.get(identity,id);
    if(!existing)return;
    if(existing.state==='SYNC_OUTCOME_UNKNOWN')throw Error('G15_UNRESOLVED_OPERATION');
    // Confirmed G12 Hold remains on server; only its local copy may be removed.
    const discarded=await this.storage.compareAndDeleteSafeLocal(
      draftKey(identity,id),existing.revision);
    if(!discarded)throw Error('G15_REVISION_CONFLICT');
  }
  async cacheCatalog(identity:G15Identity,raw:unknown):Promise<G15Catalog>{
    const live=z.array(productSchema).max(200).parse(raw);
    if(live.some(p=>p.shopId!==identity.shopId))throw Error('G15_CROSS_SHOP_CACHE');
    const products=live.map(({unitPriceMinor: _quotedPrice,...safe})=>safe);
    // No price, even of publicly listed stock, is persisted in IndexedDB.
    const next:G15Catalog={version:1,shopId:identity.shopId,
      fetchedAt:new Date(this.now()).toISOString(),products};
    // Catalog has no revision; create independent timestamp-keyed CAS with a fixed revision marker.
    const key=catalogKey(identity);
    const previous=await this.storage.get(key) as ({revision?:number}|undefined);
    const record={...next,revision:(previous?.revision??0)+1};
    if(!await this.storage.compareAndSet(key,previous?.revision??null,record))
      throw Error('G15_CACHE_CONFLICT');
    return next;
  }
  async catalog(identity:G15Identity):Promise<{catalog:G15Catalog|null;stale:boolean}>{
    const raw=await this.storage.get(catalogKey(identity));
    if(!raw)return {catalog:null,stale:true};
    const stored=z.object({revision:z.number().int().positive()}).passthrough().parse(raw);
    const {revision: _revision,...body}=stored;
    void _revision;
    const current=catalogSchema.safeParse(body);
    let result:G15Catalog;
    if(current.success)result=current.data;
    else{
      const legacy=legacyCatalogSchema.parse(body);
      if(legacy.shopId!==identity.shopId)throw Error('G15_SCOPE_MISMATCH');
      result={...legacy,products:legacy.products.map(({unitPriceMinor: _price,...safe})=>safe)};
      // Do not return the legacy price-bearing copy until the persisted
      // representation has been scrubbed. A competing tab wins CAS.
      if(!await this.storage.compareAndSet(catalogKey(identity),stored.revision,
        {...result,revision:stored.revision+1}))
        throw Error('G15_CACHE_CONFLICT');
    }
    if(result.shopId!==identity.shopId)throw Error('G15_SCOPE_MISMATCH');
    return {catalog:result,stale:this.now()-Date.parse(result.fetchedAt)>G15_CATALOG_FRESH_MS};
  }
  /** Customer PII is memory-only; never written to IndexedDB or an OS backup. */
  cacheCustomers(identity:G15Identity,rows:G15CustomerHint[]):void{
    if(rows.length>50||rows.some(x=>!uuid.safeParse(x.id).success||
      x.name.length>120||x.phone.length>24))throw Error('G15_CUSTOMER_LIMIT');
    this.customers.set(scope(identity),{expires:this.now()+3*60_000,
      rows:structuredClone(rows)});
  }
  customersFor(identity:G15Identity):{rows:G15CustomerHint[];stale:boolean}{
    const v=this.customers.get(scope(identity));
    return {rows:v&&v.expires>this.now()?structuredClone(v.rows):[],
      stale:!v||v.expires<=this.now()};
  }
  clearSensitiveMemory():void{this.customers.clear();}
  isExpired(draft:G15Draft):boolean{
    return this.now()-Date.parse(draft.createdAt)>G15_DRAFT_MAX_AGE_MS;
  }
}
type draftSchemaType=G15Draft;
