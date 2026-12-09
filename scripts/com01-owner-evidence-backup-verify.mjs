/** Explicit COM01 release prerequisite: genuine encrypted R2 backup + isolated DB/media restore. */
import {spawnSync} from 'node:child_process';
import {appendFile,lstat,realpath} from 'node:fs/promises';
import assert from 'node:assert/strict';
const root='/data/pos/pos-com01-owner-package-evidence-release-20261209';
const envFile='/data/pos/ozzyl-billing-production/.env.production';
const logFile='/data/pos/ozzyl-billing-production/logs/offsite-backup.log';
if(process.cwd()!==root||process.env.COM01_OWNER_EVIDENCE_BACKUP!=='YES')
 throw Error('COM01_EXPLICIT_OPERATOR_BACKUP_FLAG_REQUIRED');
process.loadEnvFile(envFile);
assert.equal(process.env.BILLING_COMPOSE_PROJECT,'ozzyl-billing');
assert.ok(process.env.BILLING_BACKUP_KEY_B64&&process.env.BILLING_MEDIA_HOST_DIR&&process.env.BILLING_BACKUP_DIR);
const env={...process.env,BILLING_ENV_FILE:envFile};
const docker=args=>{
 const r=spawnSync('docker',args,{cwd:root,env,timeout:10000,encoding:'utf8'});
 assert.equal(r.status,0,'COM01_CONTAINER_INSPECTION_FAILED');
 return r.stdout.trim();
};
const appBefore=docker(['inspect','ozzyl-billing-app-1','--format','{{.Id}}|{{.Config.Image}}|{{.State.Health.Status}}']);
const dbBefore=docker(['inspect','ozzyl-billing-postgres-1','--format','{{.Id}}|{{.State.Health.Status}}']);
assert.match(appBefore,/ozzyl-billing:com01-package-feature-policy-20261209\\|healthy$/);
assert.match(dbBefore,/\\|healthy$/);
const migrations=()=>docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt','-U','ozzyl_owner',
 '-d','ozzyl_billing','-c','SELECT count(*) FROM public.schema_migrations']);
assert.equal(migrations(),'282');
const log=await lstat(logFile);
assert.ok(log.isFile()&&!log.isSymbolicLink()&&await realpath(logFile)===logFile,'COM01_BACKUP_LOG_INVALID');
const b=spawnSync(process.execPath,['scripts/backup-offsite.mjs'],{
 cwd:root,env,encoding:'utf8',timeout:110000,maxBuffer:5e6
});
if(b.status!==0){
 console.error(JSON.stringify({status:'COM01_VERIFIED_R2_BACKUP_FAILED',error:'BACKUP_OR_RESTORE_STAGE_DID_NOT_PASS',exit:b.status??'PROCESS_ERROR',productionSchemaChanged:false}));
 process.exit(1);
}
const lines=b.stdout;
const marker=/^OFFSITE BACKUP PASS ozzyl-billing-(\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}\\.\\d{3}Z)-[a-f0-9]{8}\\.pgc\\.gcm bytes \\d+ R2 download checksum MATCH; PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects (\\d+) active metadata references (\\d+)$/m.exec(lines);
assert.ok(marker,'COM01_PAIRED_RESTORE_RECEIPT_NOT_VERIFIED');
assert.equal(marker[2],marker[3],'COM01_MEDIA_REFERENCE_MISMATCH');
const at=Date.parse(marker[1].replace(/T(\\d\\d)-(\\d\\d)-(\\d\\d)\\./,'T$1:$2:$3.'));
assert.ok(Number.isFinite(at)&&Math.abs(Date.now()-at)<10*60000,'COM01_BACKUP_TIMESTAMP_INVALID');
assert.ok(lines.includes('G11_PAIRED_R2_BACKUP_V2 '),'COM01_BACKUP_V2_RECEIPT_MISSING');
assert.equal(migrations(),'282','COM01_BACKUP_MUTATED_DATABASE');
assert.equal(docker(['inspect','ozzyl-billing-app-1','--format','{{.Id}}|{{.Config.Image}}|{{.State.Health.Status}}']),appBefore);
assert.equal(docker(['inspect','ozzyl-billing-postgres-1','--format','{{.Id}}|{{.State.Health.Status}}']),dbBefore);
await appendFile(logFile,lines.trim()+'\\n',{encoding:'utf8'});
const read=spawnSync(process.execPath,['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],{
 cwd:root,env,encoding:'utf8',timeout:10000});
assert.equal(read.status,0,'COM01_BACKUP_MARKER_NOT_READ_BACK');
const proof=JSON.parse(read.stdout);
assert.equal(proof.status,'FRESH_DB_MEDIA_RESTORE_MARKER');
assert.ok(Date.now()-Date.parse(proof.latestUtc)<12*3600000);
console.log(JSON.stringify({status:'COM01_ENCRYPTED_R2_DB_MEDIA_RESTORE_PASS',
 verifiedBackupUtc:proof.latestUtc,privateMediaObjects:Number(marker[2]),
 installedSchema282Unchanged:true,appAndDatabaseUnchanged:true,releaseAllowedOnlyAfterSeparatePreflight:true}));
