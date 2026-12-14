/** GL04L: verify restored financial evidence without exposing document bytes,
 * merchant IDs, notes or hashes. Runs only in the existing isolated restore. */
export const OPENING_RESTORE_MARKER='GL04_OPENING_RESTORE_V1 ';
const tables=[
 ['gl_opening_document_fingerprints','259_gl_opening_external_document_fingerprint_only.sql','gl_opening_document_immutable','gl_opening_document_no_truncate'],
 ['gl_opening_document_custody','265_gl_opening_document_custody.sql','gl_opening_custody_immutable','gl_opening_custody_no_truncate'],
 ['gl_opening_owner_source_assertions','268_gl_owner_source_amount_attestation_only.sql','gl_opening_owner_source_immutable','gl_opening_owner_source_no_truncate']
];
const values=tables.map(row=>'('+row.map(v=>"'"+v+"'").join(',')+')').join(',');
const schemaSql=`WITH expected(tbl,migration,row_trigger,truncate_trigger) AS (VALUES ${values}),
 catalog AS (SELECT e.*,c.oid,c.relrowsecurity,c.relforcerowsecurity,c.relacl,c.relowner,
 EXISTS(SELECT 1 FROM public.schema_migrations m WHERE m.filename=e.migration) AS installed
 FROM expected e LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||e.tbl))
 SELECT jsonb_agg(jsonb_build_object('table',tbl,'installed',installed,'present',oid IS NOT NULL,
 'private',CASE WHEN oid IS NULL THEN false ELSE
 relrowsecurity AND relforcerowsecurity
 AND NOT has_table_privilege('ozzyl_app',oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
 AND NOT has_any_column_privilege('ozzyl_app',oid,'SELECT,INSERT,UPDATE,REFERENCES')
 AND NOT EXISTS(SELECT 1 FROM aclexplode(coalesce(relacl,acldefault('r',relowner))) x WHERE x.grantee=0)
 AND NOT EXISTS(SELECT 1 FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) x WHERE a.attrelid=catalog.oid AND x.grantee=0)
 AND EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid=catalog.oid AND t.tgname=row_trigger
 AND t.tgfoid=to_regprocedure('public.g17_opening_document_immutable()') AND t.tgtype=27 AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal)
 AND EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid=catalog.oid AND t.tgname=truncate_trigger
 AND t.tgfoid=to_regprocedure('public.g17_opening_document_immutable()') AND t.tgtype=34 AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal)
 END))::text FROM catalog`;
const custodySql=`SELECT jsonb_build_object('originals',count(*)::text,'verified',count(*) FILTER(WHERE
 f.id IS NOT NULL AND c.sha256=f.document_sha256 AND c.byte_size=f.byte_size AND c.mime_type=f.mime_type
 AND octet_length(c.body)=f.byte_size AND encode(sha256(c.body),'hex')=f.document_sha256)::text)::text
 FROM public.gl_opening_document_custody c LEFT JOIN public.gl_opening_document_fingerprints f ON f.shop_id=c.shop_id AND f.id=c.id`;
const decisionsSql=`SELECT jsonb_build_object('decisions',count(*)::text,'verified',count(*) FILTER(WHERE
 f.id IS NOT NULL AND c.id IS NOT NULL AND a.draft_revision=f.draft_revision AND a.opening_date=f.opening_date
 AND a.fiscal_revision=f.fiscal_revision AND a.line_index=f.line_index AND a.line_snapshot=f.line_snapshot
 AND a.amount_minor::text=a.line_snapshot->>'amountMinor' AND a.source_cutoff_date=a.opening_date-1
 AND a.decision IN ('OWNER_CONFIRMED','OWNER_WITHDRAWN'))::text,
 'confirmed',count(*) FILTER(WHERE a.decision='OWNER_CONFIRMED')::text,
 'withdrawn',count(*) FILTER(WHERE a.decision='OWNER_WITHDRAWN')::text)::text
 FROM public.gl_opening_owner_source_assertions a LEFT JOIN public.gl_opening_document_fingerprints f
 ON f.shop_id=a.shop_id AND f.id=a.document_id LEFT JOIN public.gl_opening_document_custody c ON c.shop_id=a.shop_id AND c.id=a.document_id`;
const count=v=>{if(typeof v!=='string'||!/^\d{1,19}$/.test(v)||BigInt(v)>9223372036854775807n)throw Error('GL04_RESTORE_COUNT_INVALID');return BigInt(v)};
export function validateOpeningRestoreProof(p){
 if(!p||Object.keys(p).sort().join(',')!=='assertions,confirmed,fingerprints,originals,status,withdrawn')throw Error('GL04_RESTORE_PROOF_INVALID');
 const [f,o,a,c,w]=[p.fingerprints,p.originals,p.assertions,p.confirmed,p.withdrawn].map(count);
 if(o>f||a!==c+w||(a>0n&&o===0n))throw Error('GL04_RESTORE_PROOF_INCONSISTENT');
 const expected=o>0n?'STORED_ORIGINALS_VERIFIED':f>0n?'FINGERPRINTS_ONLY':p.status==='LEGACY_ABSENT'?'LEGACY_ABSENT':'EMPTY';
 if(p.status!==expected)throw Error('GL04_RESTORE_PROOF_STATUS_INVALID');
 return p;
}
export function readOpeningRestoreProof(output){
 const lines=output.split(/\r?\n/).filter(l=>l.startsWith(OPENING_RESTORE_MARKER));
 if(lines.length!==1)throw Error('GL04_RESTORE_PROOF_MISSING_OR_DUPLICATE');
 return validateOpeningRestoreProof(JSON.parse(lines[0].slice(OPENING_RESTORE_MARKER.length)));
}
export function verifyOpeningRestore(query){
 const schema=JSON.parse(query(schemaSql));
 if(!Array.isArray(schema)||schema.length!==tables.length)throw Error('GL04_RESTORE_SCHEMA_INVALID');
 let prior=true;const seen=new Set();
 for(const [name] of tables){
  const r=schema.find(x=>x.table===name);
  if(!r||seen.has(name)||typeof r.present!=='boolean'||typeof r.installed!=='boolean'||r.present!==r.installed||
    (r.present&&(!prior||r.private!==true)))throw Error('GL04_RESTORE_SCHEMA_OR_ACL_INVALID');
  seen.add(name);prior=r.present;
 }
 const present=name=>schema.some(x=>x.table===name&&x.present===true);
 const fingerprints=present(tables[0][0])?query('SELECT count(*)::text FROM public.gl_opening_document_fingerprints'):'0';
 const c=present(tables[1][0])?JSON.parse(query(custodySql)):{originals:'0',verified:'0'};
 const a=present(tables[2][0])?JSON.parse(query(decisionsSql)):{decisions:'0',verified:'0',confirmed:'0',withdrawn:'0'};
 if(count(c.originals)!==count(c.verified))throw Error('GL04_RESTORE_DOCUMENT_HASH_OR_REFERENCE_MISMATCH');
 if(count(a.decisions)!==count(a.verified))throw Error('GL04_RESTORE_OWNER_ASSERTION_MISMATCH');
 return validateOpeningRestoreProof({status:!present(tables[0][0])?'LEGACY_ABSENT':count(c.originals)>0n?'STORED_ORIGINALS_VERIFIED':count(fingerprints)>0n?'FINGERPRINTS_ONLY':'EMPTY',fingerprints,originals:c.originals,assertions:a.decisions,confirmed:a.confirmed,withdrawn:a.withdrawn});
}
