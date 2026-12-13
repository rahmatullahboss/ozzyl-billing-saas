import {createHash} from 'node:crypto';
import {mapHmsMedicineRow} from './hms-reference-input.mjs';
import {parseMedicinePriceCsv} from './price-refresh-csv.mjs';
import {previewMedicinePriceRefresh} from './price-refresh-preview.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const headers=['source','source_key','brand_name','generic_name','strength','dosage_form','manufacturer','pack_size','mrp_minor'];
const identity=headers.slice(2,-1);
const maxBytes=32*1024*1024;
const fileLimit=900000; // leave headroom under existing 1 MB API limit
const cell=v=>'"'+String(v??'').replaceAll('"','""')+'"';
const header=headers.join(',')+'\r\n';
function fromMapped(row){
 return Object.fromEntries(headers.map((h,i)=>[h,i===0?'HMS':row[i-1]]));
}
function encodeNew(r){
 return {id:r.source_key,brand_name:r.brand_name,form:r.dosage_form,strength:r.strength,
  price:r.mrp_minor===null?null:(BigInt(r.mrp_minor)/100n)+'.'+String(BigInt(r.mrp_minor)%100n).padStart(2,'0'),
  pack_size:r.pack_size,generic_name:r.generic_name,company_name:r.manufacturer};
}
/** Validate exact authorized full HMS snapshot and prepare separate review artifacts.
 * No writes to catalog, no publication authority, no deletion of missing records.
 */
export function stageHmsReferenceRefresh(bytes,currentRows,approval){
 if(!Buffer.isBuffer(bytes)||bytes.length>maxBytes||!bytes.length)throw Error('INVALID_HMS_FEED_SIZE');
 if(!approval||!Number.isSafeInteger(approval.expectedRows)||approval.expectedRows<1||approval.expectedRows>100000||
  !/^[a-f0-9]{64}$/.test(approval.approvedSha256??'')||hash(bytes)!==approval.approvedSha256)throw Error('HMS_FEED_APPROVAL_MISMATCH');
 if(!Array.isArray(currentRows)||currentRows.length>100000)throw Error('INVALID_CURRENT_CATALOG_SIZE');
 const proposed=new Map(),current=new Map();
 for(const line of new TextDecoder('utf-8',{fatal:true}).decode(bytes).split(/\r?\n/u)){
  if(!line.trim())continue;
  if(line.length>12000)throw Error('HMS_FEED_ROW_TOO_LARGE');
  let raw;try{raw=JSON.parse(line);}catch{throw Error('HMS_FEED_INVALID_JSON');}
  const row=mapHmsMedicineRow(raw);
  if(!row)throw Error('HMS_FEED_INVALID_ROW');
  const record=fromMapped(row);
  if(proposed.has(record.source_key))throw Error('HMS_FEED_DUPLICATE_KEY');
  proposed.set(record.source_key,record);
  if(proposed.size>100000)throw Error('HMS_FEED_ROW_LIMIT');
 }
 if(proposed.size!==approval.expectedRows)throw Error('HMS_FEED_COUNT_MISMATCH');
 for(const r of currentRows){
  if(!r||r.source!=='HMS'||typeof r.source_key!=='string'||current.has(r.source_key)||
   (r.mrp_minor!==null&&(typeof r.mrp_minor!=='string'||!/^(0|[1-9][0-9]{0,10})$/.test(r.mrp_minor)||BigInt(r.mrp_minor)>10000000000n)))throw Error('INVALID_CURRENT_CATALOG_ROW');
  current.set(r.source_key,r);
 }
 const counts={newIdentity:0,identityDrift:0,missingUpstream:0,missingOrZeroPrice:0,unchanged:0,changedPrice:0};
 const review=[],newRows=[],changes=[];
 for(const id of [...proposed.keys()].sort()){
  const next=proposed.get(id),old=current.get(id);
  if(!old){counts.newIdentity++;newRows.push(encodeNew(next));continue;}
  if(identity.some(k=>old[k]!==next[k])){counts.identityDrift++;review.push({source_key:id,status:'IDENTITY_DRIFT',previous:Object.fromEntries(headers.map(k=>[k,old[k]])),proposed:next});continue;}
  if(next.mrp_minor===null||next.mrp_minor==='0'){counts.missingOrZeroPrice++;review.push({source_key:id,status:'MISSING_OR_ZERO_SOURCE_PRICE',previous_mrp_minor:old.mrp_minor});continue;}
  if(old.mrp_minor===next.mrp_minor){counts.unchanged++;continue;}
  counts.changedPrice++;changes.push(next);
 }
 for(const id of [...current.keys()].sort())if(!proposed.has(id)){counts.missingUpstream++;review.push({source_key:id,status:'MISSING_UPSTREAM_NO_DELETE'});}
 const files=[];
 let chunk=[],size=Buffer.byteLength(header);
 const finish=()=>{
  if(!chunk.length)return;
  const csv=header+chunk.map(r=>headers.map(h=>cell(r[h])).join(',')+'\r\n').join('');
  const parsed=parseMedicinePriceCsv(csv);
  const preview=previewMedicinePriceRefresh(parsed.map(r=>current.get(r.source_key)),parsed);
  if(!preview.publishable||preview.counts.PRICE_CHANGED+preview.counts.NEW_REFERENCE_PRICE!==parsed.length)throw Error('HMS_REFRESH_PREVIEW_MISMATCH');
  files.push({name:'price-changes-'+String(files.length+1).padStart(3,'0')+'.csv',content:csv,rows:parsed.length,sha256:hash(csv),previewSha256:preview.preview_digest});
  chunk=[];size=Buffer.byteLength(header);
 };
 for(const row of changes){
  const lineBytes=Buffer.byteLength(headers.map(h=>cell(row[h])).join(',')+'\r\n');
  if(chunk.length>=5000||size+lineBytes>fileLimit)finish();
  if(size+lineBytes>fileLimit)throw Error('HMS_REFRESH_ROW_TOO_LARGE');
  chunk.push(row);size+=lineBytes;
 }
 finish();
 if(newRows.length){
  const content=newRows.map(r=>JSON.stringify(r)).join('\n')+'\n';
  files.push({name:'new-identities-review.ndjson',content,rows:newRows.length,sha256:hash(content)});
 }
 if(review.length){
  const content=review.map(r=>JSON.stringify(r)).join('\n')+'\n';
  files.push({name:'manual-review.ndjson',content,rows:review.length,sha256:hash(content)});
 }
 return {manifest:{schemaVersion:1,source:'HMS',approvedSourceSha256:approval.approvedSha256,sourceRows:proposed.size,
  currentRows:current.size,counts,files:files.map(({content,...meta})=>meta),applied:false,publicationAuthorized:false},files};
}
