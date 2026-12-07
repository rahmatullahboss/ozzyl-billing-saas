/**
 * G07/G08 operator-scoped pilot rollout. An image-wide deployment flag alone
 * NEVER grants a merchant access to mutable stock/variant endpoints.
 *
 * A system-wide release is explicitly selected, without enumerating tenants.
 * The legacy bounded mode remains available for rollback/test compatibility.
 * This is not Owner self-service Settings,
 * a finance authority, or a replacement for session/RLS checks.
 */
export type InventoryPilotModule='G07'|'G08';
export type InventoryPilotEnvironment=Readonly<Record<string,string|undefined>>;

const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const flags={
  G07:{backend:'ENABLE_G07_CYCLE_COUNT',shops:'OZZYL_G07_PILOT_SHOPS'},
  G08:{backend:'ENABLE_G08_PRODUCT_VARIANTS',shops:'OZZYL_G08_PILOT_SHOPS'}
} as const;

function isolatedQaWildcard(environment:InventoryPilotEnvironment):boolean{
  if(environment.NODE_ENV!=='test'||environment.OZZYL_INTEGRATION_QA!=='1'||
    environment.AGENT05_DISPOSABLE_PG18!=='YES')return false;
  try{
    const app=new URL(environment.DATABASE_URL??'');
    const owner=new URL(environment.DATABASE_OWNER_URL??'');
    return [app,owner].every(url=>url.protocol==='postgres:'&&
      url.hostname==='127.0.0.1'&&url.port==='55498'&&
      /^\/ozzyl_r08_qa_[0-9a-f]{16}$/.test(url.pathname))&&
      app.pathname===owner.pathname&&
      app.username==='ozzyl_app'&&owner.username==='ozzyl_owner';
  }catch{return false;}
}

export function inventorySystemWide(environment:InventoryPilotEnvironment):boolean{
  return environment.OZZYL_INVENTORY_ROLLOUT==='ALL_SHOPS';
}

export function inventoryPilotShopEnabled(
  module:InventoryPilotModule,shopId:string,environment:InventoryPilotEnvironment
):boolean{
  const names=flags[module];
  if(environment[names.backend]!=='true'||!uuid.test(shopId))return false;
  if(inventorySystemWide(environment))return true;
  // A misspelled/unknown explicit rollout mode never broadens access.
  if(environment.OZZYL_INVENTORY_ROLLOUT!==undefined&&environment.OZZYL_INVENTORY_ROLLOUT!=='BOUNDED')return false;
  const raw=environment[names.shops];
  if(!raw||raw.length>4096)return false;
  // A wildcard is legal only inside the exact disposable PG18 integration
  // fixture. In Production, * and empty/malformed lists always fail closed.
  if(raw==='*')return isolatedQaWildcard(environment);
  const items=raw.split(',');
  if(items.length>100||items.some(id=>id!==id.trim()||!uuid.test(id)))
    return false;
  const normalized=items.map(id=>id.toLowerCase());
  if(new Set(normalized).size!==normalized.length)return false;
  return normalized.includes(shopId.toLowerCase());
}
