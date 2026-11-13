/** Independent, one-shot, local PostgreSQL 18 warranty fixture integration.
 * Refuses production, remote or pre-existing QA databases; no customer data.
 * Fixture psql comments/directives are stripped only if explicitly allowlisted.
 */
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {Client} from 'pg';
import {config} from '../src/config.js';

const dbName='ozzyl_warranty_qa';
const sourceOwner=new URL(config.ownerUrl),sourceApp=new URL(config.databaseUrl);
if(config.production||process.env.NODE_ENV==='production'||
  sourceOwner.hostname!=='127.0.0.1'||sourceOwner.port!=='55492'||
  sourceApp.hostname!=='127.0.0.1'||sourceApp.port!=='55492'||
  sourceOwner.username!=='ozzyl_owner'||sourceApp.username!=='ozzyl_app'||
  sourceOwner.pathname!=='/ozzyl_billing'||sourceApp.pathname!=='/ozzyl_billing')
  throw Error('WARRANTY_QA_LOCAL_ONLY_GUARD');

const adminUrl=new URL(sourceOwner);adminUrl.pathname='/postgres';
const isolatedOwner=new URL(sourceOwner);isolatedOwner.pathname='/'+dbName;
const isolatedApp=new URL(sourceApp);isolatedApp.pathname='/'+dbName;
const admin=new Client({connectionString:adminUrl.toString()});
let created=false,fixtureDb:Client|null=null;
let httpApp:{inject:(options:any)=>Promise<any>;close:()=>Promise<void>}|null=null;
let qaPool:{end:()=>Promise<void>}|null=null;
try{
  await admin.connect();
  const existing=await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[dbName]);
  if(existing.rowCount)throw Error('WARRANTY_QA_REFUSE_EXISTING_DATABASE');
  await admin.query('CREATE DATABASE "'+dbName+'"');
  created=true;
  config.ownerUrl=isolatedOwner.toString();config.databaseUrl=isolatedApp.toString();
  const {migrate}=await import('../src/migrate.js');
  await migrate();
  fixtureDb=new Client({connectionString:isolatedOwner.toString()});
  await fixtureDb.connect();
  for(const filename of ['warranty-pg18-coverage-qa.sql',
    'warranty-pg18-claim-security-qa.sql','warranty-pg18-event-atomicity-qa.sql']){
    const source=await readFile(new URL('../tests/fixtures/'+filename,import.meta.url),'utf8');
    const sql=source.split(/\r?\n/).map(line=>{
      if(!/^\s*\\/.test(line))return line;
      if(!/^\s*\\(?:set|echo)\b/.test(line))
        throw Error('UNRECOGNIZED_PSQL_DIRECTIVE');
      return '';
    }).join('\n');
    await fixtureDb.query(sql);
    process.stdout.write('WARRANTY_PG18_FIXTURE_PASS '+filename+'\n');
  }
  const {cookieName,sessionTokenHash}=await import('../src/auth.js');
  const {buildApp}=await import('../src/app.js');
  const {pool}=await import('../src/db.js');
  qaPool=pool;
  const userIds=[
    '10000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000003',
    '10000000-0000-4000-8000-000000000002'
  ];
  const tokens=userIds.map(()=>randomUUID()+randomUUID());
  for(let i=0;i<userIds.length;i++)
    await fixtureDb.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
      [sessionTokenHash(tokens[i]),userIds[i]]);
  httpApp=await buildApp();
  const shopId='20000000-0000-4000-8000-000000000001';
  const path='/api/shops/'+shopId+'/warranty';
  const invoke=(method:string,url:string,role:number|null,body?:unknown)=>httpApp!.inject({
    method,url,headers:{...(role===null?{}:{cookie:cookieName+'='+tokens[role]}),
      'x-ozzyl-client':'1'},...(body===undefined?{}:{payload:body})});
  for(const [role,expected] of [[null,403],[1,403],[2,403],[0,200]] as const){
    const response=await invoke('GET',path+'/policies?search=',role);
    if(response.statusCode!==expected)throw Error('WARRANTY_HTTP_POLICY_ROLE_DENIED_FAIL '+response.statusCode);
  }
  const coverage=await fixtureDb.query("SELECT id FROM warranty_coverages WHERE invoice_line_id='50000000-0000-4000-8000-000000000001'");
  if(coverage.rowCount!==1)throw Error('WARRANTY_HTTP_MISSING_FIXTURE_COVERAGE');
  const body={coverageId:coverage.rows[0].id,serialNumber:'HTTP-TEST-001',
    complaint:'Synthetic claim for local authorization QA only'};
  const denied=await invoke('POST',path+'/claims',1,body);
  if(denied.statusCode!==403)throw Error('WARRANTY_HTTP_CASHIER_WRITE_DENIAL_FAIL');
  const opened=await invoke('POST',path+'/claims',0,body);
  if(opened.statusCode!==201)throw Error('WARRANTY_HTTP_OWNER_OPEN_FAIL '+opened.statusCode);
  const duplicate=await invoke('POST',path+'/claims',0,body);
  if(duplicate.statusCode!==409)throw Error('WARRANTY_HTTP_DUPLICATE_CLAIM_FAIL');
  const claimId=opened.json().id;
  const transition=await invoke('POST',path+'/claims/'+claimId+'/status',0,
    {status:'IN_REPAIR',note:'Synthetic service record received'});
  if(transition.statusCode!==200)throw Error('WARRANTY_HTTP_TRANSITION_FAIL '+transition.statusCode);
  const events=await invoke('GET',path+'/claims/'+claimId+'/events',0);
  if(events.statusCode!==200||events.json().events.length!==2)
    throw Error('WARRANTY_HTTP_IMMUTABLE_EVENT_READBACK_FAIL');
  process.stdout.write('WARRANTY_HTTP_OWNER_CASHIER_FOREIGN_RLS_AND_EVENT_PASS\n');
  process.stdout.write('WARRANTY_PG18_63_MIGRATION_AND_RLS_PASS\n');
}finally{
  await httpApp?.close().catch(()=>undefined);
  await qaPool?.end().catch(()=>undefined);
  await fixtureDb?.end().catch(()=>undefined);
  if(created)await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)').catch(error=>{
    process.exitCode=1;
    process.stderr.write('WARRANTY_QA_CLEANUP_FAIL '+String(error)+'\n');
  });
  await admin.end().catch(()=>undefined);
}
