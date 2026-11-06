import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluateBackup,nextAlertState,alertIdempotencyKey} from '../scripts/backup-watchdog.mjs';

const stamp=date=>date.toISOString().replace(/T(\d{2}):(\d{2}):(\d{2})\./,'T$1-$2-$3.');
const line=d=>'OFFSITE BACKUP PASS ozzyl-billing-'+stamp(d)+'-af019b2a.pgc.gcm bytes 62097 R2 download checksum MATCH; isolated PostgreSQL RESTORE PASS';

test('backup watchdog counts only complete R2 checksum and isolated restore evidence',()=>{
  const date=new Date('2026-11-05T03:30:00.000Z');
  assert.equal(evaluateBackup('Encrypted backup created: anything',new Date('2026-11-05T04:20:00Z')).status,'STALE');
  assert.equal(evaluateBackup('OFFSITE BACKUP PASS missing RESTORE PASS',new Date('2026-11-05T04:20:00Z')).status,'STALE');
  const pass=evaluateBackup(line(date),new Date('2026-11-05T04:20:00.000Z'));
  assert.equal(pass.status,'HEALTHY');
  assert.equal(pass.latestTime,date.toISOString());
});
test('backup watchdog demands today backup after 03:25 UTC plus 45min grace',()=>{
  const old=line(new Date('2026-11-04T03:30:00.000Z'));
  assert.equal(evaluateBackup(old,new Date('2026-11-05T04:09:00.000Z')).status,'HEALTHY');
  assert.equal(evaluateBackup(old,new Date('2026-11-05T04:10:00.000Z')).status,'STALE');
  assert.equal(evaluateBackup(old+'\n'+line(new Date('2026-11-05T03:31:00.000Z')),
    new Date('2026-11-05T04:10:00.000Z')).status,'HEALTHY');
});
test('retail media backup requires a verified combined DB+media restore marker',()=>{
  const date=new Date('2026-11-06T03:30:00.000Z');
  const old=line(date);
  const joined=old.replace('isolated PostgreSQL RESTORE PASS',
    'PostgreSQL RESTORE PASS; MEDIA RESTORE PASS; media objects 0 active metadata references 0');
  const now=new Date('2026-11-06T05:00:00.000Z');
  assert.equal(evaluateBackup(old,now).status,'HEALTHY');
  assert.equal(evaluateBackup(old,now,{requireMedia:true}).status,'STALE');
  assert.equal(evaluateBackup(joined,now,{requireMedia:true}).status,'HEALTHY');
  assert.equal(evaluateBackup(joined.replace('MEDIA RESTORE PASS','MEDIA RESTORE FAIL'),now,{requireMedia:true}).status,'STALE');
});
test('backup watchdog rejects future timestamps and handles multiple completed backups',()=>{
  const now=new Date('2026-11-05T13:00:00.000Z');
  const log=[line(new Date('2026-11-04T13:00:00.000Z')),line(new Date('2026-11-05T05:00:00.000Z')),
    line(new Date('2026-11-07T00:00:00.000Z'))].join('\n');
  const res=evaluateBackup(log,now);
  assert.equal(res.status,'HEALTHY');
  assert.equal(res.latestTime,'2026-11-05T05:00:00.000Z');
  assert.equal(res.ageHours,8);
});

test('failed backup recovery email remains pending across HEALTHY watchdog runs',async()=>{
  const now=Date.parse('2026-11-06T07:00:00Z'),notice=[];
  const send=async kind=>{
    notice.push(kind);
    return {sent:notice.length!==2,reason:notice.length===2?'EMAIL_PROVIDER_REJECTED':'SENT'};
  };
  const common={now,assessment:{status:'STALE',requiredSince:'2026-11-06T03:25:00Z'},
    failureKind:'FAILURE',recoveryKind:'RECOVERED'};
  const failure=await nextAlertState({...common,bad:true,wasBad:false},send);
  assert.equal(failure.lastNotifiedAt,now);
  const unable=await nextAlertState({...common,bad:false,wasBad:true,
    now:now+3600_000,lastNotifiedAt:failure.lastNotifiedAt},send);
  assert.equal(unable.alert,'EMAIL_PROVIDER_REJECTED');
  assert.equal(unable.pendingRecovery,true);
  const retried=await nextAlertState({...common,bad:false,wasBad:false,
    now:now+2*3600_000,lastNotifiedAt:unable.lastNotifiedAt,
    pendingRecovery:unable.pendingRecovery},send);
  assert.equal(retried.alert,'SENT');
  assert.equal(retried.pendingRecovery,false);
  assert.equal(retried.lastNotifiedAt,0);
  const quiet=await nextAlertState({...common,bad:false,wasBad:false,
    now:now+3*3600_000,lastNotifiedAt:0,pendingRecovery:false},send);
  assert.equal(quiet.alert,'NO_ALERT_NEEDED');
  assert.deepEqual(notice,['FAILURE','RECOVERED','RECOVERED']);
});

