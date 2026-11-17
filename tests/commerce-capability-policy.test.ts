import test from 'node:test';
import assert from 'node:assert/strict';
import {
  commerceCapabilities,commerceCapabilityCatalog,commerceDeploymentEnabled,
  commerceCapabilityReady,type CommerceCapability
} from '../shared/commerce-capability-policy.js';

test('all optional POS capabilities are sector-neutral and shop-scoped',()=>{
  assert.equal(commerceCapabilities.length,5);
  assert.equal(new Set(commerceCapabilities).size,5);
  for(const capability of commerceCapabilities){
    const definition=commerceCapabilityCatalog[capability];
    assert.equal(definition.id,capability);
    assert.equal(definition.tenantScoped,true);
    assert.equal(definition.sectorRestricted,false);
    assert.ok(definition.displayName.length>0);
  }
});

test('deployment switches preserve exact old server and web contracts',()=>{
  for(const c of commerceCapabilities){
    if(c==='WARRANTY')continue;
    assert.equal(commerceDeploymentEnabled(c,'server',{}),false,c);
    assert.equal(commerceDeploymentEnabled(c,'web',{}),false,c);
  }
  const valid:{
    [key:string]:string|undefined
  }={
    OZZYL_SHOWROOM_EMI_ENABLED:'true',
    VITE_SHOWROOM_EMI_ENABLED:'true',
    OZZYL_ELECTRONICS_SERIAL_ENABLED:'1',
    VITE_ELECTRONICS_SERIAL_ENABLED:'true',
    OZZYL_CUSTOMER_INVOICE_ENABLED:'true',
    VITE_CUSTOMER_INVOICE_ENABLED:'true',
    OZZYL_POS_SMS_OUTBOX_ENABLED:'true',
    VITE_POS_SMS_ADMIN_UI_ENABLED:'true'
  };
  for(const c of commerceCapabilities){
    assert.equal(commerceDeploymentEnabled(c,'server',valid),true,c);
    assert.equal(commerceDeploymentEnabled(c,'web',valid),true,c);
  }
  assert.equal(commerceDeploymentEnabled('SERIAL_TRACKING','web',{
    OZZYL_ELECTRONICS_SERIAL_ENABLED:'1'
  }),false,'server-only serial flag must not show serial picker');
  assert.equal(commerceDeploymentEnabled('SERIAL_TRACKING','server',{
    OZZYL_ELECTRONICS_SERIAL_ENABLED:'true'
  }),false,'legacy serial activation must not change from literal 1');
  assert.equal(commerceDeploymentEnabled('INSTALLMENTS','server',{
    OZZYL_SHOWROOM_EMI_ENABLED:'1'
  }),false,'legacy installment activation must not change from literal true');
  assert.equal(commerceDeploymentEnabled('DIGITAL_INVOICE','server',{
    OZZYL_CUSTOMER_INVOICE_ENABLED:'TRUE'
  }),false);
});

test('global flags never substitute for actual shop entitlement, schema and owner authorization',()=>{
  const evidence={
    deploymentEnabled:true,shopOptedIn:true,schemaCertified:true,authorized:true
  };
  for(const c of commerceCapabilities){
    const id=c as CommerceCapability;
    assert.equal(commerceCapabilityReady(id,{...evidence,providerCertified:true}),true,c);
    for(const missing of ['deploymentEnabled','shopOptedIn','schemaCertified','authorized'] as const)
      assert.equal(commerceCapabilityReady(id,{...evidence,providerCertified:true,[missing]:false}),
        false,c+' '+missing);
  }
  assert.equal(commerceCapabilityReady('TRANSACTIONAL_SMS',evidence),false,
    'SMS requires independently certified provider evidence');
  assert.equal(commerceCapabilityReady('INSTALLMENTS',evidence),true,
    'ordinary installments do not depend on external SMS provider');
});

test('capability catalog reuses only canonical commerce writers',()=>{
  const allowed=new Set(['INVOICE','PAYMENT','STOCK','REFUND','DELIVERY']);
  for(const capability of commerceCapabilities){
    for(const writer of commerceCapabilityCatalog[capability].requiredCanonicalWriters)
      assert.ok(allowed.has(writer),capability+' must not own a duplicate ledger');
  }
  assert.deepEqual(commerceCapabilityCatalog.SERIAL_TRACKING.requiredCanonicalWriters,
    ['STOCK','INVOICE','DELIVERY','REFUND']);
});
