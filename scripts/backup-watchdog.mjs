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
async function deliverAlert(kind,assessment){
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
  const attemptId=createHash('sha256').update(kind+':'+(assessment.requiredSince??'disk')+':'+(assessment.latestTime??assessment.status)+':'+windowSlot).digest('hex');
  try{
    const response=await fetch('https://api.resend.com/emails',{
      method:'POST',headers:{
        Authorization:'Bearer '+key,'Content-Type':'application/json',
        'Idempotency-Key':'ozzyl-billing-backup-v1-'+attemptId.slice(0,40)
      },
      body:JSON.stringify({from,to,subject,text:body}),
      signal:AbortSignal.timeout(12000)
    });
    if(!response.ok)return {sent:false,reason:'EMAIL_PROVIDER_REJECTED'};
    return {sent:true,reason:'SENT'};
  }catch{
    return {sent:false,reason:'EMAIL_PROVIDER_UNREACHABLE'};
  }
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
  let old={status:'UNKNOWN',lastNotifiedAt:0,storageStatus:'UNKNOWN',storageLastNotifiedAt:0};
  try{old=JSON.parse(await readFile(stateFile,'utf8'));}catch(e){if(e?.code!=='ENOENT')throw e;}
  const now=Date.now();
  let alert='NO_ALERT_NEEDED';
  // Statfs inspection is host read-only; storage failure must not erase backup status.
  let storage;
  try{storage=evaluateStorageCapacity(await statfs('/data',{bigint:true}));}
  catch{storage={status:'ERROR',freeGiB:null,freePercent:null,
    minimumFreeGiB:20,minimumPercent:5};}
  if(assessment.status==='STALE'){
    // Alert on the first stale detection and remind every six hours.
    if(!old.lastNotifiedAt||now-old.lastNotifiedAt>=6*HOUR){
      const sent=await deliverAlert('FAILURE',assessment);
      alert=sent.reason;
      if(sent.sent)old.lastNotifiedAt=now;
    }else alert='ALREADY_NOTIFIED';
  }else if(old.status==='STALE'&&old.lastNotifiedAt){
    const recovered=await deliverAlert('RECOVERED',assessment);
    alert=recovered.reason;
    if(recovered.sent)old.lastNotifiedAt=0;
  }
  let storageAlert='NO_ALERT_NEEDED';
  if(storage.status!=='HEALTHY'){
    if(!old.storageLastNotifiedAt||now-old.storageLastNotifiedAt>=6*HOUR){
      const sent=await deliverAlert('STORAGE_LOW',storage);
      storageAlert=sent.reason;
      if(sent.sent)old.storageLastNotifiedAt=now;
    }else storageAlert='ALREADY_NOTIFIED';
  }else if(old.storageStatus&&old.storageStatus!=='HEALTHY'&&old.storageLastNotifiedAt){
    const sent=await deliverAlert('STORAGE_RECOVERED',storage);
    storageAlert=sent.reason;
    if(sent.sent)old.storageLastNotifiedAt=0;
  }
  const next={status:assessment.status,lastSuccess:assessment.latestTime,
    lastNotifiedAt:old.lastNotifiedAt??0,storageStatus:storage.status,
    storageLastNotifiedAt:old.storageLastNotifiedAt??0,checkedAt:new Date().toISOString()};
  await mkdir(dirname(stateFile),{recursive:true,mode:0o700});
  const tmp=stateFile+'.tmp-'+process.pid;
  await writeFile(tmp,JSON.stringify(next)+'\n',{mode:0o600});
  await rename(tmp,stateFile);
  console.log('BILLING BACKUP WATCHDOG',JSON.stringify({
    ...assessment,alert,storage,storageAlert,notificationConfigured:!!recipients()
  }));
  if(assessment.status==='STALE'||storage.status!=='HEALTHY')process.exitCode=2;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))
  await main();
