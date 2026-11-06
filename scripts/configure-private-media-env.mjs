// Idempotently set the private media bind path without revealing or changing
// existing production secrets. This does not restart Docker or enable upload.
import {appendFile,readFile,stat,realpath} from 'node:fs/promises';
import {resolve} from 'node:path';
const cwd=process.cwd();
if(cwd!=='/data/pos/ozzyl-billing-production'||
  process.env.BILLING_COMPOSE_PROJECT!=='ozzyl-billing'||
  process.getuid()!==1000)throw Error('Production configuration host guard failed');
const path=resolve(cwd,'.env.production');
const actual=await realpath(path);
const info=await stat(path);
if(actual!=='/data/pos/ozzyl-billing-saas/.env.production'||
  !info.isFile()||info.uid!==1000||(info.mode&0o077)!==0)
  throw Error('Unexpected or unsafe production environment target');
{
  const text=await readFile(path,'utf8');
  const matches=text.split(/\r?\n/).filter(line=>/^BILLING_MEDIA_HOST_DIR\s*=/.test(line));
  const expected='BILLING_MEDIA_HOST_DIR=/data/pos/ozzyl-billing-private-media';
  if(matches.length>1||(matches.length===1&&matches[0].trim()!==expected))
    throw Error('Conflicting media storage configuration; refusing overwrite');
  if(!matches.length){
    await appendFile(path,(text.endsWith('\n')?'':'\n')+expected+'\n',{mode:0o600});
  }
  console.log(JSON.stringify({status:'READY',privateMediaEnvConfigured:true,
    valuesRedacted:true,appRestarted:false,productionMigrationPerformed:false}));
}
