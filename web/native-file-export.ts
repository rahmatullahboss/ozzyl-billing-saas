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
