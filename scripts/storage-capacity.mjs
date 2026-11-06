// Read-only host capacity policy shared by release preflight and offsite-backup watchdog.
// Never attempts cleanup, Docker pruning, data deletion or any database operation.
const GIB=1024n**3n;
export function evaluateStorageCapacity(fs,{minimumFreeGiB=20,minimumPercent=5}={}){
  if(!fs||!Number.isFinite(minimumFreeGiB)||minimumFreeGiB<=0||
    !Number.isFinite(minimumPercent)||minimumPercent<=0||minimumPercent>=100)
    throw Error('Invalid storage policy');
  const {bsize,blocks,bavail}=fs;
  if(![bsize,blocks,bavail].every(v=>typeof v==='bigint'||Number.isSafeInteger(v)))
    throw Error('Invalid statfs counters');
  const bs=BigInt(bsize),totalBlocks=BigInt(blocks),availableBlocks=BigInt(bavail);
  if(bs<=0n||totalBlocks<=0n||availableBlocks<0n||availableBlocks>totalBlocks)
    throw Error('Invalid filesystem block counters');
  const total=bs*totalBlocks,free=bs*availableBlocks;
  const minimumAbsolute=BigInt(Math.ceil(minimumFreeGiB*1024**3));
  const minimumBasisPoints=BigInt(Math.ceil(minimumPercent*100));
  // Alert if EITHER free-space floor fails; a percentage-only check is unsafe on small volumes.
  const low=free<minimumAbsolute || free*10000n<total*minimumBasisPoints;
  const twoDecimals=(n,den)=>Number(n*100n/den)/100;
  return {
    status:low?'LOW':'HEALTHY',
    freeGiB:twoDecimals(free,GIB),
    totalGiB:twoDecimals(total,GIB),
    freePercent:twoDecimals(free*100n,total),
    minimumFreeGiB,
    minimumPercent
  };
}
