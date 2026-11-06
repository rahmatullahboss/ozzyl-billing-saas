/** Read-only R2 evidence for an existing encrypted production DB archive.
 * It never uploads, deletes, replaces, or decrypts backup objects.
 */
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,mkdtemp,rm} from 'node:fs/promises';
import {basename,join,resolve,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';

if(process.env.BILLING_COMPOSE_PROJECT!=='ozzyl-billing')throw Error('Wrong billing backup project');
const root=resolve(process.env.BILLING_BACKUP_DIR??'backups/production');
const path=resolve(process.argv[2]??'');
const file=basename(path);
if(!path.startsWith(root+sep)||!/^ozzyl-billing-\d{4}-\d{2}-\d{2}T[\d.-]+Z-[a-f0-9]{8}\.pgc\.gcm$/.test(file))
  throw Error('Unexpected encrypted production archive path');
const stat=await lstat(path);
if(!stat.isFile()||stat.isSymbolicLink()||stat.size<128||stat.size>256*1024*1024)
  throw Error('Invalid encrypted backup object');
async function digest(filePath){
  const sha=createHash('sha256');
  for await(const chunk of createReadStream(filePath))sha.update(chunk);
  return sha.digest('hex');
}
const temp=await mkdtemp(join(tmpdir(),'ozzyl-billing-r2-readonly-'));
try{
  const downloaded=join(temp,'downloaded.pgc.gcm');
  const remote='ozzyl-billing-backups/daily/'+file.slice(14,24)+'/'+file;
  const result=spawnSync('wrangler',['r2','object','get',remote,'--remote','--file',downloaded],
    {encoding:'utf8',timeout:90000,maxBuffer:1024*1024});
  if(result.status!==0||result.error)throw Error('Read-only R2 download did not succeed');
  const [local,remoteSha]=await Promise.all([digest(path),digest(downloaded)]);
  if(local!==remoteSha)throw Error('R2 encrypted backup SHA-256 checksum mismatch');
  console.log(JSON.stringify({status:'PASS',r2EncryptedBackupChecksum:'MATCH',
    archive:file,archiveSha256:local,encryptedBytes:stat.size,
    r2Operation:'read-only download',productionDatabaseMutated:false}));
}finally{await rm(temp,{recursive:true,force:true});}
