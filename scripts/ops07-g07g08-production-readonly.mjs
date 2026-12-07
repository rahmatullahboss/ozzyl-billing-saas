/** OPS-07 canonical production G07/G08 system-wide/readiness boundary.
 * This script only inspects Docker metadata, schema metadata, and anonymous GET
 * with invented UUIDs. It never logs secrets, inspects merchant rows, writes,
 * activates flags, changes containers or invokes a release command.
 */
import {spawnSync} from 'node:child_process';
import {hostname} from 'node:os';
import {evaluateG07G08LiveBoundary} from './ops07-g07g08-live-readonly-policy.mjs';

if(hostname()!=='pcare')throw Error('OPS07_EXPECTED_PRODUCTION_HOST_REQUIRED');
function docker(args){
  const result=spawnSync('docker',args,{encoding:'utf8',timeout:17000,maxBuffer:2*1024*1024});
  if(result.status!==0||result.error)
    throw Error('OPS07_DOCKER_METADATA_READ_FAILED');
  return result.stdout.trim();
}
function inspect(name){
  return JSON.parse(docker(['inspect','--format','{{json .}}',name]));
}
const app=inspect('ozzyl-billing-app-1');
const pg=inspect('ozzyl-billing-postgres-1');
const project=app.Config.Labels?.['com.docker.compose.project']==='ozzyl-billing'&&
  pg.Config.Labels?.['com.docker.compose.project']==='ozzyl-billing'&&
  app.Config.Labels?.['com.docker.compose.service']==='app'&&
  pg.Config.Labels?.['com.docker.compose.service']==='postgres';
const ports=app.NetworkSettings?.Ports?.['8788/tcp']??[];
const listener=ports.length===1&&ports[0].HostIp==='127.0.0.1'&&
  ports[0].HostPort==='18788';
if(!project||!listener)throw Error('OPS07_UNEXPECTED_PRODUCTION_DOCKER_IDENTITY');
const flags=Object.fromEntries((app.Config.Env??[])
  .filter(e=>e.startsWith('ENABLE_G07_CYCLE_COUNT=')||
    e.startsWith('ENABLE_G08_PRODUCT_VARIANTS=')||e.startsWith('OZZYL_INVENTORY_ROLLOUT=')||
    e.startsWith('OZZYL_G07_PILOT_SHOPS=')||e.startsWith('OZZYL_G08_PILOT_SHOPS='))
  .map(e=>{const at=e.indexOf('=');return [e.slice(0,at),e.slice(at+1)];}));
const writerConfigured=(app.Config.Env??[]).some(e=>e.startsWith('COMMERCE_CAPABILITY_DATABASE_URL=')&&e.length>'COMMERCE_CAPABILITY_DATABASE_URL='.length);
const ownerCredentialPresent=(app.Config.Env??[]).some(e=>e.startsWith('DATABASE_OWNER_URL='));
const metadata=docker(['exec','ozzyl-billing-postgres-1','psql',
  '-X','-qAt','-U','ozzyl_owner','-d','ozzyl_billing','-v','ON_ERROR_STOP=1',
  '-c',`BEGIN READ ONLY;
  SELECT json_build_object(
    'migrationCount',(SELECT count(*)::int FROM public.schema_migrations),
    'g07Installed',(SELECT EXISTS(SELECT 1 FROM public.schema_migrations
       WHERE filename='068_g07_cycle_count.sql')),
    'g08Installed',(SELECT EXISTS(SELECT 1 FROM public.schema_migrations
       WHERE filename='069_g08_product_variants.sql')),
    'g07ForceRls',(SELECT coalesce(c.relrowsecurity AND c.relforcerowsecurity,false)
       FROM pg_class c WHERE c.oid=to_regclass('public.inventory_cycle_counts')),
    'g08ForceRls',(SELECT coalesce(c.relrowsecurity AND c.relforcerowsecurity,false)
       FROM pg_class c WHERE c.oid=to_regclass('public.catalog_product_variants')),
    'settingsInstalled',(SELECT EXISTS(SELECT 1 FROM public.schema_migrations WHERE filename='275_inventory_owner_module_preference.sql')),
    'settingsForceRls',(SELECT count(*)=3 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN ('inventory_shop_module_preferences','inventory_shop_module_events','inventory_shop_module_commands') AND c.relrowsecurity AND c.relforcerowsecurity)
  )::text;
  ROLLBACK;`]);
