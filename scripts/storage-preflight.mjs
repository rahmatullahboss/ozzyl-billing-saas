// Release-only, read-only storage gate. Keep backup jobs running even when this returns LOW.
// Usage on billing host: node scripts/storage-preflight.mjs
import {statfs} from 'node:fs/promises';
import {evaluateStorageCapacity} from './storage-capacity.mjs';
const path='/data';
try{
  const capacity=evaluateStorageCapacity(await statfs(path,{bigint:true}));
  console.log('BILLING STORAGE PREFLIGHT',JSON.stringify({mount:path,...capacity,readonly:true}));
  if(capacity.status!=='HEALTHY')process.exitCode=2;
}catch{
  console.error('BILLING STORAGE PREFLIGHT ERROR: cannot inspect /data; release blocked');
  process.exitCode=2;
}
