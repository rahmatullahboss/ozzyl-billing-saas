/** REST-09J: production Merchant UAT GO/NO-GO evidence (READ ONLY).
 * Requires explicit audit intent on approved pcare. Never opens an Owner
 * session, switches G16, changes a Shop or posts Stock, Bill, GL or Refund.
 */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {hostname} from 'node:os';
import {assessRestaurantMerchantUat,requiredCountFields} from './rest09j-merchant-gate-core.mjs';

if(process.env.REST09J_READ_ONLY_AUDIT!=='YES'||hostname()!=='pcare')
 throw Error('REST09J_READ_ONLY_OPERATOR_GATE_REQUIRED');

const run=(program,args,timeout=20000)=>
 execFileSync(program,args,{encoding:'utf8',timeout,maxBuffer:1024*1024,
  stdio:['ignore','pipe','pipe']}).trim();
const inspect=JSON.parse(run('docker',['inspect','ozzyl-billing-app-1']))[0];
const postgres=JSON.parse(run('docker',['inspect','ozzyl-billing-postgres-1']))[0];
assert.equal(postgres.State?.Running,true,'POSTGRES_CONTAINER_NOT_RUNNING');
assert.ok(/^ozzyl-billing:rest09/.test(inspect.Config?.Image??''),'WRONG_APP_IMAGE');
const env=Object.fromEntries((inspect.Config?.Env??[]).map(x=>
 [x.slice(0,x.indexOf('=')),x.slice(x.indexOf('=')+1)]));
const countsSql="SELECT "+
 " (SELECT count(*) FROM public.schema_migrations)::text||'|'||"+
 " (SELECT count(*) FROM public.shops)::text||'|'||"+
 " (SELECT count(*) FROM public.shop_restaurant_preferences WHERE enabled)::text||'|'||"+
 " (SELECT count(*) FROM public.g16_shop_authority WHERE mode='ACTIVE')::text||'|'||"+
 " (SELECT count(*) FROM public.restaurant_recipe_current)::text||'|'||"+
 " (SELECT count(*) FROM public.inventory_locations WHERE kind='SALEABLE' AND active)::text||'|'||"+
 " (SELECT count(*) FROM public.gl_chart_accounts)::text||'|'||"+
 " (SELECT count(*) FROM public.restaurant_tickets)::text||'|'||"+
 " (SELECT count(*) FROM public.restaurant_finance_activation_events)::text||'|'||"+
 " (SELECT count(*) FROM public.restaurant_ingredient_posting_authority WHERE enabled)::text||'|'||"+
 " (SELECT count(*) FROM public.restaurant_prepared_refund_authority WHERE enabled)::text";
const rows=run('docker',['exec','ozzyl-billing-postgres-1',
 'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d',
 'ozzyl_billing','-c',countsSql]).split('|');
assert.equal(rows.length,requiredCountFields.length,'MERCHANT_AUDIT_AGGREGATE_INVALID');
const counts=Object.fromEntries(requiredCountFields.map((name,index)=>{
 const value=Number(rows[index]);assert.ok(Number.isSafeInteger(value)&&value>=0,
 'MERCHANT_AUDIT_INTEGER_UNTRUSTED_'+name);
 return [name,value];
}));
let apiReady=false;
try{
 const r=await fetch('http://127.0.0.1:18788/api/ready',
  {signal:AbortSignal.timeout(4500),redirect:'error'});
 apiReady=r.status===200&&(await r.json()).ok===true;
}catch{}
let backupPaired=false;
let backupMarkerUtc=null;
try{
 const evidence=JSON.parse(run(process.execPath,
  ['scripts/a00-audit-backup-freshness-readonly.mjs','--require-paired-media'],25000));
 backupPaired=evidence.status==='FRESH_DB_MEDIA_RESTORE_MARKER'&&
  evidence.encryptedDbRestoreEvidence===true&&
  evidence.privateMediaJoinedRestoreEvidence===true&&
  evidence.changedProduction===false;
 backupMarkerUtc=evidence.latestUtc??null;
}catch{}
const snapshot={...counts,appHealthy:inspect.State?.Health?.Status==='healthy',
 apiReady,backupPaired,g16RuntimeEnabled:env.OZZYL_G16_RUNTIME_ENABLED==='true'};
const evaluation=assessRestaurantMerchantUat(snapshot);
console.log(JSON.stringify({asOfUtc:new Date().toISOString(),
 appImage:inspect.Config.Image,
 backendRevision:inspect.Config.Labels?.['org.opencontainers.image.revision']??null,
 shopAggregateOnly:counts,
 infrastructure:{appHealthy:snapshot.appHealthy,apiReady,backupPaired,
  latestPairedBackupUtc:backupMarkerUtc},
 g16RuntimeEnabled:snapshot.g16RuntimeEnabled,
 ...evaluation,productionMutationCount:0}));
