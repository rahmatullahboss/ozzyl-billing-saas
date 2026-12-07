import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluateG07G08LiveBoundary as decide}
 from '../scripts/ops07-g07g08-live-readonly-policy.mjs';

const base=Object.freeze({appHealthy:true,pgHealthy:true,composeVerified:true,
  health:200,control:401,migrationCount:259,
  g07Installed:true,g08Installed:true,g07ForceRls:true,g08ForceRls:true,
  g07Flag:undefined,g08Flag:undefined,
  g07List:404,g07Snapshot:404,g08List:404});
const check=(part={})=>decide({...base,...part});
test('G07/G08 read-only: all routes absent + normal catalog auth denial proves default-off',()=>{
  assert.deepEqual(check(),{status:'G07_G08_PRODUCTION_DISABLED_CONFIRMED',
    reason:'BACKEND_ROUTES_NOT_MOUNTED',activationAuthorized:false});
  assert.equal(check({g07Flag:'false',g08Flag:'false'}).status,
    'G07_G08_PRODUCTION_DISABLED_CONFIRMED');
});
test('G07/G08 read-only: absent flags cannot mask mounted API routes',()=>{
  assert.equal(check({g07List:401}).reason,'ROUTE_EXPOSED_WHILE_GLOBAL_FLAG_OFF');
  assert.equal(check({g08List:401}).reason,'ROUTE_EXPOSED_WHILE_GLOBAL_FLAG_OFF');
});
test('G07/G08 read-only: partial activation is HOLD, never a rollout approval',()=>{
  assert.equal(check({g07Flag:'true',g08Flag:'false',g07List:401}).reason,
    'PARTIAL_GLOBAL_ACTIVATION_NOT_REVIEWED');
  assert.equal(check({g07Flag:'false',g08Flag:'true',g08List:401}).reason,
    'PARTIAL_GLOBAL_ACTIVATION_NOT_REVIEWED');
});
test('G07/G08 read-only: both backend flags active require actual mounted auth routes',()=>{
  assert.equal(check({g07Flag:'true',g08Flag:'true'}).reason,
    'ENABLED_ROUTE_AUTH_BOUNDARY_UNVERIFIED');
});
test('G07/G08 read-only: even activated API auth does not prove Vite-baked UI or merchant use',()=>{
  assert.equal(check({g07Flag:'true',g08Flag:'true',g07List:401,
    g07Snapshot:401,g08List:401}).reason,
    'COMPILED_WEB_FLAG_AND_MERCHANT_ACCEPTANCE_UNVERIFIED');
});
test('G07/G08 read-only: schema, forced RLS, and HTTP auth-control are mandatory',()=>{
  assert.equal(check({migrationCount:258}).reason,'SCHEMA_LINEAGE_OR_FORCE_RLS_UNVERIFIED');
  assert.equal(check({migrationCount:260}).status,'G07_G08_PRODUCTION_DISABLED_CONFIRMED');
  assert.equal(check({migrationCount:261}).status,'G07_G08_PRODUCTION_DISABLED_CONFIRMED');
  assert.equal(check({migrationCount:259.5}).reason,'SCHEMA_LINEAGE_OR_FORCE_RLS_UNVERIFIED');
  assert.equal(check({g07Installed:false}).reason,'SCHEMA_LINEAGE_OR_FORCE_RLS_UNVERIFIED');
  assert.equal(check({g08ForceRls:false}).reason,'SCHEMA_LINEAGE_OR_FORCE_RLS_UNVERIFIED');
  assert.equal(check({control:404}).reason,'HTTP_AUTH_CONTROL_UNVERIFIED');
  assert.equal(check({health:503}).reason,'HTTP_AUTH_CONTROL_UNVERIFIED');
});
test('G07/G08 read-only: refuse ambiguous flags and infrastructure identity',()=>{
  assert.equal(check({g07Flag:'yes'}).reason,'FEATURE_FLAG_VALUE_UNRECOGNIZED');
  assert.equal(check({composeVerified:false}).reason,
    'CANONICAL_PRODUCTION_HEALTH_OR_IDENTITY_UNVERIFIED');
  assert.equal(check({pgHealthy:false}).reason,
    'CANONICAL_PRODUCTION_HEALTH_OR_IDENTITY_UNVERIFIED');
});

const systemwide={rollout:'ALL_SHOPS',migrationCount:262,g07Flag:'true',g08Flag:'true',
 g07Build:'true',g08Build:'true',g07List:401,g07Snapshot:401,g08List:401,settingsHttp:401,
 settingsInstalled:true,settingsForceRls:true,writerConfigured:true,ownerCredentialPresent:false,allowlistsEmpty:true};
test('system-wide live proof requires paired compiled flags, auth and settings authority',()=>{
 assert.equal(check(systemwide).status,'G07_G08_SYSTEMWIDE_LIVE_CONFIRMED');
 assert.equal(check({...systemwide,g07Build:'false'}).reason,'SYSTEMWIDE_COMPILED_WEB_FLAG_UNVERIFIED');
 assert.equal(check({...systemwide,g08Build:undefined}).reason,'SYSTEMWIDE_COMPILED_WEB_FLAG_UNVERIFIED');
});
test('system-wide probe rejects stale lists, missing restricted writer or settings RLS',()=>{
 assert.equal(check({...systemwide,allowlistsEmpty:false}).reason,'STALE_PILOT_ALLOWLIST_PRESENT');
 for(const bad of [{settingsForceRls:false},{settingsInstalled:false},{writerConfigured:false},{ownerCredentialPresent:true},{settingsHttp:200}]){
  assert.equal(check({...systemwide,...bad}).reason,'SYSTEMWIDE_SETTINGS_AUTHORITY_UNVERIFIED');
 }
});
test('system-wide independent kill switch is a distinct verified state, not an approval gate',()=>{
 assert.equal(check({...systemwide,g07Flag:'false',g07List:404,g07Snapshot:404}).status,'G07_G08_SYSTEMWIDE_KILL_SWITCH_CONFIRMED');
 assert.equal(check({...systemwide,g08Flag:'false',g08List:404}).status,'G07_G08_SYSTEMWIDE_KILL_SWITCH_CONFIRMED');
 assert.equal(check({...systemwide,g07Flag:'false'}).reason,'SYSTEMWIDE_ROUTE_AUTH_BOUNDARY_UNVERIFIED');
 assert.equal(check({...systemwide,g08List:200}).reason,'SYSTEMWIDE_ROUTE_AUTH_BOUNDARY_UNVERIFIED');
});
