/**
 * Host-side offsite backup freshness watchdog.
 * Intended for the canonical billing Docker host, never a Cloudflare Worker.
 * Uses last verified "OFFSITE BACKUP PASS" marker, not file presence alone.
 * A successful run is only counted after encrypted R2 download+isolated restore.
 * No email is sent until BILLING_ALERT_TO is explicitly configured.
 */
import {readFile,writeFile,rename,mkdir,statfs} from 'node:fs/promises';
import {evaluateStorageCapacity} from './storage-capacity.mjs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const HOUR=3600_000;
const DAY=24*HOUR;
export function evaluateBackup(logText, now=new Date(), {requireMedia=false}={}){
  const matches=[...logText.matchAll(/OFFSITE BACKUP PASS (ozzyl-billing-(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z)-[A-Za-z0-9]+\.pgc\.gcm) bytes \d+ R2 download checksum MATCH; (?:isolated )?PostgreSQL RESTORE PASS(; MEDIA RESTORE PASS; media objects \d+ active metadata references \d+)?/g)];
  const valid=matches.filter(x=>!requireMedia||Boolean(x[3])).map(x=>{
    const iso=x[2].replace(/T(\d{2})-(\d{2})-(\d{2})\./,'T$1:$2:$3.');
    return {file:x[1],time:Date.parse(iso)};
  }).filter(x=>Number.isFinite(x.time)&&x.time<=now.getTime()+5*60_000);
  valid.sort((a,b)=>b.time-a.time);
  const latest=valid[0]??null;
  const due=new Date(now);
  due.setUTCHours(3,25,0,0);
  // Allow 45 minutes after the scheduled 03:25 UTC backup.
  const required=now.getTime()<due.getTime()+45*60_000?due.getTime()-DAY:due.getTime();
  const fresh=!!latest&&latest.time>=required&&latest.time<=now.getTime()+5*60_000;
  const ageHours=latest?Math.round((now.getTime()-latest.time)/HOUR*10)/10:null;
  return {status:fresh?'HEALTHY':'STALE',latestTime:latest?new Date(latest.time).toISOString():null,
    ageHours,requiredSince:new Date(required).toISOString()};
}
function recipients(){
  const raw=process.env.BILLING_ALERT_TO??'';
  const emails=raw.split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
  if(emails.length<1||emails.length>3||emails.some(x=>!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)))
    return null;
  return [...new Set(emails)];
}
// Per-incident identity prevents deduplication of separate incidents in one
// reminder window. A changed message gets a distinct key (Resend requires
// identical payloads for a repeated idempotency key).
export function alertIdempotencyKey(kind,incidentId,windowSlot,payload){
  const digest=createHash('sha256').update(JSON.stringify([
    kind,String(incidentId??'legacy'),windowSlot,payload
  ])).digest('hex');
  return 'ozzyl-billing-backup-v2-'+digest.slice(0,40);
}
async function deliverAlert(kind,assessment,{incidentId}={}){
  const to=recipients();
  if(!to)return {sent:false,reason:'BILLING_ALERT_TO_NOT_CONFIGURED'};
  const key=process.env.RESEND_API_KEY;
  const from=process.env.RESEND_FROM;
  if(!key?.startsWith('re_')||!from)return {sent:false,reason:'RESEND_ALERT_PROVIDER_NOT_CONFIGURED'};
  const isStorage=kind.startsWith('STORAGE_');
  const issue=kind==='FAILURE'||kind==='STORAGE_LOW';
  const subject=isStorage?
    (issue?'[Action Required] Ozzyl Billing host disk capacity is low or unreadable':
      '[Recovered] Ozzyl Billing host disk capacity healthy'):
    (issue?'[Action Required] Ozzyl Billing R2 backup is stale':
      '[Recovered] Ozzyl Billing R2 backup healthy');
  const body=isStorage?
    ('Host shared /data filesystem capacity: '+assessment.status+
     '\nFree GiB: '+(assessment.freeGiB??'unknown')+
     '\nFree percent: '+(assessment.freePercent??'unknown')+
     '\nThreshold: minimum '+(assessment.minimumFreeGiB??20)+' GiB AND '+(assessment.minimumPercent??5)+'% free.'+
     '\nRead-only alert only. Do not delete shared volumes, backups or other projects.\n'):
    ((issue?
      'The scheduled encrypted R2 backup has not passed its expected daily verification.\n':
      'A new encrypted R2 backup has passed download and isolated restore.\n')+
      '\nLast successful restore: '+(assessment.latestTime??'None detected')+
      '\nExpected since (UTC): '+assessment.requiredSince+
      '\nCheck the restricted backup logs on the authorized server. Never email encryption keys.\n');
  // Six-hour idempotency window: retries dedupe, but later reminders/recoveries stay deliverable.
  const windowSlot=Math.floor(Date.now()/(6*HOUR));
  const payload={from,to,subject,text:body};
  try{
    const response=await fetch('https://api.resend.com/emails',{
      method:'POST',headers:{
        Authorization:'Bearer '+key,'Content-Type':'application/json',
        'Idempotency-Key':alertIdempotencyKey(kind,incidentId,windowSlot,payload)
      },
      body:JSON.stringify(payload),
      signal:AbortSignal.timeout(12000)
    });
    if(!response.ok)return {sent:false,reason:'EMAIL_PROVIDER_REJECTED'};
    return {sent:true,reason:'SENT'};
  }catch{
    return {sent:false,reason:'EMAIL_PROVIDER_UNREACHABLE'};
  }
}
/**
 * Purely orchestrates notification state; notify is injectable for offline tests.
 * A failed recovery email stays pending even after the next healthy sample.
 * Existing persisted state files without pendingRecovery remain compatible.
 */
