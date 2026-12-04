import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {MIGRATION_FILES,assertMigrationNamespaceCompatible,assertMigrationPrefix} from '../src/migration-manifest.js';
import {parseRawLiveRows} from './a00-v1-live-canonical-ledger-readonly.mjs';
const sql='BEGIN TRANSACTION READ ONLY; SELECT current_database() || chr(9) || filename || chr(9) || checksum FROM schema_migrations ORDER BY filename; COMMIT;';
const query='psql -X -qAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "'+sql+'"';
const result=spawnSync('docker',['exec','ozzyl-billing-postgres-1','sh','-lc',query],{encoding:'utf8',timeout:30000});
if(result.status!==0)throw Error('READ_ONLY_LEDGER_UNAVAILABLE');
const rows=parseRawLiveRows(result.stdout);
const expected=new Map(MIGRATION_FILES.map(n=>[String(n),createHash('sha256').update(readFileSync(new URL('../sql/'+n,import.meta.url))).digest('hex')]));
const recorded=new Set<string>(rows.map((r:{filename:string})=>r.filename));
const unknown=rows.filter((r:{filename:string})=>!expected.has(r.filename)).map((r:{filename:string})=>r.filename);
const mismatched=rows.filter((r:{filename:string;checksum:string})=>expected.has(r.filename)&&expected.get(r.filename)!==r.checksum).map((r:{filename:string})=>r.filename);
const missing=MIGRATION_FILES.filter(n=>!recorded.has(n));
let prefixError:string|null=null;
try{assertMigrationNamespaceCompatible(MIGRATION_FILES,[...recorded]);assertMigrationPrefix(recorded);}catch(e){prefixError=(e as Error).message;}
console.log(JSON.stringify({status:unknown.length||mismatched.length||prefixError?'HOLD':'SOURCE_LEDGER_MATCH',installed:rows.length,sourceCount:MIGRATION_FILES.length,unknown,mismatched,pending:missing,prefixError,readOnly:true,admissionAuthorized:false},null,2));
if(unknown.length||mismatched.length||prefixError)process.exitCode=2;
