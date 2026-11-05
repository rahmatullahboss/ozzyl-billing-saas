#!/usr/bin/env node
// Encrypted local PostgreSQL backup for a *dedicated shop-pilot* Compose project.
// Run: node --env-file=.env.pilot scripts/pilot-backup.mjs
import {randomBytes,createCipheriv} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {mkdir,rename,appendFile,stat,rm,chmod} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {spawn} from 'node:child_process';
import {pipeline} from 'node:stream/promises';

const key=Buffer.from(process.env.BILLING_BACKUP_KEY_B64??process.env.PILOT_BACKUP_KEY_B64??'','base64');
if(key.length!==32)throw new Error('PILOT_BACKUP_KEY_B64 must be a separate 32-byte Base64 key');
const project=process.env.BILLING_COMPOSE_PROJECT??process.env.PILOT_COMPOSE_PROJECT??'ozzyl-billing';
if(!/^ozzyl-billing(?:-(?:pilot|smoke))?$/.test(project))throw new Error('Unexpected project name: refusing backup');
const envFile=process.env.BILLING_ENV_FILE??process.env.PILOT_ENV_FILE??'.env.production';
const folder=resolve(process.env.BILLING_BACKUP_DIR??process.env.PILOT_BACKUP_DIR??'backups/production');
await mkdir(folder,{recursive:true,mode:0o700});
await chmod(folder,0o700);
const filename='ozzyl-billing-'+new Date().toISOString().replaceAll(':','-')+'-'+randomBytes(4).toString('hex')+'.pgc.gcm';
const target=join(folder,filename);
const partial=target+'.partial';
const iv=randomBytes(12);
const cipher=createCipheriv('aes-256-gcm',key,iv);
const out=createWriteStream(partial,{flags:'wx',mode:0o600});
const args=['compose','-p',project,'--env-file',envFile,'-f',project==='ozzyl-billing'?'compose.yml':'compose.pilot.yml','exec','-T',
  'postgres','pg_dump','-U','ozzyl_owner','-d','ozzyl_billing','-Fc','--no-owner'];
const dump=spawn('docker',args,{stdio:['ignore','pipe','pipe']});
let stderr='';
dump.stderr.on('data',chunk=>{stderr+=String(chunk).slice(0,1000);});
const ended=new Promise((done,reject)=>{
  dump.once('error',reject);
  dump.once('close',code=>done(code));
});
try{
  out.write(Buffer.from('OZZYLB1!','ascii'));
  out.write(iv);
  await pipeline(dump.stdout,cipher,out);
  const code=await ended;
  if(code!==0)throw new Error('pg_dump failed: '+stderr.slice(0,250));
  await appendFile(partial,cipher.getAuthTag());
  if((await stat(partial)).size<100)throw new Error('Unusually short backup');
  await rename(partial,target);
  console.log('Encrypted backup created:',target,'bytes:',(await stat(target)).size);
  console.log('Keep key separate and copy the encrypted file offsite; local file alone is NOT disaster recovery.');
}catch(e){
  dump.kill('SIGTERM');
  await rm(partial,{force:true}).catch(()=>undefined);
  throw e;
}
