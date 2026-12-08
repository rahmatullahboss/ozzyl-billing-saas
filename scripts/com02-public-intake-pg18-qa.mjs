/** COM02 disposable PostgreSQL 18 restricted public-inquiry receipt QA. */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as pause} from 'node:timers/promises';
import pg from 'pg';
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import {ZodError} from 'zod';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)
 throw Error('ISOLATED_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','DEALER_DATABASE_URL','DEALER_PUBLIC_INTAKE_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_TARGET_FORBIDDEN_'+k);
const container='com02-inquiry-'+randomBytes(5).toString('hex');
const name='inquiryqa',passwd=randomBytes(24).toString('hex');
const appPass=randomBytes(24).toString('hex'),ingressPass=randomBytes(24).toString('hex');
const run=args=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000,maxBuffer:2e6}).trim();
let started=false,admin;
try{
 run(['run','--rm','-d','--pull=never','--name',container,'--publish','127.0.0.1::5432',
 '-e','POSTGRES_DB='+name,'-e','POSTGRES_PASSWORD='+passwd,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(run(['port',container,'5432/tcp']))?.[1];assert.ok(port);
 const root='postgres://postgres:'+passwd+'@127.0.0.1:'+port+'/'+name;
 for(let i=0;i<80;i++){
  const c=new pg.Client({connectionString:root,connectionTimeoutMillis:900});
  try{await c.connect();admin=c;break;}catch{await c.end().catch(()=>{});await pause(200);}
 }
 assert.ok(admin,'ISOLATED_POSTGRES_START_FAILURE');
 assert.equal((await admin.query("SELECT to_regclass('public.schema_migrations') AS existing")).rows[0].existing,null);
 await admin.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{
  NODE_ENV:'test',DATABASE_OWNER_URL:root,
  DATABASE_URL:'postgres://ozzyl_app:'+appPass+'@127.0.0.1:'+port+'/'+name,
  DATABASE_APP_PASSWORD:appPass,
  DEALER_PUBLIC_INTAKE_DATABASE_URL:'postgres://com02_inquiry_login:'+ingressPass+'@127.0.0.1:'+port+'/'+name
 });
 const {migrate}=await import('../src/migrate.ts');
 const {MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 assert.equal(MIGRATION_FILES.at(-1),'284_dealer_public_inquiry_restricted_ingress.sql');
 await migrate();
 const previous=(await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 assert.equal(previous.length,MIGRATION_FILES.length);
 await migrate();
 assert.deepEqual((await admin.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,previous);
 console.log('COM02_PUBLIC_INQUIRY_PG18_CANONICAL_APPLY_REPLAY_PASS',previous.length);
 const checks=(await admin.query(`
 SELECT
   has_function_privilege('ozzyl_app','public.dealer_public_submit_inquiry(character,character,character,character,text,text,text,text,text,text,text,boolean,integer)','EXECUTE') app,
   has_function_privilege('ozzyl_dealer_platform','public.dealer_public_submit_inquiry(character,character,character,character,text,text,text,text,text,text,text,boolean,integer)','EXECUTE') dealer,
   has_function_privilege('ozzyl_dealer_public_ingress','public.dealer_public_submit_inquiry(character,character,character,character,text,text,text,text,text,text,text,boolean,integer)','EXECUTE') ingress,
   has_table_privilege('ozzyl_dealer_public_ingress','public.dealer_applications','SELECT') rawread,
   has_table_privilege('ozzyl_dealer_public_ingress','public.dealer_applications','INSERT') rawwrite
 `)).rows[0];
 assert.deepEqual(checks,{app:false,dealer:false,ingress:true,rawread:false,rawwrite:false});
 await admin.query("CREATE ROLE com02_inquiry_login LOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD '"+ingressPass+"'");
 await admin.query('GRANT ozzyl_dealer_public_ingress TO com02_inquiry_login WITH INHERIT TRUE');
 const {applicationInput}=await import('../src/dealer/dealer-schema.ts');
 const {dealerIntakeReady}=await import('../src/dealer/dealer-service.ts');
 const {registerDealerRoutes}=await import('../src/dealer/dealer-routes.ts');
 const {closePublicInquiryPool}=await import('../src/dealer/public-ingress-db.ts');
 const flags={
  publicEnabled:true,applicationEnabled:true,privacyLegalApproved:true,
  abuseControlsVerified:true,approvedPrivacyVersion:'dealer-inquiry-v1-2026-11-07',
  fingerprintSecret:randomBytes(48).toString('hex'),applicationRetentionDays:7
 };
 assert.equal(dealerIntakeReady(flags),true);
 const app=Fastify({logger:false});
 app.setErrorHandler((error,_request,reply)=>{
  if(error instanceof ZodError)return reply.code(422).send({code:'INVALID_INPUT'});
  return reply.code(error.statusCode??500).send({code:'REQUEST_FAILED'});
 });
 await app.register(rateLimit,{global:false});
 registerDealerRoutes(app,flags);
 const base={
  name:'Synthetic Applicant',phone:'01712345678',preferredArea:'Synthetic QA',
  privacyConsent:{accepted:true,version:'dealer-inquiry-v1-2026-11-07'},
  marketingConsent:false,requestKey:'com02_testing_request_key_A'
 };
 try{
  const program=await app.inject({method:'GET',url:'/api/public/dealer-program'});
  assert.equal(program.statusCode,200);assert.equal(program.json().applicationEnabled,true);
  const first=await app.inject({method:'POST',url:'/api/public/dealer-applications',payload:base});
  assert.equal(first.statusCode,202,first.body);
  assert.equal(first.json().received,true);
  const second=await app.inject({method:'POST',url:'/api/public/dealer-applications',payload:base});
  assert.equal(second.statusCode,202,second.body);
  assert.equal(second.json().requestId,first.json().requestId);
  const conflict=await app.inject({method:'POST',url:'/api/public/dealer-applications',payload:{...base,name:'Different Applicant'}});
  assert.equal(conflict.statusCode,409,conflict.body);
  const invalid=await app.inject({method:'POST',url:'/api/public/dealer-applications',
   payload:{...base,requestKey:'com02_different_key_X',bankAccount:'PRIVATE'}});
  assert.equal(invalid.statusCode,422,invalid.body);
  console.log('COM02_PUBLIC_INQUIRY_FASTIFY_202_REPLAY_CONFLICT_REJECT_PASS');
 }finally{await app.close();}
 // Dedicated writer uses PG atomic rate limits independently of local HTTP limiter.
 const {submitPublicDealerInquiry}=await import('../src/dealer/public-ingress-db.ts');
 const input1=applicationInput.parse({...base,requestKey:'com02_new_request_limit_B'});
 const sameContact=await submitPublicDealerInquiry(input1,'127.0.0.1',flags.fingerprintSecret,7);
 assert.equal(sameContact.received,true);
 const thirdSamePhone=applicationInput.parse({...base,requestKey:'com02_same_phone_limit_X'});
 await assert.rejects(submitPublicDealerInquiry(thirdSamePhone,'127.0.0.1',flags.fingerprintSecret,7),
   e=>e?.code==='DEALER_PUBLIC_RATE_LIMITED');
 const input2=applicationInput.parse({...base,phone:'01812345678',requestKey:'com02_new_request_limit_C'});
 const distinct=await submitPublicDealerInquiry(input2,'127.0.0.1',flags.fingerprintSecret,7);
 assert.equal(distinct.received,true);
 const input3=applicationInput.parse({...base,phone:'01912345678',requestKey:'com02_new_request_limit_D'});
 const distinct2=await submitPublicDealerInquiry(input3,'127.0.0.1',flags.fingerprintSecret,7);
 assert.equal(distinct2.received,true);
 const input4=applicationInput.parse({...base,phone:'01612345678',requestKey:'com02_new_request_limit_E'});
 await assert.rejects(submitPublicDealerInquiry(input4,'127.0.0.1',flags.fingerprintSecret,7),
   e=>e?.code==='DEALER_PUBLIC_RATE_LIMITED');
 const states=(await admin.query("SELECT (SELECT count(*)::int FROM dealer_applications) applications,(SELECT count(*)::int FROM dealer_application_receipts) receipts,(SELECT count(*)::int FROM dealers) dealers,(SELECT count(*)::int FROM saas_manual_collection_receipts) money")).rows[0];
 assert.deepEqual(states,{applications:3,receipts:4,dealers:0,money:0});
 assert.equal((await admin.query("SELECT bool_and(purge_after>now() AND purge_after<now()+interval '8 days') valid FROM dealer_applications")).rows[0].valid,true);
 const {purgeExpiredDealerRateBuckets}=await import('../src/dealer/dealer-privacy.ts');
 await admin.query(`
   INSERT INTO dealer_public_inquiry_rate_buckets(fingerprint,period_start,attempts,expires_at)
   VALUES(repeat('a',64),clock_timestamp()-interval '3 days',1,clock_timestamp()-interval '1 day')`);
 const purgeApproval={
  approvedPolicyVersion:'dealer-inquiry-v1-2026-11-07',
  approvalReference:'synthetic-qa-approved-rate-bucket-purge',
  expectedOperatorRole:'postgres',maxRows:10
 };
 const purged=await purgeExpiredDealerRateBuckets(admin,purgeApproval);
 assert.equal(purged.deletedCount,1);
 assert.equal((await admin.query(
  "SELECT count(*)::integer n FROM dealer_public_inquiry_rate_buckets WHERE expires_at<clock_timestamp()")).rows[0].n,0);
 await assert.rejects(purgeExpiredDealerRateBuckets(admin,{...purgeApproval,expectedOperatorRole:'ozzyl_app'}),
  e=>e?.code==='PURGE_NOT_APPROVED');
 console.log('COM02_PUBLIC_INQUIRY_EXPIRED_BUCKET_OPERATOR_PURGE_PASS');
 await closePublicInquiryPool();
 console.log('COM02_PUBLIC_INQUIRY_PG_RATE_NO_MONEY_RESTRICTED_LOGIN_PASS');
}finally{await admin?.end().catch(()=>{});if(started)run(['rm','-f',container]);}
