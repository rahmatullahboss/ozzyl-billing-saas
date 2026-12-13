import { createHash } from 'node:crypto';

const sources=new Set(['HMS','DGDA','MEDEX']);
const identityFields=['brand_name','generic_name','strength','dosage_form','manufacturer','pack_size'];
const fields=['source','source_key',...identityFields,'mrp_minor'];
function text(value,max,nullable=false){
  if(nullable && value===null)return null;
  if(typeof value!=='string'||!value.length||value!==value.trim()||value.length>max||/[\u0000-\u001f\u007f]/u.test(value))throw Error('INVALID_REFERENCE_FIELD');
  return value;
}
function minor(value,nullable=false){
  if(nullable&&value===null)return null;
  if(typeof value!=='string'||!/^(0|[1-9][0-9]{0,10})$/.test(value)||BigInt(value)>10000000000n)throw Error('INVALID_MRP_MINOR');
  return value;
}
function normalized(raw,proposed){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('INVALID_REFERENCE_ROW');
  if(proposed&&Object.keys(raw).some(key=>!fields.includes(key)))throw Error('UNEXPECTED_REFERENCE_FIELD');
  if(!sources.has(raw.source))throw Error('INVALID_SOURCE');
  const out={source:raw.source,source_key:text(raw.source_key,160)};
  for(const field of identityFields)out[field]=text(raw[field],160,field==='pack_size');
  out.mrp_minor=minor(raw.mrp_minor,!proposed);
  if(proposed&&out.mrp_minor==='0')throw Error('ZERO_MRP_REQUIRES_SEPARATE_REVIEW');
  return out;
}
const key=row=>JSON.stringify([row.source,row.source_key]);
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * Pure read-only preview. Never treats a source refresh as DGDA verification,
 * automatically creates new products, modifies batch prices or authorizes sales.
 * Monetary values are canonical integer poisha strings, never floats.
 * Exact source identity + pack must match; changes need separate identity review.
 */
export function previewMedicinePriceRefresh(currentRows,proposedRows){
  if(!Array.isArray(currentRows)||!Array.isArray(proposedRows)||!proposedRows.length||proposedRows.length>100000||currentRows.length>100000)throw Error('INVALID_REFRESH_SIZE');
  const current=new Map();
  for(const raw of currentRows){
    const row=normalized(raw,false), k=key(row);
    if(current.has(k))throw Error('DUPLICATE_CURRENT_REFERENCE');
    current.set(k,row);
  }
  const proposed=new Map();
  for(const raw of proposedRows){
    const row=normalized(raw,true), k=key(row);
    if(proposed.has(k))throw Error('DUPLICATE_PROPOSED_REFERENCE');
    proposed.set(k,row);
  }
  const results=[];
  for(const k of [...proposed.keys()].sort()){
    const next=proposed.get(k), old=current.get(k);
    const status=!old?'UNKNOWN_REFERENCE':identityFields.some(f=>old[f]!==next[f])?'IDENTITY_CHANGED':
      old.mrp_minor===next.mrp_minor?'UNCHANGED':old.mrp_minor===null?'NEW_REFERENCE_PRICE':'PRICE_CHANGED';
    results.push({source:next.source,source_key:next.source_key,identity:Object.fromEntries(identityFields.map(f=>[f,next[f]])),
      previous_mrp_minor:old?.mrp_minor??null,proposed_mrp_minor:next.mrp_minor,status,
      expected_reference_digest:old?digest(old):null});
  }
  const counts={UNKNOWN_REFERENCE:0,IDENTITY_CHANGED:0,UNCHANGED:0,NEW_REFERENCE_PRICE:0,PRICE_CHANGED:0};
  for(const row of results)counts[row.status]++;
  return {schema_version:1,preview_digest:digest(results),counts,results,
    publishable:counts.UNKNOWN_REFERENCE===0&&counts.IDENTITY_CHANGED===0&&counts.NEW_REFERENCE_PRICE+counts.PRICE_CHANGED>0,
    applied:false};
}
