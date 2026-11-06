// Idempotent, private product-media directory provisioning on the dedicated
// billing host. Does not start or reconfigure the production container.
import {mkdir,lstat,realpath,statfs} from 'node:fs/promises';
import {resolve,isAbsolute} from 'node:path';
const allowed='/data/pos/ozzyl-billing-private-media';
const input=process.env.BILLING_MEDIA_HOST_DIR;
if(input!==allowed||!isAbsolute(input)||resolve(input)!==input||process.getuid()!==1000||
  process.getgid()!==1000)throw Error('Refusing unsafe media volume path or runtime ownership');
await mkdir(input,{mode:0o700,recursive:false}).catch(e=>{
  if(e.code!=='EEXIST')throw e;
});
const info=await lstat(input);
if(!info.isDirectory()||info.isSymbolicLink()||await realpath(input)!==input||
  info.uid!==1000||info.gid!==1000||(info.mode&0o077)!==0)throw Error('Unsafe media volume directory');
const fs=await statfs(input);
if(fs.bavail*fs.bsize<512*1024*1024)throw Error('Less than 512 MiB free for product media');
console.log(JSON.stringify({status:'READY',hostDirectory:allowed,uid:info.uid,gid:info.gid,mode:'0700',writableByNode:true,
  availableMiB:Math.floor(fs.bavail*fs.bsize/1048576),productionMediaEnabled:false}));
