/**
 * HMS master reference reconciliation only. This MUST NOT certify DGDA status.
 * A repeat import is permitted only when all approved fields match exactly;
 * independently verified metadata and historical references are never reset
 * by a source-only refresh.
 */
const rowFields=['source_key','brand_name','generic_name','strength','dosage_form','manufacturer','pack_size','mrp_minor'];
export function assertHmsReferenceSnapshot(
 expectedRows, // Map<source_key, importer [key,brand,generic,strength,form,maker,pack,minor]>
 storedRows // PG rows from shop-independent source catalog, selected by exact keys
){
 if(!(expectedRows instanceof Map)||!Array.isArray(storedRows))
  throw Error('INVALID_REFERENCE_SNAPSHOT');
 const byKey=new Map();
 for(const record of storedRows){
  if(!record||typeof record!=='object'||!record.source_key||
    byKey.has(record.source_key))
   throw Error('HMS_REFERENCE_DUPLICATE_OR_INVALID');
  byKey.set(record.source_key,record);
 }
 if(byKey.size!==expectedRows.size)throw Error('IMPORTED_COUNT_MISMATCH');
 for(const [key,approved] of expectedRows){
  if(!Array.isArray(approved)||approved.length!==8||approved[0]!==key)
   throw Error('INVALID_APPROVED_REFERENCE');
  const actual=byKey.get(key);
  if(!actual)throw Error('IMPORTED_COUNT_MISMATCH');
  // All fields come from explicit, typed PostgreSQL SELECT; cast mrp_minor
  // to text in SQL to avoid numeric precision loss or implicit conversions.
  const stored=rowFields.map(field=>actual[field]??null);
  if(JSON.stringify(approved)!==JSON.stringify(stored))
   throw Error('HMS_REFERENCE_DRIFT_REQUIRES_REVIEW');
 }
 return expectedRows.size;
}
