/**
 * Draft Dealer contract inputs: local, exact-value formatting and PDF digest.
 * The selected document is NEVER uploaded, cached or sent to the API.
 * Hash alone is NOT proof of a legally signed contract.
 */
const minorMax=9999999999999999n;
export function takaToMinor(value:string):string|null{
  const raw=value.trim();
  if(!/^(?:0|[1-9]\d{0,13})(?:\.\d{1,2})?$/.test(raw))return null;
  const [whole,fraction='']=raw.split('.');
  const minor=BigInt(whole)*100n+BigInt((fraction||'0').padEnd(2,'0'));
  return minor<=minorMax?minor.toString():null;
}
export function minorToTaka(value:string):string{
  if(!/^(?:0|[1-9]\d{0,15})$/.test(value))return '';
  const minor=BigInt(value);
  if(minor>minorMax)return '';
  return (minor/100n).toString()+'.'+(minor%100n).toString().padStart(2,'0');
}
/** Verify PDF magic bytes and 5 MiB cap before hashing. No document contents leave the device. */
export async function pdfTermsDigest(file:File):Promise<string>{
  if(!/\.pdf$/i.test(file.name)||file.size<5||file.size>5*1024*1024||
    (file.type!==''&&file.type!=='application/pdf'))
    throw new Error('৫ MB-এর মধ্যে একটি বৈধ PDF চুক্তি নির্বাচন করুন।');
  const buffer=await file.arrayBuffer();
  const start=String.fromCharCode(...new Uint8Array(buffer,0,5));
  if(start!=='%PDF-')throw new Error('ফাইলটি PDF নয়; চুক্তির আসল PDF নির্বাচন করুন।');
  if(!crypto?.subtle)throw new Error('নিরাপদ SHA-256 যাচাই পাওয়া যায়নি।');
  const digest=await crypto.subtle.digest('SHA-256',buffer);
  return Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
}
