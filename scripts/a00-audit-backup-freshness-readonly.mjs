/** A00: no secrets/keys or backup bytes; only read verified marker log metadata.
 * Does not initiate backup, upload, download or restore. */
import {readFile,lstat,realpath} from 'node:fs/promises';
import {qualifiesPairedBackupRestore} from './a00-v1-backup-release-policy.mjs';
const file='/data/pos/ozzyl-billing-production/logs/offsite-backup.log';
const strictPaired=process.argv.length===3&&process.argv[2]==='--require-paired-media';
if(process.argv.length>2&&!strictPaired)throw Error('UNKNOWN_READ_ONLY_BACKUP_AUDIT_OPTION');
let report;
try{
 const meta=await lstat(file);
 if(!meta.isFile()||meta.isSymbolicLink()||await realpath(file)!==file)throw Error('unsafe backup log path');
 const body=await readFile(file,'utf8');
 // Two documented verified log contracts: historic DB-only and current
 // combined DB+private-media restored R2 snapshots.
 const pattern=/OFFSITE BACKUP PASS ozzyl-billing-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[A-Za-z0-9]+\.pgc\.gcm bytes \d+ R2 download checksum MATCH; (isolated )?PostgreSQL RESTORE PASS(?:; MEDIA RESTORE PASS; media objects (\d+) active metadata references (\d+))?/g;
 const entries=[...body.matchAll(pattern)]
  .map(x=>{
   const iso=x[1].replace(/T(\d{2})-(\d{2})-(\d{2})\./,'T$1:$2:$3.');
   return {at:Date.parse(iso),mediaRestore:x[3]!==undefined,
     mediaObjects:x[3]===undefined?null:Number(x[3]),
     activeMetadataReferences:x[4]===undefined?null:Number(x[4])};
  }).filter(x=>Number.isFinite(x.at)).sort((a,b)=>b.at-a.at);
 const now=Date.now(),due=new Date(now);due.setUTCHours(3,25,0,0);
 const threshold=now<due.getTime()+45*60_000?due.getTime()-86400_000:due.getTime();
 const latest=entries[0]??null;
 const fresh=latest!==null&&latest.at>=threshold&&latest.at<=now+5*60_000;
 report={status:fresh?(latest.mediaRestore?'FRESH_DB_MEDIA_RESTORE_MARKER':'FRESH_DB_ONLY_RESTORE_MARKER'):'STALE_OR_NOT_PROVEN',
  source:'canonical production encrypted R2 backup log; marker reports checksum and isolated restore',
  successfulMarkers:entries.length,latestUtc:latest===null?null:new Date(latest.at).toISOString(),
  thresholdUtc:new Date(threshold).toISOString(),logModifiedUtc:meta.mtime.toISOString(),
  encryptedDbRestoreEvidence:!!latest,privateMediaJoinedRestoreEvidence:!!latest?.mediaRestore,
  mediaObjects:latest?.mediaObjects??null,activeMetadataReferences:latest?.activeMetadataReferences??null,
  changedProduction:false};
}catch(e){report={status:'UNAVAILABLE',source:'canonical encrypted backup log',reason:String(e.message).slice(0,130),
  encryptedDbRestoreEvidence:false,privateMediaJoinedRestoreEvidence:false,changedProduction:false};}
console.log(JSON.stringify(report));
if(!report.status.startsWith('FRESH_') ||
  (strictPaired&&!qualifiesPairedBackupRestore(report)))process.exitCode=2;
