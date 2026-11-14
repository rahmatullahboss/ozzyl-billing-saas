/**
 * Smart Pack production migration preflight. READ-ONLY: no migrations, credentials,
 * backups, cron, container changes, or app restarts. Uses canonical Docker label,
 * transaction READ ONLY and immutable source SHA-256 comparison.
 *
 * Run from an isolated, reviewed source checkout:
 *   node --import tsx scripts/smart-pack-production-ledger-readonly.mjs
 */
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
import {assessSmartPackLedger} from './smart-pack-ledger-policy.mjs';

const container='ozzyl-billing-postgres-1';
const execute=(args)=>{
  const result=spawnSync('docker',args,{encoding:'utf8',timeout:25000,maxBuffer:512*1024});
  if(result.error||result.status!==0)throw Error('CANONICAL_DOCKER_READONLY_UNAVAILABLE');
  return result.stdout.trim();
};
let output;
try{
  if((process.env.BILLING_COMPOSE_PROJECT??'ozzyl-billing')!=='ozzyl-billing')
    throw Error('WRONG_COMPOSE_PROJECT');
  const project=execute(['inspect','-f',
    '{{ index .Config.Labels "com.docker.compose.project" }}',container]);
  if(project!=='ozzyl-billing')throw Error('UNEXPECTED_DATABASE_CONTAINER');
  const sql=`BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
  SELECT 'PROD_DB_GUARD|'||current_database()||'|'||current_user;
  SELECT 'PROD_LEDGER|'||filename||'|'||checksum
    FROM schema_migrations ORDER BY filename;
  ROLLBACK;`;
  const raw=execute(['exec',container,'psql','-X','-A','-t','-U','ozzyl_owner',
    '-d','ozzyl_billing','-v','ON_ERROR_STOP=1','-c',sql]);
  if(!raw.includes('PROD_DB_GUARD|ozzyl_billing|ozzyl_owner'))
    throw Error('UNEXPECTED_DB_IDENTITY');
  const rows=raw.split(/\r?\n/).filter(line=>line.startsWith('PROD_LEDGER|'))
    .map(line=>line.split('|').slice(1));
  if(!rows.length)throw Error('EMPTY_OR_UNPARSEABLE_PROD_LEDGER');
  const expected=new Map();
  for(const filename of MIGRATION_FILES){
    const sqlFile=await readFile(new URL('../sql/'+filename,import.meta.url));
    expected.set(filename,createHash('sha256').update(sqlFile).digest('hex'));
  }
  const assessment=assessSmartPackLedger(
    rows.map(([filename,checksum])=>({filename,checksum})),MIGRATION_FILES,expected);
  output={...assessment,productionDatabase:'ozzyl_billing'};
  if(!assessment.exactChecksumPrefix)process.exitCode=2;
}catch(error){
  process.exitCode=2;
  output={status:'READONLY_PRODUCTION_LEDGER_UNAVAILABLE',
    reason:String(error?.message??error).slice(0,130),writesPerformed:false,
    productionSchemaModified:false,releaseAuthorized:false};
}
console.log(JSON.stringify(output));