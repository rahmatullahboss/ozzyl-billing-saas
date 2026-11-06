import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluateStorageCapacity} from '../scripts/storage-capacity.mjs';
const GiB=1024n**3n;
function blocks(totalGiB,freeGiB){
  return {bsize:GiB,blocks:BigInt(totalGiB),bavail:BigInt(freeGiB)};
}
test('both absolute and percent floors must be met, including precise 5% boundary',()=>{
  assert.equal(evaluateStorageCapacity(blocks(1400,130)).status,'HEALTHY');
  assert.equal(evaluateStorageCapacity(blocks(1400,69)).status,'LOW');
  assert.equal(evaluateStorageCapacity(blocks(1400,70)).status,'HEALTHY');
  assert.equal(evaluateStorageCapacity(blocks(100,19)).status,'LOW');
  assert.equal(evaluateStorageCapacity(blocks(100,20)).status,'HEALTHY');
});
test('small disks, bigint counters and safe information for operator',()=>{
  const result=evaluateStorageCapacity(blocks(100,8));
  assert.equal(result.status,'LOW');
  assert.equal(result.freeGiB,8);
  assert.equal(result.totalGiB,100);
  assert.equal(result.freePercent,8);
  assert.equal(evaluateStorageCapacity({bsize:4096n,blocks:1000000000n,bavail:100000000n}).status,'HEALTHY');
});
test('missing, corrupt and inconsistent filesystem stats never become false healthy',()=>{
  for(const input of [null,{},blocks(0,0),blocks(10,11),blocks(10,-1),
    {bsize:0n,blocks:10n,bavail:5n},{bsize:1.5,blocks:10,bavail:5}])
    assert.throws(()=>evaluateStorageCapacity(input));
  assert.throws(()=>evaluateStorageCapacity(blocks(100,50),{minimumPercent:150}));
});
