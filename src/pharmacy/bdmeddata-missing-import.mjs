/** Shared owner-only missing reference transaction; CLI handles independent admission. */
import {createHash} from 'node:crypto';
const fields='source_key,brand_name,generic_name,strength,dosage_form,manufacturer,source_version,source_sha256,source_row';
const identity=(alias)=>['brand_name','generic_name','strength','dosage_form','manufacturer'].map(k=>"lower(regexp_replace(btrim("+alias+"."+k+"), '[[:space:]]+', ' ', 'g'))").join(',');
export async function importBdmeddataMissing(db,input,{apply=false,expectedPreview=null}={}){
 await db.query('BEGIN');
 try{
  await db.query('LOCK TABLE public.medicine_reference_catalog IN SHARE ROW EXCLUSIVE MODE');
  await db.query(`CREATE TEMP TABLE bd_batch ON COMMIT DROP AS
   SELECT * FROM jsonb_to_recordset($1::jsonb) AS b(source_key text,brand_name text,generic_name text,strength text,dosage_form text,manufacturer text,source_version integer,source_sha256 text,source_row integer)`,[JSON.stringify(input)]);
  await db.query('CREATE UNIQUE INDEX ON bd_batch(source_key)');
  const drift=await db.query(`SELECT count(*)::int AS n FROM bd_batch b JOIN public.medicine_reference_catalog c
   ON c.source='BDMEDDATA' AND c.source_key=b.source_key
   WHERE ROW(c.brand_name,c.generic_name,c.strength,c.dosage_form,c.manufacturer)
   IS DISTINCT FROM ROW(b.brand_name,b.generic_name,b.strength,b.dosage_form,b.manufacturer)`);
  if(drift.rows[0].n)throw Error('BDMEDDATA_IDENTITY_DRIFT');
  await db.query(`CREATE TEMP TABLE bd_existing_identity ON COMMIT DROP AS SELECT DISTINCT ARRAY[${identity('c')}] AS ident
    FROM public.medicine_reference_catalog c WHERE source<>'BDMEDDATA'`);
  await db.query('CREATE UNIQUE INDEX ON bd_existing_identity(ident)');
  await db.query(`CREATE TEMP TABLE bd_repeated_identity ON COMMIT DROP AS
    SELECT ARRAY[${identity('b')}] AS ident FROM bd_batch b GROUP BY 1 HAVING count(*)>1`);
  await db.query('CREATE UNIQUE INDEX ON bd_repeated_identity(ident)');
  await db.query(`CREATE TEMP TABLE bd_decision ON COMMIT DROP AS SELECT b.*,CASE
    WHEN c.id IS NOT NULL THEN 'existing'
    WHEN e.ident IS NOT NULL THEN 'cross_source_hold'
    WHEN d.ident IS NOT NULL THEN 'duplicate_identity_hold'
    ELSE 'insert' END AS decision FROM bd_batch b
    LEFT JOIN public.medicine_reference_catalog c ON c.source='BDMEDDATA' AND c.source_key=b.source_key
    LEFT JOIN bd_existing_identity e ON e.ident=ARRAY[${identity('b')}]
    LEFT JOIN bd_repeated_identity d ON d.ident=ARRAY[${identity('b')}]`);
  const counts=Object.fromEntries((await db.query('SELECT decision,count(*)::int AS n FROM bd_decision GROUP BY decision')).rows.map(r=>[r.decision,r.n]));
  const decisions=(await db.query('SELECT source_key,decision FROM bd_decision ORDER BY source_key')).rows;
  const previewSha=createHash('sha256').update(JSON.stringify(decisions)).digest('hex');
  if(Object.values(counts).reduce((a,b)=>a+b,0)!==input.length)throw Error('BDMEDDATA_RECONCILIATION_FAILED');
  if(!apply){await db.query('ROLLBACK');return {counts,previewSha,applied:false};}
  if(expectedPreview!==previewSha)throw Error('BDMEDDATA_PREVIEW_CHANGED');
  const inserted=await db.query(`INSERT INTO public.medicine_reference_catalog(source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,source_dataset_version,source_dataset_sha256,source_dataset_row)
   SELECT 'BDMEDDATA',${fields} FROM bd_decision WHERE decision='insert'`);
  if(inserted.rowCount!==(counts.insert??0))throw Error('BDMEDDATA_INSERT_COUNT_MISMATCH');

  await db.query('COMMIT');return {counts,previewSha,applied:true};
 }catch(e){await db.query('ROLLBACK');throw e}
}
