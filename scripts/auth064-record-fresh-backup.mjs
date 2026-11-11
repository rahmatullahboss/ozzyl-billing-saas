/**
 * AUTH064 production release prerequisite. Run the deployed Billing backup
 * runner (encrypted PostgreSQL -> private R2 -> checked download -> isolated
 * restore, plus paired product-media backup), and record ONLY its exact
 * successful receipt in the existing restricted backup watchdog log.
 *
 * Does not migrate, restart services, change auth roles, or print secrets.
 * Never append a marker on partial backup or failed media restore.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {appendFile,lstat} from 'node:fs/promises';
import {resolve} from 'node:path';

const production='/data/pos/ozzyl-billing-production';
const expectedLiveSource='/data/pos/ozzyl-billing-release-039-20261110';
assert.equal(process.env.AUTH064_OPERATOR_RELEASE,'BACKUP_RESTORE_VERIFIED');
assert.equal(process.env.BILLING_COMPOSE_PROJECT,'ozzyl-billing');
assert.equal(process.env.BILLING_MEDIA_HOST_DIR?.length>0,true);
const live=spawnSync('docker',['inspect','--format',
  '{{index .Config.Labels "com.docker.compose.project.working_dir"}}',
  'ozzyl-billing-app-1'],{encoding:'utf8',timeout:5000});
assert.equal(live.status,0,'production app identity not verified');
assert.equal(live.stdout.trim(),expectedLiveSource,
  'production checkout changed; do not invoke outdated backup runner');
const log=resolve(production,'logs/offsite-backup.log');
const stats=await lstat(log);
assert.ok(stats.isFile()&&!stats.isSymbolicLink(),
  'restricted offsite backup log missing or symlinked');

const backup=spawnSync(process.execPath,
  ['--env-file='+resolve(production,'.env.production'),
   'scripts/backup-offsite.mjs'],{
    cwd:expectedLiveSource,encoding:'utf8',timeout:115000,maxBuffer:1024*1024,
    env:process.env
  });
if(backup.status!==0||backup.error)
  throw Error('Fresh production encrypted DB+media backup/restore did not PASS');
const lines=backup.stdout.trim().split(/\r?\n/).filter(Boolean);
assert.equal(lines.length,1,'unexpected backup receipt');
const receipt=lines[0];
const pattern=/^OFFSITE BACKUP PASS (ozzyl-billing-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[a-f0-9]{8}\.pgc\.gcm) bytes ([0-9]+) R2 download checksum MATCH; PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects ([0-9]+) active metadata references ([0-9]+)$/;
const m=receipt.match(pattern);
assert.ok(m,'paired DB+media R2 restore receipt missing');
const timestamp=Date.parse(m[2].replace(/T(\d\d)-(\d\d)-(\d\d)\./,'T$1:$2:$3.'));
assert.ok(Number.isFinite(timestamp)&&Date.now()-timestamp>=0&&
  Date.now()-timestamp<600000,'backup receipt outside fresh release window');
assert.ok(Number(m[3])>200&&Number(m[3])<256*1024*1024);
assert.equal(Number(m[4]),Number(m[5]),'media metadata mismatch');
assert.ok(Number(m[4])>0,'production media backup unexpectedly empty');
await appendFile(log,receipt+'\n',{encoding:'utf8',flag:'a'});
console.log(JSON.stringify({status:'AUTH064_FRESH_PAIRED_BACKUP_RECORDED',
  offsiteR2Checksum:'MATCH',isolatedDbRestore:'PASS',
  isolatedMediaRestore:'PASS',mediaObjects:Number(m[4]),
  productionSchemaMutated:false,productionRuntimeRestarted:false}));