const sqlLine=metadata.split(/\r?\n/).find(s=>s.startsWith('{'));
if(!sqlLine)throw Error('OPS07_PRODUCTION_SCHEMA_METADATA_UNAVAILABLE');
const schema=JSON.parse(sqlLine);
const base='http://127.0.0.1:18788';
const a='00000000-0000-4000-8000-000000000007';
const b='00000000-0000-4000-8000-000000000008';
async function anonymousGet(path){
  const response=await fetch(base+path,{method:'GET',redirect:'manual',
    headers:{accept:'application/json'},signal:AbortSignal.timeout(4500)});
  // Read only the HTTP status. Never inspect response data/customer records.
  await response.body?.cancel();
  return response.status;
}
const [health,control,g07List,g07Snapshot,g08List,settingsHttp]=await Promise.all([
  anonymousGet('/api/health'),
  anonymousGet('/api/shops/'+a+'/products'),
  anonymousGet('/api/shops/'+a+'/stock-counts'),
  anonymousGet('/api/shops/'+a+'/stock-counts/products/'+b+'/snapshot'),
  anonymousGet('/api/shops/'+a+'/variant-groups'),
  anonymousGet('/api/shops/'+a+'/inventory/pilot-modules/settings')
]);
const result=evaluateG07G08LiveBoundary({
  composeVerified:project&&listener,
  appHealthy:app.State?.Health?.Status==='healthy',
  pgHealthy:pg.State?.Health?.Status==='healthy',
  ...schema,
  health,control,g07List,g07Snapshot,g08List,
  g07Flag:flags.ENABLE_G07_CYCLE_COUNT,
  g08Flag:flags.ENABLE_G08_PRODUCT_VARIANTS,
  rollout:flags.OZZYL_INVENTORY_ROLLOUT,
  allowlistsEmpty:!flags.OZZYL_G07_PILOT_SHOPS&&!flags.OZZYL_G08_PILOT_SHOPS,
  writerConfigured,ownerCredentialPresent,settingsHttp,
  g07Build:app.Config.Labels?.['org.ozzyl.inventory.g07-build'],
  g08Build:app.Config.Labels?.['org.ozzyl.inventory.g08-build']
});
console.log(JSON.stringify({
  ...result,readOnly:true,productionChanged:false,merchantDataRead:false,
  image:app.Config.Image,sourceRevision:app.Config.Labels?.['org.opencontainers.image.revision']??null,
  schema:{migrationCount:schema.migrationCount,g07Installed:schema.g07Installed,
    g08Installed:schema.g08Installed,g07ForceRls:schema.g07ForceRls,
    g08ForceRls:schema.g08ForceRls},
  backendFlags:{g07:flags.ENABLE_G07_CYCLE_COUNT??'unset',
    g08:flags.ENABLE_G08_PRODUCT_VARIANTS??'unset'},
  rollout:flags.OZZYL_INVENTORY_ROLLOUT??'legacy',
  allowlistsEmpty:!flags.OZZYL_G07_PILOT_SHOPS&&!flags.OZZYL_G08_PILOT_SHOPS,
  writerConfigured,ownerCredentialPresent,settingsInstalled:schema.settingsInstalled,settingsForceRls:schema.settingsForceRls,
  compiledFlags:{g07:app.Config.Labels?.['org.ozzyl.inventory.g07-build']??'unverified',g08:app.Config.Labels?.['org.ozzyl.inventory.g08-build']??'unverified'},
  anonymousHttp:{health,control,g07List,g07Snapshot,g08List,settingsHttp}
}));
if(!['G07_G08_PRODUCTION_DISABLED_CONFIRMED','G07_G08_SYSTEMWIDE_LIVE_CONFIRMED','G07_G08_SYSTEMWIDE_KILL_SWITCH_CONFIRMED'].includes(result.status))process.exitCode=2;
