/** A00 source-only, fail-closed custom-domain privilege release audit.
 * Reading repository SQL is never proof of effective live PostgreSQL grants.
 * No database, edge, media or production mutation.
 */
import {readFile} from 'node:fs/promises';

export function auditCustomDomainPrivilege(source){
  const sql=String(source??'');
  const directShopPublish=/GRANT\s+UPDATE\s*\(\s*storefront_active_hostname\s*\)\s+ON\s+(?:public\.)?shops\s+TO\s+ozzyl_app\s*;/i.test(sql);
  const columnGrant=/GRANT\s+UPDATE\s*\(([^)]*)\)\s+ON\s+(?:public\.)?storefront_custom_domains\s+TO\s+ozzyl_app\s*;/i.exec(sql);
  const mutable=new Set((columnGrant?.[1]??'').split(',').map(x=>x.trim().toLowerCase()));
  const privileged=['status','ssl_status','cloudflare_hostname_id','verified_at','activated_at'];
  const unsafeDomainColumns=privileged.filter(name=>mutable.has(name));
  const directWriterGlobalMirror=/GRANT\s+UPDATE\s*\(\s*storefront_active_hostname\s*\)\s+ON\s+(?:public\.)?shops\s+TO\s+ozzyl_domain_control_writer\s*;/i.test(sql);
  const directWriterDomainDml=/GRANT\s+(?:SELECT|INSERT|UPDATE|DELETE)(?:\s*\([^;]*?\))?\s+ON\s+(?:public\.)?storefront_custom_domains\s+TO\s+ozzyl_domain_control_writer\s*;/i.test(sql);
  const commandOnly=/CREATE FUNCTION public\.domain_control_command\s*\(/i.test(sql)&&
    /GRANT EXECUTE ON FUNCTION public\.domain_control_command\(UUID,UUID,TEXT,TEXT,JSONB\)\s+TO ozzyl_domain_control_writer/i.test(sql);
  const reasons=[];
  if(directShopPublish)reasons.push('GENERIC_APP_CAN_UPDATE_PUBLIC_HOST_MIRROR');
  if(unsafeDomainColumns.length)reasons.push('GENERIC_APP_CAN_FORGE_DOMAIN_VERIFICATION_STATE');
  if(directWriterGlobalMirror)
    reasons.push('DEDICATED_WRITER_HAS_UNSCOPED_GLOBAL_HOST_PUBLISH_DML');
  if(directWriterDomainDml)reasons.push('DEDICATED_WRITER_CAN_FORGE_DOMAIN_STATE');
  if(!commandOnly)reasons.push('NO_AUTHENTICATED_DOMAIN_COMMAND_AUTHORITY');
  if(!sql.includes('FORCE ROW LEVEL SECURITY'))
    reasons.push('FORCED_TENANT_RLS_NOT_SOURCE_VERIFIED');
  if(!reasons.length)reasons.push('EFFECTIVE_ROLE_AND_EDGE_PROOF_NOT_INDEPENDENTLY_CERTIFIED');
  return Object.freeze({
    status:reasons.length===1&&reasons[0]==='EFFECTIVE_ROLE_AND_EDGE_PROOF_NOT_INDEPENDENTLY_CERTIFIED'
      ?'A00_CUSTOM_DOMAIN_PRIVILEGE_REVIEW_REQUIRED':'A00_CUSTOM_DOMAIN_PRIVILEGE_HOLD',
    directShopPublish,directWriterGlobalMirror,directWriterDomainDml,commandOnly,unsafeDomainColumns,reasons,productionGO:false,
    databaseModified:false,independentEffectiveAclCertified:false
  });
}

if(process.argv[1]&&new URL(import.meta.url).pathname===process.argv[1]){
  const source=await readFile(new URL('../sql/083_storefront_custom_domains.sql',import.meta.url),'utf8');
  console.log(JSON.stringify(auditCustomDomainPrivilege(source)));
  process.exitCode=2; // source-only audit never authorizes activation
}
