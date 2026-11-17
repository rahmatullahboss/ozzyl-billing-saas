import type {GuestInvoice} from '../shared/guest-invoice-contract.js';

const DB='ozzyl-guest-invoices-v1';
const STORE='drafts';
const LIMIT=100;
const MAX_IMPORT_BYTES=2*1024*1024;
type Backup={version:1;kind:'ozzyl-guest-invoice-backup';exportedAt:string;drafts:GuestInvoice[];sha256:string};
async function digestBackup(data:Pick<Backup,'version'|'kind'|'exportedAt'|'drafts'>):Promise<string>{
  const canonical=JSON.stringify({version:data.version,kind:data.kind,
    exportedAt:data.exportedAt,drafts:data.drafts});
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}

function open():Promise<IDBDatabase>{
  if(typeof indexedDB==='undefined')return Promise.reject(Error('এই ডিভাইসে লোকাল ড্রাফট সাপোর্ট নেই'));
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB,1);
    req.onupgradeneeded=()=>{
      if(!req.result.objectStoreNames.contains(STORE))
        req.result.createObjectStore(STORE,{keyPath:'id'});
    };
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(Error('লোকাল ড্রাফট স্টোর খোলা যায়নি'));
    req.onblocked=()=>reject(Error('অন্য ট্যাবে ড্রাফট ডেটাবেজ ব্যবহার হচ্ছে'));
  });
}
async function transaction<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore,
  success:(result:T)=>void)=>void):Promise<T>{
  const db=await open();
  try{
    return await new Promise<T>((resolve,reject)=>{
      const tx=db.transaction(STORE,mode);
      let result:T;
      let got=false;
      tx.oncomplete=()=>got?resolve(result):reject(Error('লোকাল ড্রাফট ফল পাওয়া যায়নি'));
      tx.onerror=()=>reject(Error('লোকাল ড্রাফট সংরক্ষণ ব্যর্থ হয়েছে'));
      tx.onabort=()=>reject(Error('লোকাল ড্রাফট সংরক্ষণ বাতিল হয়েছে'));
      try{run(tx.objectStore(STORE),value=>{result=value;got=true;});}
      catch(e){tx.abort();reject(e);}
    });
  }finally{db.close();}
}
/** Saving an incomplete draft is allowed, issuing/exporting it is not. */
export function validateGuestDraft(value:unknown):GuestInvoice{
  if(!value||typeof value!=='object')throw Error('ড্রাফটের তথ্য সঠিক নয়');
  const v=value as GuestInvoice;
  if(v.schema!==1||typeof v.id!=='string'||!/^[0-9a-f-]{36}$/i.test(v.id)||
    typeof v.number!=='string'||!/^LOCAL-[A-Z0-9-]{8,70}$/.test(v.number)||
    typeof v.updatedAt!=='string'||!Number.isFinite(Date.parse(v.updatedAt))||
    !Array.isArray(v.lines)||v.lines.length>50||v.lines.length<1)
    throw Error('ড্রাফটের ধরন বা পরিচয় সঠিক নয়');
  const fields=['businessName','businessAddress','businessPhone','customerName','customerAddress',
    'customerPhone','issueDate','dueDate','currency','language','template','paper','discount',
    'taxRate','shipping','notes','terms'];
  for(const key of fields){
    const value=(v as unknown as Record<string,unknown>)[key];
    if(typeof value!=='string'||value.length>1500)throw Error('ড্রাফটের তথ্য সীমা ছাড়িয়েছে');
  }
  // Older v1 backups omit paid; read them as zero without corrupting drafts.
  if(v.paid!==undefined&&(typeof v.paid!=='string'||v.paid.length>20))
    throw Error('ড্রাফটের তথ্য সীমা ছাড়িয়েছে');
  for(const line of v.lines){
    if(!line||typeof line!=='object'||typeof line.id!=='string'||line.id.length>60||
      typeof line.description!=='string'||line.description.length>240||
      typeof line.unit!=='string'||line.unit.length>20||
      typeof line.quantity!=='string'||line.quantity.length>20||
      typeof line.unitPrice!=='string'||line.unitPrice.length>20)
      throw Error('ড্রাফটের আইটেম সঠিক নয়');
  }
  if(!['BDT','USD','EUR','GBP','INR','JPY','KWD'].includes(v.currency)||
    !['bn','en'].includes(v.language)||!['A4','A5','LETTER'].includes(v.paper)||
    !['classic','minimal','modern','ledger','blue','emerald'].includes(v.template))
    throw Error('ড্রাফটের সেটিং সঠিক নয়');
  return v;
}
export async function listGuestDrafts():Promise<GuestInvoice[]>{
  const drafts=await transaction<GuestInvoice[]>('readonly',(store,success)=>{
    const req=store.getAll();
    req.onsuccess=()=>success(req.result as GuestInvoice[]);
  });
  return drafts.map(validateGuestDraft)
    .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,LIMIT);
}
export async function saveGuestDraft(invoice:GuestInvoice):Promise<void>{
  validateGuestDraft(invoice);
  const items=await listGuestDrafts();
  if(items.length>=LIMIT&&!items.some(x=>x.id===invoice.id))
    throw Error('১০০টি লোকাল ড্রাফট পূর্ণ। পুরোনো ড্রাফট মুছুন বা ব্যাকআপ নিন।');
  await transaction<void>('readwrite',(store,success)=>{
    const req=store.put(invoice);
    req.onsuccess=()=>success(undefined);
  });
}
export async function deleteGuestDraft(id:string):Promise<void>{
  if(!/^[0-9a-f-]{36}$/i.test(id))throw Error('ড্রাফটের পরিচয় সঠিক নয়');
  await transaction<void>('readwrite',(store,success)=>{
    const req=store.delete(id);
    req.onsuccess=()=>success(undefined);
  });
}
export async function exportGuestBackup():Promise<string>{
  const data={version:1 as const,kind:'ozzyl-guest-invoice-backup' as const,
    exportedAt:new Date().toISOString(),drafts:await listGuestDrafts()};
  const backup:Backup={...data,sha256:await digestBackup(data)};
  return JSON.stringify(backup,null,2);
}
/** Explicit manual import: refuse existing IDs rather than silently replacing PII. */
export async function importGuestBackup(data:string):Promise<number>{
  if(typeof data!=='string'||new TextEncoder().encode(data).length>MAX_IMPORT_BYTES)
    throw Error('ব্যাকআপ ফাইল ২ MB-এর মধ্যে হতে হবে');
  let backup:Backup;
  try{backup=JSON.parse(data) as Backup;}
  catch{throw Error('ব্যাকআপ JSON সঠিক নয়');}
  if(backup.version!==1||backup.kind!=='ozzyl-guest-invoice-backup'||
    !Array.isArray(backup.drafts)||backup.drafts.length>LIMIT||
    typeof backup.exportedAt!=='string'||!Number.isFinite(Date.parse(backup.exportedAt))||
    typeof backup.sha256!=='string'||!/^[a-f0-9]{64}$/.test(backup.sha256))
    throw Error('এটি Ozzyl Guest Invoice ব্যাকআপ নয়');
  const hash=await digestBackup(backup);
  if(hash!==backup.sha256)throw Error('ব্যাকআপ ফাইলের SHA-256 মিলেনি। ফাইল পরিবর্তিত বা নষ্ট।');
  const unique=new Set<string>();
  for(const raw of backup.drafts){
    const draft=validateGuestDraft(raw);
    if(unique.has(draft.id))throw Error('ব্যাকআপে একই ড্রাফট একাধিকবার আছে');
    unique.add(draft.id);
  }
  const existing=await listGuestDrafts();
  const present=new Set(existing.map(x=>x.id));
  if(backup.drafts.some(x=>present.has(x.id))||existing.length+backup.drafts.length>LIMIT)
    throw Error('আগে থেকে ড্রাফট আছে বা লোকাল সীমা ছাড়াবে। ব্যাকআপ বিদ্যমান ড্রাফট মুছবে না।');
  await transaction<void>('readwrite',(store,success)=>{
    const ops=backup.drafts.map(invoice=>store.add(invoice));
    let done=0;
    if(!ops.length){success(undefined);return;}
    for(const request of ops)request.onsuccess=()=>{if(++done===ops.length)success(undefined);};
  });
  return backup.drafts.length;
}
