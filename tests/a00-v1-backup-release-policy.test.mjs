import test from 'node:test';
import assert from 'node:assert/strict';
import {qualifiesPairedBackupRestore as qualified} from '../scripts/a00-v1-backup-release-policy.mjs';
const now=Date.parse('2026-11-27T04:00:00.000Z');
const valid={
 status:'FRESH_DB_MEDIA_RESTORE_MARKER',
 latestUtc:'2026-11-27T03:25:01.612Z',
 thresholdUtc:'2026-11-26T03:25:00.000Z',
 encryptedDbRestoreEvidence:true,
 privateMediaJoinedRestoreEvidence:true,
 mediaObjects:1,activeMetadataReferences:1,changedProduction:false
};
test('fresh read-only paired DB+private media restored marker with exact reference count is a technical prerequisite',()=>{
 assert.equal(qualified(valid,now),true);
 assert.equal(qualified({...valid,mediaObjects:0,activeMetadataReferences:0},now),true);
});
test('DB-only, missing restore, stale, future or inconsistent media receipts never pass a paired-backup release gate',()=>{
 const negatives=[
  {...valid,status:'FRESH_DB_ONLY_RESTORE_MARKER'},
  {...valid,status:'STALE_OR_NOT_PROVEN'},
  {...valid,status:'UNAVAILABLE'},
  {...valid,encryptedDbRestoreEvidence:false},
  {...valid,privateMediaJoinedRestoreEvidence:false},
  {...valid,mediaObjects:3,activeMetadataReferences:2},
  {...valid,mediaObjects:1,activeMetadataReferences:null},
  {...valid,mediaObjects:-1,activeMetadataReferences:-1},
  {...valid,mediaObjects:NaN},
  {...valid,latestUtc:'2026-11-25T03:25:01.612Z'},
  {...valid,latestUtc:'2026-11-28T03:25:01.612Z'},
  {...valid,latestUtc:'not-a-timestamp'},
  {...valid,thresholdUtc:'not-a-timestamp'},
  {...valid,changedProduction:true},
  null,
  {}
 ];
 for(const input of negatives)assert.equal(qualified(input,now),false,JSON.stringify(input));
});
test('source check only certifies evidence; cannot mint owner release authorization',()=>{
 assert.equal(qualified(valid,now),true);
 assert.equal('productionSqlAuthorized' in valid,false);
 assert.equal('approved' in valid,false);
});
