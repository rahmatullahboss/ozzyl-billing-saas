import {Capacitor} from '@capacitor/core';
import {Filesystem,Directory} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';

/** PDF export is user-initiated and local-only: the bytes never leave the
 * Android app unless the user explicitly chooses an app from Android Sharesheet.
 */
export const androidFileExportAvailable=()=>Capacitor.getPlatform()==='android';

export function labelPdfBase64(bytes:Uint8Array):string{
  if(bytes.byteLength<8||bytes.byteLength>12*1024*1024)throw Error('PDF ফাইলের মাপ অনুমোদিত সীমার বাইরে');
  if(String.fromCharCode(...bytes.slice(0,5))!=='%PDF-')throw Error('PDF ডেটা সঠিক নয়');
  // Chunked, no giant String.fromCharCode spread / stack overflow.
  const chunks:string[]=[];
  for(let i=0;i<bytes.length;i+=8192){
    chunks.push(String.fromCharCode(...bytes.subarray(i,Math.min(i+8192,bytes.length))));
  }
  return btoa(chunks.join(''));
}

export async function shareAndroidLabelPdf(pdf:Uint8Array,count:number):Promise<void>{
  if(!androidFileExportAvailable())throw Error('Android অ্যাপ প্রয়োজন');
  if(!Number.isSafeInteger(count)||count<1||count>5000)throw Error('লেবেলের সংখ্যা সঠিক নয়');
  const available=await Share.canShare();
  if(!available.value)throw Error('এই Android ডিভাইসে PDF share সুবিধা নেই');
  const filename='ozzyl-labels-'+count+'-'+Date.now()+'.pdf';
  const result=await Filesystem.writeFile({
    path:filename,data:labelPdfBase64(pdf),directory:Directory.Cache
  });
  // Public Downloads is not written silently; user chooses the destination.
  await Share.share({
    title:'Ozzyl Billing Product Labels',
    text:'Product label PDF · '+count+'টি',
    url:result.uri,dialogTitle:'PDF সংরক্ষণ বা শেয়ার করুন'
  });
}

/** Ticket PDFs may contain recipient names; keep private-cache retention bounded.
 * Purge only our own exactly named files older than 24 hours; no other exports.
 * A share target may read the URI after the chooser closes, so never delete
 * the current PDF immediately after Share.share().
 */
const TICKET_CACHE_TTL_MS=24*60*60*1000;
export function staleTicketCacheNames(files:ReadonlyArray<{name:string}>,now:number):string[]{
  return files.flatMap(({name})=>{
    const match=/^ozzyl-ticket-(\d{13})(?:-[a-f0-9]{8})?\.pdf$/.exec(name);
    if(!match)return [];
    const created=Number(match[1]);
    if(!Number.isSafeInteger(created)||created<1600000000000||
       created>now-TICKET_CACHE_TTL_MS)return [];
    return [name];
  });
}
export async function cleanupStaleTicketPdfs(now=Date.now()):Promise<void>{
  if(!androidFileExportAvailable())return;
  try{
    const files=await Filesystem.readdir({directory:Directory.Cache,path:''});
    for(const name of staleTicketCacheNames(files.files,now)){
      try{await Filesystem.deleteFile({directory:Directory.Cache,path:name});}
      catch{/* Cache is best-effort; never delete non-ticket files or break PDF export. */}
    }
  }catch{/* Missing/unreadable cache must not stop user-requested sharing. */}
}
/** Save one information-only ticket to the same existing private app cache.
 * Returned filename is a strict Ozzyl allowlist basename for PrintManager.
 */
export async function saveAndroidTicketPdf(pdf:Uint8Array):Promise<{fileName:string;uri:string}>{
  if(!androidFileExportAvailable())throw Error('Android অ্যাপ প্রয়োজন');
  const base64=labelPdfBase64(pdf);
  await cleanupStaleTicketPdfs();
  const unique=globalThis.crypto?.randomUUID?.().replaceAll('-','').slice(0,8)??'';
  const fileName='ozzyl-ticket-'+Date.now()+(unique?'-'+unique:'')+'.pdf';
  const result=await Filesystem.writeFile({
    path:fileName,data:base64,directory:Directory.Cache
  });
  return {fileName,uri:result.uri};
}
/** Share Sheet does not prove the PDF was saved or printed at its destination. */
export async function shareAndroidTicketPdf(pdf:Uint8Array):Promise<void>{
  if(!androidFileExportAvailable())throw Error('Android অ্যাপ প্রয়োজন');
  const available=await Share.canShare();
  if(!available.value)throw Error('এই Android ডিভাইসে PDF share সুবিধা নেই');
  const result=await saveAndroidTicketPdf(pdf);
  await Share.share({
    title:'Ozzyl Billing Ticket',
    url:result.uri,dialogTitle:'টিকিট PDF সংরক্ষণ বা শেয়ার করুন'
  });
}
