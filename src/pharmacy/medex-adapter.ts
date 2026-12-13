/**
 * Optional MedEx search bridge, adapted from HMS's medicine-external-lookup.ts
 * for identifier metadata only. No clinical/patient data leaves this service.
 * DISABLED by default. Enable only where written commercial extraction/retention
 * rights have been confirmed for this POS deployment.
 */
import {createHash} from 'node:crypto';

export type MedexCandidate={
 source:'MEDEX';sourceKey:string;brandName:string;genericName:string;
 strength:string;dosageForm:string;manufacturer:string;
};
const cache=new Map<string,{until:number;data:ReadonlyArray<MedexCandidate>}>();
const MAX_QUERY=80;
export const medexFallbackEnabled=()=>process.env.OZZYL_MEDEX_FALLBACK_ALLOWED==='true';

const clean=(html:string)=>html.replace(/<[^>]*>/g,'').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim();
function parts(title:string){
 const match=title.match(/\(([^)]+)\)$/);
 const dosageForm=match?.[1]?.trim()||'';
 const remaining=match?title.replace(/\s*\([^)]+\)$/,'').trim():title;
 const strengthMatch=remaining.match(/\b\d+(?:\.\d+)?\s*(?:mcg|mg|µg|μg|ug|gm|g|ml|iu|units?|%)(?![a-z])(?:\s*\/\s*\d+(?:\.\d+)?\s*(?:mcg|mg|µg|μg|ug|gm|g|ml|iu|units?|%)(?![a-z]))?(?:\s*\+\s*\d+(?:\.\d+)?\s*(?:mcg|mg|µg|μg|ug|gm|g|ml|iu|units?|%)(?![a-z]))*/i);
 const strength=strengthMatch?.[0]?.replace(/\s+/g,'')||'';
 const brandName=strength?remaining.replace(strengthMatch![0],'').replace(/\s+/g,' ').trim():remaining;
 return {brandName,strength,dosageForm};
}
export function parseMedexSearchHtml(html:string):MedexCandidate[]{
 const regex=/<div class="search-result-title">.*?<a[^>]*>(.*?)<\/a>.*?<\/div>\s*<p>(.*?)<\/p>/gs;
 const out:MedexCandidate[]=[],seen=new Set<string>();
 for(let match=regex.exec(html);match!==null;match=regex.exec(html)){
  const title=clean(match[1]??''),description=(match[2]??'').replace(/\n/g,' ');
  if(!title)continue;
  const {brandName,strength,dosageForm}=parts(title);
  const genericName=clean(/<i>\((.*?)\)<\/i>/.exec(description)?.[1]??'');
  const manufacturer=clean(/(?:is manufactured by|by)\s+([^<]+)/i.exec(description)?.[1]??'');
  if(!brandName||!genericName||!manufacturer||!strength||!dosageForm)continue;
  if([brandName,genericName,manufacturer,strength,dosageForm].some(x=>x.length>160))continue;
  const identity=[brandName,genericName,manufacturer,strength,dosageForm].map(x=>x.trim().toLowerCase()).join('|');
  const sourceKey=createHash('sha256').update(identity).digest('hex');
  if(seen.has(sourceKey))continue;
  seen.add(sourceKey);
  out.push({source:'MEDEX',sourceKey,brandName,genericName,strength,dosageForm,manufacturer});
  if(out.length>=25)break;
 }
 return out;
}
/** Hard cap parsed HTML size. Redirects are rejected rather than following unknown domains. */
async function limitedHtml(response:Response):Promise<string>{
 const limit=1_500_000,reader=response.body?.getReader();
 if(!reader)throw Error('External response had no readable body');
 const chunks:Uint8Array[]=[],decoder=new TextDecoder();
 let size=0;
 for(;;){
  const {done,value}=await reader.read();if(done)break;
  size+=value.byteLength;if(size>limit){await reader.cancel();throw Error('External search response too large');}
  chunks.push(value);
 }
 return chunks.map(bytes=>decoder.decode(bytes,{stream:true})).join('')+decoder.decode();
}
export async function fetchMedexCandidates(query:string,transport:typeof fetch=fetch):Promise<MedexCandidate[]>{
 if(!medexFallbackEnabled())return [];
 const q=query.trim();if(q.length<2||q.length>MAX_QUERY)return [];
 const key=q.toLocaleLowerCase('en');
 const hit=cache.get(key);if(hit&&hit.until>Date.now())return [...hit.data];
 const url=new URL('https://medex.com.bd/search');url.searchParams.set('search',q);
 const resp=await transport(url.toString(),{
  redirect:'error',headers:{Accept:'text/html','User-Agent':'Ozzyl Pharmacy Medicine Lookup (authorized integration)'},
  signal:AbortSignal.timeout(6000)
 });
 if(!resp.ok||!resp.headers.get('content-type')?.toLowerCase().includes('text/html'))
  throw Error('External medicine source unavailable');
 const found=parseMedexSearchHtml(await limitedHtml(resp));
 if(cache.size>=80)cache.delete(cache.keys().next().value!);
 cache.set(key,{until:Date.now()+5*60_000,data:found});
 return found;
}
