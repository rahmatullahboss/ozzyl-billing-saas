import {createHash} from 'node:crypto';
import {parseMedicinePriceCsv} from './price-refresh-csv.mjs';
import {previewMedicinePriceRefresh} from './price-refresh-preview.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const sha=/^[a-f0-9]{64}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function evidence(value,min,max){
 if(typeof value!=='string'||value!==value.trim()||value.length<min||value.length>max||/[\u0000-\u001f\u007f]/u.test(value))throw Error('INVALID_APPROVAL_EVIDENCE');
 return value;
}
function input(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length>32*1024*1024)throw Error('INVALID_PRICE_CSV_SIZE');
 const rows=parseMedicinePriceCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
 // Validate before any database interaction, including duplicate source keys.
 previewMedicinePriceRefresh([],rows);
 return {rows,inputSha:hash(bytes)};
}
async function readCurrent(client,rows,lock=false){
 const keys=rows.map(({source,source_key})=>({source,source_key}));
 const result=await client.query(`SELECT c.id,c.source,c.source_key,c.brand_name,c.generic_name,c.strength,c.dosage_form,
 c.manufacturer,c.pack_size,c.mrp_minor::text AS mrp_minor FROM public.medicine_reference_catalog c
 JOIN jsonb_to_recordset($1::jsonb) AS k(source text,source_key text)
 ON c.source=k.source AND c.source_key=k.source_key
 ORDER BY c.source,c.source_key${lock?' FOR UPDATE OF c':''}`,[JSON.stringify(keys)]);
 return result.rows;
}
export async function previewCsvAgainstCatalog(client,bytes){
 const {rows,inputSha}=input(bytes);
 await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 try{
  const result=previewMedicinePriceRefresh(await readCurrent(client,rows),rows);
  await client.query('COMMIT');
  return {...result,input_sha256:inputSha};
 }catch(e){await client.query('ROLLBACK');throw e;}
}
/** Offline owner-credential candidate, NOT an HTTP/platform-admin publisher.
 * Never call against production until canonical schema and access policy approved.
 * Client must be dedicated, connected and idle; function owns its transaction.
 */
export async function publishApprovedCsvCandidate(client,bytes,approval){
 const {rows,inputSha}=input(bytes);
 if(!approval||!uuid.test(approval.publicationId??'')||!sha.test(approval.inputSha??'')||
 !sha.test(approval.previewSha??'')||approval.inputSha!==inputSha||
 approval.expectedCount!==rows.length)throw Error('APPROVAL_MISMATCH');
 const ev=evidence(approval.evidenceReference,8,240),actor=evidence(approval.operatorReference,3,160);
 await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
 try{
  await client.query("SET LOCAL lock_timeout='5s'");
  await client.query("SET LOCAL statement_timeout='60s'");
  const prior=(await client.query(`SELECT input_sha256,preview_sha256,evidence_reference,operator_reference,proposed_count,changed_count
   FROM public.medicine_reference_price_publications WHERE id=$1`,[approval.publicationId])).rows[0];
  if(prior){
   if(prior.input_sha256!==inputSha||prior.preview_sha256!==approval.previewSha||prior.evidence_reference!==ev||
    prior.operator_reference!==actor||prior.proposed_count!==rows.length)throw Error('PUBLICATION_KEY_CONFLICT');
   const count=(await client.query('SELECT count(*)::int AS n FROM public.medicine_reference_price_revisions WHERE publication_id=$1',[approval.publicationId])).rows[0]?.n;
   if(count!==prior.changed_count)throw Error('PUBLICATION_HISTORY_INTEGRITY');
   await client.query('COMMIT');
   return {publicationId:approval.publicationId,changedCount:count,replayed:true};
  }
  const current=await readCurrent(client,rows,true);
  const preview=previewMedicinePriceRefresh(current,rows);
  if(!preview.publishable||preview.preview_digest!==approval.previewSha)throw Error('STALE_OR_BLOCKED_PRICE_PREVIEW');
  const changes=preview.results.filter(r=>r.status==='PRICE_CHANGED'||r.status==='NEW_REFERENCE_PRICE');
  const ids=new Map(current.map(r=>[JSON.stringify([r.source,r.source_key]),r.id]));
  await client.query(`INSERT INTO public.medicine_reference_price_publications
   (id,input_sha256,preview_sha256,evidence_reference,operator_reference,proposed_count,changed_count)
   VALUES($1,$2,$3,$4,$5,$6,$7)`,[approval.publicationId,inputSha,approval.previewSha,ev,actor,rows.length,changes.length]);
  for(const row of changes){
   const id=ids.get(JSON.stringify([row.source,row.source_key]));
   const updated=await client.query(`UPDATE public.medicine_reference_catalog SET mrp_minor=$1,updated_at=clock_timestamp()
    WHERE id=$2 AND mrp_minor IS NOT DISTINCT FROM $3::bigint`,[row.proposed_mrp_minor,id,row.previous_mrp_minor]);
   if(updated.rowCount!==1)throw Error('REFERENCE_PRICE_CAS_FAILED');
   await client.query(`INSERT INTO public.medicine_reference_price_revisions
    (publication_id,reference_id,previous_mrp_minor,new_mrp_minor,reference_digest) VALUES($1,$2,$3,$4,$5)`,
    [approval.publicationId,id,row.previous_mrp_minor,row.proposed_mrp_minor,row.expected_reference_digest]);
  }
  await client.query('COMMIT');
  return {publicationId:approval.publicationId,changedCount:changes.length,replayed:false};
 }catch(e){await client.query('ROLLBACK');throw e;}
}
