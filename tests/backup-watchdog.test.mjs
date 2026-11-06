import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluateBackup} from '../scripts/backup-watchdog.mjs';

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