test('failed recovery followed by a new outage retries even after the first new alert fails',async()=>{
  const now=Date.parse('2026-11-07T02:00:00Z');
  const events=[];
  const notify=async kind=>{
    events.push(kind);
    // Recovery fails, first new incident fails; second attempt succeeds.
    if(events.length===1||events.length===2)
      return {sent:false,reason:'EMAIL_PROVIDER_UNREACHABLE'};
    return {sent:true,reason:'SENT'};
  };
  const common={assessment:{status:'LOW',freeGiB:15},
    failureKind:'STORAGE_LOW',recoveryKind:'STORAGE_RECOVERED'};
  const alreadySent=now-1000;
  const failedRecovery=await nextAlertState({...common,bad:false,wasBad:true,
    lastNotifiedAt:alreadySent,now},notify);
  assert.equal(failedRecovery.pendingRecovery,true);
  const firstLow=await nextAlertState({...common,bad:true,wasBad:false,
    pendingRecovery:failedRecovery.pendingRecovery,
    lastNotifiedAt:failedRecovery.lastNotifiedAt,
    now:now+60000},notify);
  assert.equal(firstLow.alert,'EMAIL_PROVIDER_UNREACHABLE');
  assert.equal(firstLow.pendingFailure,true);
  const retried=await nextAlertState({...common,bad:true,wasBad:true,
    pendingFailure:firstLow.pendingFailure,
    lastNotifiedAt:firstLow.lastNotifiedAt,now:now+120000},notify);
  assert.equal(retried.alert,'SENT');
  assert.equal(retried.pendingFailure,false);
  assert.equal(retried.lastNotifiedAt,now+120000);
  assert.deepEqual(events,['STORAGE_RECOVERED','STORAGE_LOW','STORAGE_LOW']);
});
test('storage low/recovered notifications retry; failed warning and old state remain compatible',async()=>{
  const now=Date.parse('2026-11-06T07:00:00Z'),events=[];
  let accepted=false;
  const send=async kind=>{
    events.push(kind);
    if(!accepted)return {sent:false,reason:'EMAIL_PROVIDER_UNREACHABLE'};
    return {sent:true,reason:'SENT'};
  };
  const common={assessment:{status:'LOW',freeGiB:15},failureKind:'STORAGE_LOW',
    recoveryKind:'STORAGE_RECOVERED'};
  const unconfirmed=await nextAlertState({...common,bad:true,wasBad:false,now},send);
  assert.equal(unconfirmed.lastNotifiedAt,0);
  accepted=true;
  const delivered=await nextAlertState({...common,bad:true,wasBad:true,now:now+3600_000},send);
  assert.equal(delivered.lastNotifiedAt,now+3600_000);
  const throttled=await nextAlertState({...common,bad:true,wasBad:true,now:now+2*3600_000,
    lastNotifiedAt:delivered.lastNotifiedAt},send);
  assert.equal(throttled.alert,'ALREADY_NOTIFIED');
  const restored=await nextAlertState({...common,bad:false,wasBad:true,
    now:now+3*3600_000,lastNotifiedAt:delivered.lastNotifiedAt},send);
  assert.equal(restored.lastNotifiedAt,0);
  assert.equal(restored.pendingRecovery,false);
  assert.deepEqual(events,['STORAGE_LOW','STORAGE_LOW','STORAGE_RECOVERED']);
});

test('idempotency key distinguishes incidents, reminder slots and changed alert payloads',()=>{
  const payload={from:'alerts@example.org',to:['owner@example.org'],
    subject:'Storage low',text:'disk low, 1 GiB'};
  const k=alertIdempotencyKey('STORAGE_LOW','incident-one',42,payload);
  assert.equal(k,alertIdempotencyKey('STORAGE_LOW','incident-one',42,payload));
  assert.notEqual(k,alertIdempotencyKey('STORAGE_LOW','incident-two',42,payload));
  assert.notEqual(k,alertIdempotencyKey('STORAGE_LOW','incident-one',43,payload));
  assert.notEqual(k,alertIdempotencyKey('STORAGE_LOW','incident-one',42,
    {...payload,text:'disk low, 2 GiB'}));
  assert.notEqual(k,alertIdempotencyKey('STORAGE_LOW','incident-one',42,
    {...payload,to:['another@example.org']}));
  assert.notEqual(k,alertIdempotencyKey('STORAGE_RECOVERED','incident-one',42,payload));
});

test('new unhealthy incident obtains a fresh identity; retries keep that identity',async()=>{
  const now=Date.parse('2026-11-07T03:00:00Z');
  const seen=[];
  let failNext=false;
  const notify=async (kind,_assessment,{incidentId})=>{
    seen.push({kind,incidentId});
    if(failNext){failNext=false;return {sent:false,reason:'EMAIL_PROVIDER_REJECTED'};}
    return {sent:true,reason:'SENT'};
  };
  const common={assessment:{status:'LOW',freeGiB:2},
    failureKind:'STORAGE_LOW',recoveryKind:'STORAGE_RECOVERED'};
  const first=await nextAlertState({...common,bad:true,wasBad:false,now},notify);
  assert.ok(first.incidentId);
  const recovered=await nextAlertState({...common,bad:false,wasBad:true,
    lastNotifiedAt:first.lastNotifiedAt,incidentId:first.incidentId,now:now+60000},notify);
  assert.equal(recovered.incidentId,null);
  failNext=true;
  const second=await nextAlertState({...common,bad:true,wasBad:false,
    lastNotifiedAt:recovered.lastNotifiedAt,incidentId:recovered.incidentId,
    now:now+120000},notify);
  assert.notEqual(first.incidentId,second.incidentId);
  assert.equal(second.pendingFailure,true);
  const retried=await nextAlertState({...common,bad:true,wasBad:true,
    lastNotifiedAt:second.lastNotifiedAt,pendingFailure:second.pendingFailure,
    incidentId:second.incidentId,now:now+180000},notify);
  assert.equal(retried.alert,'SENT');
  assert.equal(retried.incidentId,second.incidentId);
  assert.deepEqual(seen.map(x=>x.kind),[
    'STORAGE_LOW','STORAGE_RECOVERED','STORAGE_LOW','STORAGE_LOW'
  ]);
  assert.equal(seen[0].incidentId,seen[1].incidentId);
  assert.equal(seen[2].incidentId,seen[3].incidentId);
  assert.notEqual(seen[0].incidentId,seen[2].incidentId);
});
