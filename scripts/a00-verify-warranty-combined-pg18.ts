/** Independent, one-shot, local PostgreSQL 18 warranty fixture integration.
 * Refuses production, remote or pre-existing QA databases; no customer data.
 * Fixture psql comments/directives are stripped only if explicitly allowlisted.
 */
import {readFile} from 'node:fs/promises';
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
  process.stdout.write('WARRANTY_PG18_63_MIGRATION_AND_RLS_PASS\n');
}finally{
  await fixtureDb?.end().catch(()=>undefined);
  if(created)await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)').catch(error=>{
    process.exitCode=1;
    process.stderr.write('WARRANTY_QA_CLEANUP_FAIL '+String(error)+'\n');
  });
  await admin.end().catch(()=>undefined);
}
