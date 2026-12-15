/** REST-09 — full ordered current-manifest PostgreSQL 18 DDL rehearsal.
 * Only runs against a transient --network none Docker container. Never reads
 * DATABASE_URL, host volumes, Docker production networks or live identities.
 * In a checked-out repo: node scripts/rest09-full-pg18-migrations-qa.mjs
 * For a read-only historic checkout and candidate overlay:
 *   node ... <historical-sql-directory> <forward-301-plus-directory> <candidate-manifest.ts>
 */
import {spawnSync} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const historical=resolve(process.argv[2]??join(root,'sql'));
const forward=resolve(process.argv[3]??join(root,'sql'));
const manifestFile=resolve(process.argv[4]??join(root,'src/migration-manifest.ts'));
const name='rest09-full-qa-'+process.pid+'-'+randomUUID().slice(0,6);
let created=false;
function run(args,input,allowError=false){
 const r=spawnSync('docker',args,{input,encoding:'utf8',maxBuffer:64*1024*1024,timeout:115000});
 if(r.error||(!allowError&&r.status!==0)){
  throw Error('Docker/psql '+args.slice(0,3).join(' ')+' failed: '+
    [r.error?.message,r.stderr?.slice(-6000),r.stdout?.slice(-1800)].filter(Boolean).join(' :: '));
 }
 return r;
}
try{
 const source=readFileSync(manifestFile,'utf8');
 const start=source.indexOf('export const MIGRATION_FILES=[');
 const end=source.indexOf('] as const;',start);
 if(start<0||end<0)throw Error('Current manifest declaration missing');
 const body=source.slice(start,end);
 const names=[...body.matchAll(/'([0-9]{3}_[^']+\.sql)'/g)].map(x=>x[1]);
 if(names.length<333||names.at(-1)!=='348_restaurant_prepared_recorded_refund_restricted.sql'||
    new Set(names).size!==names.length)throw Error('Unexpected or incomplete REST09 manifest');
 const pieces=[];
 for(const filename of names){
  const number=Number(filename.slice(0,3));
  const candidate=join(number>=301?forward:historical,filename);
  if(!existsSync(candidate))throw Error('Missing immutable migration source: '+filename);
  const sql=readFileSync(candidate,'utf8');
  if(!sql.trim())throw Error('Empty migration: '+filename);
  const checksum=createHash('sha256').update(sql).digest('hex');
  pieces.push({filename,sql,checksum});
 }
 const originalNames=pieces.map(x=>x.filename);
 const joinInfo=pieces.reduce((n,x)=>n+x.sql.length,0);
 console.log('REST09_FULL_PG18_SOURCE_READY '+JSON.stringify({
  migrations:pieces.length,originalFirst:originalNames[0],
  originalLast:originalNames.at(-1),sqlBytes:joinInfo,
  historical:historical===forward?'exact-current-checkout':'overlay-on-historical-checkout'
 }));
 run(['run','-d','--rm','--network','none','--name',name,
  '-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18-alpine']);
 created=true;
 let stable=0;
 for(let i=0;i<110;i++){
  const r=run(['exec',name,'pg_isready','-U','postgres'],undefined,true);
  stable=r.status===0?stable+1:0;if(stable>=8)break;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,150);
 }
 if(stable<8)throw Error('Disposable PostgreSQL18 never became stable');
 const prefix=`BEGIN;
 SET client_min_messages=warning;
 CREATE ROLE ozzyl_owner NOLOGIN NOSUPERUSER NOBYPASSRLS;
 CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS;
 CREATE TABLE public.schema_migrations(filename text PRIMARY KEY,
 checksum text NOT NULL,applied_at timestamptz DEFAULT now(),baselined boolean DEFAULT false);
 `;
 const scripts=pieces.map(({filename,sql,checksum},i)=>
   `-- REST09 SOURCE ORDER ${i+1} ${filename}
   \\echo REST09_MIGRATION_APPLY ${i+1} ${filename}
   ${sql}
   INSERT INTO public.schema_migrations(filename,checksum) VALUES(
    '${filename.replaceAll("'","''")}','${checksum}');
   `).join('\n');
 const combined=prefix+scripts+'\nCOMMIT;\n';
 const r=run(['exec','-i',name,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1',
     '-U','postgres','-d','postgres'],combined,true);
 if(r.status!==0){
  const lines=r.stderr.split('\n').filter(Boolean);
  throw Error('REST09_FULL_PG18_DDL_FAILED '+JSON.stringify({
   applied:pieces.length,stderrTail:lines.slice(-17).join('\n').slice(-5000)}));
 }
 const check=`SELECT current_setting('server_version_num')::int BETWEEN 180000 AND 189999;
 SELECT count(*)::text FROM public.schema_migrations;
 SELECT count(*)::text FROM pg_class WHERE oid IN (
  'public.restaurant_preparation_batches'::regclass,
  'public.restaurant_preparation_portions'::regclass,
  'public.restaurant_preparation_ingredients'::regclass,
  'public.restaurant_preparation_intents'::regclass,
  'public.restaurant_preparation_dispositions'::regclass,
  'public.restaurant_preparation_journal_links'::regclass,
  'public.restaurant_preparation_waste_commands'::regclass,
  'public.restaurant_prepared_refund_authority'::regclass,
  'public.restaurant_prepared_refund_receipts'::regclass,
  'public.restaurant_prepared_refund_payment_sources'::regclass)
  AND relrowsecurity AND relforcerowsecurity;
 SELECT (SELECT rolcanlogin=false AND rolsuper=false AND rolbypassrls=false
   FROM pg_roles WHERE rolname='ozzyl_restaurant_refund_poster')
   AND NOT has_function_privilege('ozzyl_app',
     'public.g17_post_full_immediate_refund_engine(uuid,uuid)','EXECUTE')
   AND NOT has_table_privilege('ozzyl_app',
     'public.restaurant_prepared_refund_receipts','INSERT')
   AND NOT has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')
   AND NOT has_table_privilege('ozzyl_app',
     'public.restaurant_prepared_refund_authority','UPDATE')
   AND NOT has_table_privilege('ozzyl_app',
     'public.restaurant_prepared_refund_payment_sources','INSERT')
   AND NOT has_table_privilege('ozzyl_restaurant_refund_poster',
     'public.stock_movements','INSERT')
   AND NOT has_table_privilege('ozzyl_restaurant_refund_poster',
     'public.location_stock','UPDATE')
   AND NOT has_table_privilege('ozzyl_restaurant_refund_poster',
     'public.cogs_stock_events','INSERT')
   AND has_function_privilege('ozzyl_restaurant_refund_poster',
     'public.g17_post_full_immediate_refund_engine(uuid,uuid)','EXECUTE')
   AND has_function_privilege('ozzyl_app',
     'public.restaurant_record_full_prepared_refund(uuid,uuid,uuid,text,text,bigint,text,text,text)','EXECUTE')
     AS restricted;`;
 const q=run(['exec','-i',name,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1',
     '-U','postgres','-d','postgres'],check);
 const results=q.stdout.trim().split(/\s+/);
 if(results[0]!=='t'||Number(results[1])!==pieces.length||results[2]!=='10'||results[3]!=='t')
  throw Error('REST09_FULL_PG18_LEDGER_INVALID '+JSON.stringify(results));
 console.log('REST09_FULL_PG18_MIGRATIONS_PASS '+JSON.stringify({
  applied:pieces.length,recorded:Number(results[1]),tenantForcedRlsTables:Number(results[2]),
  restrictedRefundPrivileges:results[3]==='t'
 }));
 // Optional isolated QA scenario: run *only after* full migration has
 // committed in this disposable networkless container. Never Production.
 if(process.argv[5]){
  const scenario=readFileSync(resolve(process.argv[5]),'utf8');
  if(!scenario.trim())throw Error('Empty verification scenario');
  const tested=run(['exec','-i',name,'psql','-X','-q','-A','-t','-v','ON_ERROR_STOP=1',
    '-U','postgres','-d','postgres'],scenario,true);
  if(tested.status!==0){
   throw Error('REST09_FULL_PG18_SCENARIO_FAILED '+JSON.stringify({
    error:tested.error?.message??null,
    stderr:tested.stderr?.slice(-6500),
    lastOutput:tested.stdout?.slice(-3500)
   }));
  }
  console.log('REST09_FULL_PG18_SCENARIO_PASS '+tested.stdout.slice(-12000));
 }
}catch(error){console.error('REST09_FULL_PG18_MIGRATIONS_FAIL '+String(error));process.exitCode=1;}
finally{if(created)run(['rm','-f',name],undefined,true);}
