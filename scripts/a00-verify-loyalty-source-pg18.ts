/** A00 synthetic PG18 Loyalty review — source-only SQL candidate, NEVER prod.
 * Requires brand-new Docker postgres at 127.0.0.1:55680, database
 * ozzyl_agent09l_a00qa and explicit opt-in. Rejects non-empty database.
 */
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
if(process.env.A00_G11L_PG18_QA!=='YES'||process.env.NODE_ENV!=='test')
  throw Error('A00_G11L_EXPLICIT_TEST_ONLY_GUARD');
const connection='postgres://ozzyl_owner@127.0.0.1:55680/ozzyl_agent09l_a00qa';
const client=new pg.Client({connectionString:connection,connectionTimeoutMillis:3000});
try{
  await client.connect();
  const version=await client.query('SHOW server_version_num');
  if(Number(version.rows[0].server_version_num)<180000||
    Number(version.rows[0].server_version_num)>=190000)
    throw Error('A00_G11L_REQUIRES_PG18');
  const prior=await client.query("SELECT count(*)::int AS n FROM pg_class WHERE relkind='r' AND relname NOT LIKE 'pg_%' AND relnamespace='public'::regnamespace");
  if(prior.rows[0].n!==0)throw Error('A00_G11L_REQUIRE_EMPTY_DISPOSABLE_DATABASE');
  await client.query('CREATE ROLE ozzyl_app LOGIN INHERIT NOSUPERUSER NOBYPASSRLS');
  for(const file of MIGRATION_FILES){
    const sql=await readFile(new URL('../sql/'+file,import.meta.url),'utf8');
    try{await client.query(sql);}catch(error){throw Error('A00_G11L_CANONICAL_'+file+': '+String(error));}
  }
  for(const file of [
    '../sql/candidates/agent09l_rewards_unreserved.sql',
    '../sql/candidates/agent09l_pricing_unreserved.sql',
    '../tests/fixtures/g11-loyalty-pg18-qa.sql'
  ]){
    const sql=await readFile(new URL(file,import.meta.url),'utf8');
    try{await client.query(sql);}catch(error){throw Error('A00_G11L_CANDIDATE_'+file+': '+String(error));}
  }
  process.stdout.write('A00_LOYALTY_PG18_65_CANONICAL_PLUS_2_UNREGISTERED_CANDIDATES_FIXTURE_PASS\n');
}finally{await client.end().catch(()=>undefined);}
