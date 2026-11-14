/**
 * Read-only production compose/env parity for a scoped barcode-only release.
 * Never prints or writes any credential. Avoids silently dropping restricted writers.
 */
import {spawnSync} from 'node:child_process';
const project=process.cwd();
const args=[
  'compose','-p','ozzyl-billing',
  '--env-file','/data/pos/ozzyl-billing-production/.env.production',
  '--env-file','/data/pos/ozzyl-billing-production/.env.auth064',
  '-f',project+'/compose.yml',
  '-f','/data/pos/ozzyl-billing-release-039-20261110/compose.retail-media.yml',
  '-f','/data/pos/ozzyl-billing-release-039-20261110/compose.cash-refund-executor.yml',
  '-f','/data/pos/ozzyl-g11-065-migration-run-20261113/compose.g11-schema-only.yml',
  'config','--format','json'
];
function docker(argv){
  const r=spawnSync('docker',argv,{encoding:'utf8',timeout:25000,maxBuffer:4*1024*1024});
  if(r.status!==0||r.error)throw Error('Production compose/inspect read failed; do not deploy');
  return r.stdout;
}
const model=JSON.parse(docker(args));
const env=model?.services?.app?.environment;
if(!env||typeof env!=='object'||Array.isArray(env))throw Error('No candidate app environment');
const running=JSON.parse(docker(['inspect','--format','{{json .Config.Env}}','ozzyl-billing-app-1']));
if(!Array.isArray(running))throw Error('No running app env evidence');
const live=new Map(running.map(value=>{
  const pos=value.indexOf('=');return [value.slice(0,pos),value.slice(pos+1)];
}));
const names=Object.keys(env).sort();
const missing=names.filter(key=>!live.has(key));
const changed=names.filter(key=>live.has(key)&&String(env[key])!==live.get(key));
const blocked=[];
if(names.some(key=>/DATABASE_OWNER_URL|BILLING_BACKUP_KEY/.test(key)))blocked.push('OWNER_OR_BACKUP_CREDENTIAL_IN_HTTP');
if(env.G11_COUPON_LEDGER_PRESENT!=='true'||env.G11_COUPON_MANAGEMENT_ENABLED!=='false'||
   env.G11_COUPON_POSTING_ENABLED!=='false'||env.G11_COUPON_CHECKOUT_DATABASE_URL!=='')
  blocked.push('COUPON_STAGED_FLAG_DRIFT');
const required=['AUTH_SESSION_DATABASE_URL','AUTH_CONTROL_DATABASE_URL','CONSENT_WRITER_DATABASE_URL',
  'CASH_REFUND_DATABASE_URL','DATABASE_URL','DATABASE_APP_PASSWORD'];
for(const key of required)if(!env[key]||!live.get(key))blocked.push('MISSING_'+key);
const status=!missing.length&&!changed.length&&!blocked.length?'PASS':'HOLD';
console.log(JSON.stringify({status,readOnly:true,compared:names.length,missingKeys:missing,
  differingKeys:changed,blocked,productionSourceUnchanged:true}));
if(status!=='PASS')process.exitCode=1;
