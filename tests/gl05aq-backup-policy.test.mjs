import {test} from 'node:test';
import assert from 'node:assert/strict';
import {qualifiesPairedBackupRestore} from '../scripts/a00-v1-backup-release-policy.mjs';

const at=Date.parse('2026-12-15T00:55:00.000Z');
const daily={
 status:'FRESH_DB_MEDIA_RESTORE_MARKER',
 latestUtc:'2026-12-14T03:25:01.489Z',
 thresholdUtc:'2026-12-14T03:25:00.000Z',
 encryptedDbRestoreEvidence:true,
 privateMediaJoinedRestoreEvidence:true,
 mediaObjects:1,activeMetadataReferences:1,
 changedProduction:false
};
test('GL05AQ reuses canonical scheduled 24h R2 DB+media restore marker',()=>{
 assert.equal(at-Date.parse(daily.latestUtc)>12*3600000,true);
 assert.equal(qualifiesPairedBackupRestore(daily,at),true);
});
test('GL05AQ remains fail closed for mismatched, stale and unverified evidence',()=>{
 const variants=[
  {...daily,status:'STALE_OR_NOT_PROVEN'},
  {...daily,thresholdUtc:'2026-12-15T03:25:00.000Z'},
  {...daily,privateMediaJoinedRestoreEvidence:false},
  {...daily,mediaObjects:2},
  {...daily,activeMetadataReferences:0},
  {...daily,changedProduction:true},
  {...daily,encryptedDbRestoreEvidence:false},
  {...daily,latestUtc:'2026-12-16T04:25:00.000Z'},
  {...daily,latestUtc:'malformed'}
 ];
 for(const [i,report] of variants.entries())
  assert.equal(qualifiesPairedBackupRestore(report,at),false,String(i));
});
