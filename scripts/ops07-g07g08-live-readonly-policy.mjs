/** Pure, no-I/O readback of current system-wide and historical G07/G08 boundaries.
 * Reports observed configuration; does not grant permissions or authorize deployment. */
export function evaluateG07G08LiveBoundary(state){
  const hold=reason=>({status:'G07_G08_ACTIVATION_HOLD',reason,activationAuthorized:false});
  if(!state?.appHealthy||!state.pgHealthy||!state.composeVerified)
    return hold('CANONICAL_PRODUCTION_HEALTH_OR_IDENTITY_UNVERIFIED');
  if(state.health!==200||state.control!==401)
    return hold('HTTP_AUTH_CONTROL_UNVERIFIED');
  if(!Number.isInteger(state.migrationCount)||state.migrationCount<259||
     !state.g07Installed||!state.g08Installed||
     !state.g07ForceRls||!state.g08ForceRls)
    return hold('SCHEMA_LINEAGE_OR_FORCE_RLS_UNVERIFIED');
  const flags=[state.g07Flag,state.g08Flag];
  if(flags.some(flag=>flag!==undefined&&flag!=='true'&&flag!=='false'))
    return hold('FEATURE_FLAG_VALUE_UNRECOGNIZED');
  const active=flags.map(flag=>flag==='true');
  const routes=[state.g07List,state.g07Snapshot,state.g08List];
  if(state.rollout==='ALL_SHOPS'){
    if(!state.settingsInstalled||!state.settingsForceRls||!state.writerConfigured||state.ownerCredentialPresent||state.settingsHttp!==401)
      return hold('SYSTEMWIDE_SETTINGS_AUTHORITY_UNVERIFIED');
    if(!state.allowlistsEmpty)return hold('STALE_PILOT_ALLOWLIST_PRESENT');
    // An intentional independent emergency OFF switch must remove its API route.
    const expected=[active[0]?401:404,active[0]?401:404,active[1]?401:404];
    if(routes.some((code,i)=>code!==expected[i]))return hold('SYSTEMWIDE_ROUTE_AUTH_BOUNDARY_UNVERIFIED');
    // A mounted feature needs a matching compiled UI. A runtime kill switch can
    // hide a previously compiled UI through authenticated availability readback.
    if((active[0]&&state.g07Build!=='true')||(active[1]&&state.g08Build!=='true'))
      return hold('SYSTEMWIDE_COMPILED_WEB_FLAG_UNVERIFIED');
    return {status:active.every(Boolean)?'G07_G08_SYSTEMWIDE_LIVE_CONFIRMED':'G07_G08_SYSTEMWIDE_KILL_SWITCH_CONFIRMED',
      reason:active.every(Boolean)?'ALL_SHOPS_DEFAULT_ON_AUTH_BOUNDARY_VERIFIED':'EXPLICIT_RUNTIME_SWITCH_BOUNDARY_VERIFIED',
      activationAuthorized:false};
  }
  if(!active.some(Boolean)){
    if(routes.some(code=>code!==404))
      return hold('ROUTE_EXPOSED_WHILE_GLOBAL_FLAG_OFF');
    return {status:'G07_G08_PRODUCTION_DISABLED_CONFIRMED',reason:'BACKEND_ROUTES_NOT_MOUNTED',
      activationAuthorized:false};
  }
  if(active[0]!==active[1])
    return hold('PARTIAL_GLOBAL_ACTIVATION_NOT_REVIEWED');
  if(routes.some(code=>code!==401))
    return hold('ENABLED_ROUTE_AUTH_BOUNDARY_UNVERIFIED');
  // A Vite flag is baked into the Web/Capacitor asset during image build,
  // not inherited from the running backend's process environment.
  return hold('COMPILED_WEB_FLAG_AND_MERCHANT_ACCEPTANCE_UNVERIFIED');
}