export async function nextAlertState({
  bad,wasBad,lastNotifiedAt=0,pendingRecovery=false,pendingFailure=false,
  incidentId=null,now=Date.now(),assessment,failureKind,recoveryKind
},notify=deliverAlert){
  let lastSent=Number.isFinite(lastNotifiedAt)&&lastNotifiedAt>0?lastNotifiedAt:0;
  let recoveryPending=pendingRecovery===true;
  // A newly broken condition starts a new incident, independent of the
  // previous successful failure message. Keep failed delivery pending so a
  // second failed attempt is not suppressed by the old six-hour timestamp.
  let failurePending=pendingFailure===true||(bad&&!wasBad);
  let currentIncident=typeof incidentId==='string'&&incidentId.length>0?incidentId:null;
  if(bad&&(!wasBad||!currentIncident))currentIncident=String(now);
  let alert='NO_ALERT_NEEDED';
  if(bad){
    recoveryPending=false;
    if(failurePending||!lastSent||now-lastSent>=6*HOUR){
      const sent=await notify(failureKind,assessment,{incidentId:currentIncident});
      alert=sent.reason;
      if(sent.sent){lastSent=now;failurePending=false;}
      else failurePending=true;
    }else alert='ALREADY_NOTIFIED';
  }else{
    failurePending=false;
    if((wasBad&&lastSent>0)||recoveryPending){
      // Legacy state files may not have an incident identity; keep one on retry.
      currentIncident??=String(now);
      const sent=await notify(recoveryKind,assessment,{incidentId:currentIncident});
      alert=sent.reason;
      if(sent.sent){lastSent=0;recoveryPending=false;currentIncident=null;}
      else recoveryPending=true;
    }else currentIncident=null;
  }
  return {alert,lastNotifiedAt:lastSent,
    pendingRecovery:recoveryPending,pendingFailure:failurePending,
    incidentId:currentIncident};
}
async function main(){
  if(process.env.BILLING_COMPOSE_PROJECT!=='ozzyl-billing')
    throw new Error('Refusing backup monitoring outside canonical Billing host');
  if(process.env.NODE_ENV==='test')throw new Error('Tests must call evaluateBackup directly');
  const logFile=resolve('logs/offsite-backup.log');
  const stateFile=resolve('logs/backup-watchdog-state.json');
  let log='';
  try{log=await readFile(logFile,'utf8');}catch(e){if(e?.code!=='ENOENT')throw e;}
  const assessment=evaluateBackup(log,new Date(),{requireMedia:Boolean(process.env.BILLING_MEDIA_HOST_DIR)});
  let old={status:'UNKNOWN',lastNotifiedAt:0,backupPendingRecovery:false,backupPendingFailure:false,
    backupIncidentId:null,storageStatus:'UNKNOWN',storageLastNotifiedAt:0,
    storagePendingRecovery:false,storagePendingFailure:false,storageIncidentId:null};
  try{old=JSON.parse(await readFile(stateFile,'utf8'));}catch(e){if(e?.code!=='ENOENT')throw e;}
  const now=Date.now();
  // Statfs inspection is host read-only; storage failure must not erase backup status.
  let storage;
  try{storage=evaluateStorageCapacity(await statfs('/data',{bigint:true}));}
  catch{storage={status:'ERROR',freeGiB:null,freePercent:null,
    minimumFreeGiB:20,minimumPercent:5};}
  const backupAlert=await nextAlertState({
    bad:assessment.status==='STALE',wasBad:old.status==='STALE',
    lastNotifiedAt:old.lastNotifiedAt,pendingRecovery:old.backupPendingRecovery,
    pendingFailure:old.backupPendingFailure,incidentId:old.backupIncidentId,
    now,assessment,failureKind:'FAILURE',recoveryKind:'RECOVERED'
  });
  const storageTransition=await nextAlertState({
    bad:storage.status!=='HEALTHY',
    wasBad:!!old.storageStatus&&old.storageStatus!=='HEALTHY',
    lastNotifiedAt:old.storageLastNotifiedAt,
    pendingRecovery:old.storagePendingRecovery,
    pendingFailure:old.storagePendingFailure,incidentId:old.storageIncidentId,
    now,assessment:storage,failureKind:'STORAGE_LOW',recoveryKind:'STORAGE_RECOVERED'
  });
  const next={status:assessment.status,lastSuccess:assessment.latestTime,
    lastNotifiedAt:backupAlert.lastNotifiedAt,
    backupPendingRecovery:backupAlert.pendingRecovery,
    backupPendingFailure:backupAlert.pendingFailure,
    backupIncidentId:backupAlert.incidentId,
    storageStatus:storage.status,
    storageLastNotifiedAt:storageTransition.lastNotifiedAt,
    storagePendingRecovery:storageTransition.pendingRecovery,
    storagePendingFailure:storageTransition.pendingFailure,
    storageIncidentId:storageTransition.incidentId,
    checkedAt:new Date(now).toISOString()};
  await mkdir(dirname(stateFile),{recursive:true,mode:0o700});
  const tmp=stateFile+'.tmp-'+process.pid;
  await writeFile(tmp,JSON.stringify(next)+'\n',{mode:0o600});
  await rename(tmp,stateFile);
  console.log('BILLING BACKUP WATCHDOG',JSON.stringify({
    ...assessment,alert:backupAlert.alert,storage,storageAlert:storageTransition.alert,
    notificationConfigured:!!recipients()
  }));
  if(assessment.status==='STALE'||storage.status!=='HEALTHY')process.exitCode=2;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
  await main();
