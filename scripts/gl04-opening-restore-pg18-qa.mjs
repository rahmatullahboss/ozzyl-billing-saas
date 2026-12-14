/** Disposable encrypted archive recovery with actual migrations and synthetic GL04 evidence. */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash,createCipheriv} from 'node:crypto';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
import {verifyOpeningRestore,readOpeningRestoreProof} from './gl04-opening-restore-proof.mjs';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','BILLING_BACKUP_KEY_B64','PILOT_BACKUP_KEY_B64'])if(process.env[k])throw Error('EXTERNAL_DATABASE_OR_KEY_FORBIDDEN');
const tag='gl04-opening-qa-'+randomBytes(5).toString('hex'),db='ozzyl_billing',pass=randomBytes(24).toString('hex'),appPass=randomBytes(24).toString('hex');
const dir=mkdtempSync(join(tmpdir(),'gl04-opening-recovery-'));let started=false,client;
const docker=(args,opts={})=>execFileSync('docker',args,{timeout:60000,encoding:'utf8',maxBuffer:8*1024*1024,...opts});
const q=sql=>docker(['exec',tag,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d',db,'-c',sql]).trim();
const proof=()=>verifyOpeningRestore(q);
try{
 docker(['run','--rm','-d','--pull=never','--name',tag,'--publish','127.0.0.1::5432','-e','POSTGRES_DB='+db,'-e','POSTGRES_USER=ozzyl_owner','-e','POSTGRES_PASSWORD='+pass,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(docker(['port',tag,'5432/tcp']).trim())?.[1];assert.ok(port);
 const ownerUrl='postgres://ozzyl_owner:'+pass+'@127.0.0.1:'+port+'/'+db;
 for(let i=0;i<90;i++){const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1000});try{await c.connect();client=c;break;}catch{await c.end().catch(()=>{});await sleep(200);}}
 assert.ok(client);Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,DATABASE_URL:'postgres://ozzyl_app:'+appPass+'@127.0.0.1:'+port+'/'+db,DATABASE_APP_PASSWORD:appPass,DATABASE_APP_POOL_MAX:'2'});
 const {migrate}=await import('../src/migrate.ts');await migrate();
 assert.equal(proof().status,'EMPTY');
 const user=randomUUID(),shop=randomUUID(),doc=randomUUID(),refOnly=randomUUID(),body=Buffer.from('%PDF-1.7 synthetic GL04 archive test'),digest=createHash('sha256').update(body).digest('hex'),line={amountMinor:'12345',source:'BANK',accountId:randomUUID(),accountRevision:'1',side:'DEBIT',evidenceRef:'Synthetic only'};
 await client.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,'gl04@example.test','Synthetic','x',now())",[user]);
 await client.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,'gl04-qa','Synthetic',$2,now()+interval '1 day')",[shop,user]);
 const add=async(id)=>client.query(`INSERT INTO public.gl_opening_document_fingerprints(shop_id,id,draft_revision,opening_date,fiscal_revision,line_index,line_snapshot,document_sha256,byte_size,mime_type,recorded_by) VALUES($1,$2,1,'2026-12-01',1,0,$3,$4,$5,'application/pdf',$6)`,[shop,id,JSON.stringify(line),digest,body.length,user]);
 await add(doc);await add(refOnly);assert.equal(proof().status,'FINGERPRINTS_ONLY');
 await client.query("INSERT INTO public.gl_opening_document_custody(shop_id,id,body,sha256,byte_size,mime_type,stored_by) VALUES($1,$2,$3,$4,$5,'application/pdf',$6)",[shop,doc,body,digest,body.length,user]);
 for(const decision of ['OWNER_CONFIRMED','OWNER_WITHDRAWN'])await client.query(`INSERT INTO public.gl_opening_owner_source_assertions(shop_id,id,draft_revision,opening_date,fiscal_revision,line_index,line_snapshot,document_id,amount_minor,source_cutoff_date,decision,note,recorded_by) VALUES($1,$2,1,'2026-12-01',1,0,$3,$4,12345,'2026-11-30',$5,'Synthetic recovery fixture',$6)`,[shop,randomUUID(),JSON.stringify(line),doc,decision,user]);
 const expected={status:'STORED_ORIGINALS_VERIFIED',fingerprints:'2',originals:'1',assertions:'2',confirmed:'1',withdrawn:'1'};assert.deepEqual(proof(),expected);
 // Each negative test changes ONLY disposable QA data/ACL; restore after the rejection.
 q("GRANT SELECT(body) ON public.gl_opening_document_custody TO ozzyl_app");assert.throws(proof,/SCHEMA_OR_ACL_INVALID/);q("REVOKE SELECT(body) ON public.gl_opening_document_custody FROM ozzyl_app");
 q("ALTER TABLE public.gl_opening_document_custody DISABLE TRIGGER gl_opening_custody_immutable");assert.throws(proof,/SCHEMA_OR_ACL_INVALID/);q("ALTER TABLE public.gl_opening_document_custody ENABLE TRIGGER gl_opening_custody_immutable");
 q("ALTER TABLE public.gl_opening_document_custody NO FORCE ROW LEVEL SECURITY");assert.throws(proof,/SCHEMA_OR_ACL_INVALID/);q("ALTER TABLE public.gl_opening_document_custody FORCE ROW LEVEL SECURITY");
 q("ALTER TABLE public.gl_opening_document_custody DISABLE TRIGGER gl_opening_custody_immutable");q("UPDATE public.gl_opening_document_custody SET mime_type='image/png'");q("ALTER TABLE public.gl_opening_document_custody ENABLE TRIGGER gl_opening_custody_immutable");assert.throws(proof,/DOCUMENT_HASH_OR_REFERENCE_MISMATCH/);
 q("ALTER TABLE public.gl_opening_document_custody DISABLE TRIGGER gl_opening_custody_immutable");q("UPDATE public.gl_opening_document_custody SET mime_type='application/pdf'");q("ALTER TABLE public.gl_opening_document_custody ENABLE TRIGGER gl_opening_custody_immutable");
 q("ALTER TABLE public.gl_opening_owner_source_assertions DISABLE TRIGGER gl_opening_owner_source_immutable");q("UPDATE public.gl_opening_owner_source_assertions SET amount_minor=12346");q("ALTER TABLE public.gl_opening_owner_source_assertions ENABLE TRIGGER gl_opening_owner_source_immutable");assert.throws(proof,/OWNER_ASSERTION_MISMATCH/);
 q("ALTER TABLE public.gl_opening_owner_source_assertions DISABLE TRIGGER gl_opening_owner_source_immutable");q("UPDATE public.gl_opening_owner_source_assertions SET amount_minor=12345");q("ALTER TABLE public.gl_opening_owner_source_assertions ENABLE TRIGGER gl_opening_owner_source_immutable");assert.deepEqual(proof(),expected);
 const raw=docker(['exec',tag,'pg_dump','-Fc','--no-owner','-U','ozzyl_owner','-d',db],{encoding:'buffer',maxBuffer:64*1024*1024});
 const key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv),file=join(dir,'synthetic.pgc.gcm');
 writeFileSync(file,Buffer.concat([Buffer.from('OZZYLB1!'),iv,cipher.update(raw),cipher.final(),cipher.getAuthTag()]),{mode:0o600});
 const r=spawnSync(process.execPath,['scripts/pilot-restore-check.mjs',file],{env:{...process.env,BILLING_BACKUP_KEY_B64:key.toString('base64')},encoding:'utf8',timeout:100000,maxBuffer:2*1024*1024});
 assert.equal(r.status,0,r.stderr?.slice(0,2000));assert.match(r.stdout,/RESTORE PASS/);assert.deepEqual(readOpeningRestoreProof(r.stdout),expected);
 console.log(JSON.stringify({status:'GL04_ENCRYPTED_ARCHIVE_PG18_RESTORE_PASS',...expected,negativeAclRlsTriggerReferenceAssertion:5,productionChanged:false}));
}finally{await client?.end().catch(()=>{});if(started)try{docker(['rm','-f',tag]);}catch{}rmSync(dir,{recursive:true,force:true});}
