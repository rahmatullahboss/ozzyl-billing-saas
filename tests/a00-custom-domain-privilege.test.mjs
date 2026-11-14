import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {auditCustomDomainPrivilege} from '../scripts/a00-audit-custom-domain-privilege.mjs';

test('A00 SQL083 removes direct domain DML and requires independent dedicated-login verification',async()=>{
  const sql=await readFile(new URL('../sql/083_storefront_custom_domains.sql',import.meta.url),'utf8');
  const result=auditCustomDomainPrivilege(sql);
  assert.equal(result.status,'A00_CUSTOM_DOMAIN_PRIVILEGE_REVIEW_REQUIRED');
  assert.equal(result.commandOnly,true);
  assert.equal(result.directShopPublish,false);
  assert.equal(result.directWriterGlobalMirror,false);
  assert.equal(result.directWriterDomainDml,false);
  assert.deepEqual(result.unsafeDomainColumns,[]);
  assert.equal(result.independentEffectiveAclCertified,false);
  assert.equal(result.productionGO,false);
});

test('A00 detects original P0 direct generic hostname and edge state update grants',()=>{
  const vulnerableSql=`
    ALTER TABLE storefront_custom_domains FORCE ROW LEVEL SECURITY;
    GRANT UPDATE(storefront_active_hostname) ON shops TO ozzyl_app;
    GRANT UPDATE(status,ssl_status,cloudflare_hostname_id,verified_at,activated_at)
      ON storefront_custom_domains TO ozzyl_app;
  `;
  const result=auditCustomDomainPrivilege(vulnerableSql);
  assert.equal(result.status,'A00_CUSTOM_DOMAIN_PRIVILEGE_HOLD');
  assert.equal(result.directShopPublish,true);
  assert.deepEqual(result.unsafeDomainColumns,
    ['status','ssl_status','cloudflare_hostname_id','verified_at','activated_at']);
  assert.equal(result.productionGO,false);
});

test('removing direct grants never proves dedicated-login or DNS/TLS authority',()=>{
  const sql='CREATE TABLE storefront_custom_domains(shop_id uuid); ALTER TABLE storefront_custom_domains FORCE ROW LEVEL SECURITY;';
  const result=auditCustomDomainPrivilege(sql);
  assert.equal(result.status,'A00_CUSTOM_DOMAIN_PRIVILEGE_HOLD');
  assert.ok(result.reasons.includes('NO_AUTHENTICATED_DOMAIN_COMMAND_AUTHORITY'));
  assert.equal(result.independentEffectiveAclCertified,false);
  assert.equal(result.productionGO,false);
});
