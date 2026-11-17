/**
 * Commerce capabilities are shop-agnostic, opt-in product features.
 *
 * This is a registry, not a second invoice, payment, stock, refund or SMS writer.
 * Existing legacy route names and deployment flags remain stable. The checkout,
 * inventory and settlement transaction is the ONLY financial authority.
 *
 * Deployment availability and actual per-shop authorization are separate gates:
 * a deployment switch alone never proves a merchant may activate a feature.
 */
export const commerceCapabilities = [
  'INSTALLMENTS',
  'SERIAL_TRACKING',
  'WARRANTY',
  'DIGITAL_INVOICE',
  'TRANSACTIONAL_SMS'
] as const;

export type CommerceCapability = typeof commerceCapabilities[number];
export type CommerceSurface = 'server'|'web';
export type EnvValues = Readonly<Record<string,string|undefined>>;

export type CommerceCapabilityDefinition = {
  readonly id:CommerceCapability;
  readonly displayName:string;
  readonly tenantScoped:true;
  readonly sectorRestricted:false;
  readonly requiredCanonicalWriters:readonly ('INVOICE'|'PAYMENT'|'STOCK'|'REFUND'|'DELIVERY')[];
  readonly serverFeatureFlag:string|null;
  readonly webFeatureFlag:string|null;
};

/**
 * A product or tenant may opt into any capability regardless of industry.
 * Actual activation also requires independently approved database schema, auth,
 * operator controls, per-shop eligibility and (where relevant) provider consent.
 */
export const commerceCapabilityCatalog:Readonly<Record<CommerceCapability,CommerceCapabilityDefinition>>={
  INSTALLMENTS:{
    id:'INSTALLMENTS',displayName:'Installment payments',tenantScoped:true,sectorRestricted:false,
    requiredCanonicalWriters:['INVOICE','PAYMENT'],serverFeatureFlag:'OZZYL_SHOWROOM_EMI_ENABLED',
    webFeatureFlag:'VITE_SHOWROOM_EMI_ENABLED'
  },
  SERIAL_TRACKING:{
    id:'SERIAL_TRACKING',displayName:'Serial and IMEI inventory',tenantScoped:true,sectorRestricted:false,
    requiredCanonicalWriters:['STOCK','INVOICE','DELIVERY','REFUND'],
    serverFeatureFlag:'OZZYL_ELECTRONICS_SERIAL_ENABLED',
    webFeatureFlag:'VITE_ELECTRONICS_SERIAL_ENABLED'
  },
  WARRANTY:{
    id:'WARRANTY',displayName:'Warranty and service claims',tenantScoped:true,sectorRestricted:false,
    requiredCanonicalWriters:['INVOICE','DELIVERY','REFUND'],
    serverFeatureFlag:null,webFeatureFlag:null
  },
  DIGITAL_INVOICE:{
    id:'DIGITAL_INVOICE',displayName:'Secure customer invoice',tenantScoped:true,sectorRestricted:false,
    requiredCanonicalWriters:['INVOICE','PAYMENT'],serverFeatureFlag:'OZZYL_CUSTOMER_INVOICE_ENABLED',
    webFeatureFlag:'VITE_CUSTOMER_INVOICE_ENABLED'
  },
  TRANSACTIONAL_SMS:{
    id:'TRANSACTIONAL_SMS',displayName:'Transactional customer notifications',
    tenantScoped:true,sectorRestricted:false,
    requiredCanonicalWriters:['INVOICE','PAYMENT'],
    serverFeatureFlag:'OZZYL_POS_SMS_OUTBOX_ENABLED',
    webFeatureFlag:'VITE_POS_SMS_ADMIN_UI_ENABLED'
  }
};

/**
 * Legacy SERIAL_TRACKING is the only deployment flag whose existing contract is
 * the literal "1"; do not silently turn "true" into a live stock writer.
 */
export function commerceDeploymentEnabled(
  capability:CommerceCapability,surface:CommerceSurface,environment:EnvValues
):boolean {
  const definition=commerceCapabilityCatalog[capability];
  const flag=surface==='server'?definition.serverFeatureFlag:definition.webFeatureFlag;
  if(!flag)return capability==='WARRANTY';
  const expected=surface==='server'&&capability==='SERIAL_TRACKING'?'1':'true';
  return environment[flag]===expected;
}

export type ShopCommerceCapabilityReadiness = {
  deploymentEnabled:boolean;
  shopOptedIn:boolean;
  schemaCertified:boolean;
  authorized:boolean;
  providerCertified?:boolean;
};

/**
 * Global configuration must NOT be mistaken for a shop's permission. Always
 * fail closed if a dependency is absent. A specific sale still needs the
 * canonical writer's fresh lock/authorization/stock/finance checks.
 */
export function commerceCapabilityReady(
  capability:CommerceCapability,evidence:ShopCommerceCapabilityReadiness
):boolean {
  return evidence.deploymentEnabled&&evidence.shopOptedIn&&evidence.schemaCertified&&
    evidence.authorized&&(capability!=='TRANSACTIONAL_SMS'||evidence.providerCertified===true);
}
