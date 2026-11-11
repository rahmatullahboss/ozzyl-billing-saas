/**
 * CP86 authority-row-lock port onto canonical 054 schema, PG18 only.
 * Every test has a fresh loopback database. No production mutations.
 * This verifies exact expected lock-denial, actual marketing consent adapter
 * and direct-SQL trigger; DOES NOT activate an SMS/email sender.
 */
import {randomUUID,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import pg from 'pg';
import {config} from '../src/config.js';
import {MIGRATION_FILES} from '../src/migration-manifest.js';
const ownerUrl=new URL(config.ownerUrl),appUrl=new URL(config.databaseUrl);
if(config.production||process.env.NODE_ENV==='production'||
  ownerUrl.hostname!=='127.0.0.1'||appUrl.hostname!=='127.0.0.1'||
  ownerUrl.port!=='55492'||appUrl.port!=='55492'||
  ownerUrl.username!=='ozzyl_owner'||appUrl.username!=='ozzyl_app'||
  ownerUrl.pathname!=='/ozzyl_billing'||appUrl.pathname!=='/ozzyl_billing'||
  MIGRATION_FILES.length!==55||
  MIGRATION_FILES.at(-1)!=='059_marketing_consent_authority_row_locks.sql')
    throw Error('REFUSE_NON_DISPOSABLE_OR_STALE_CONSENT_MANIFEST');
const suffix=randomBytes(8).toString('hex');
const dbName='ozzyl_cp86_059_'+suffix,ownerId=randomUUID(),customerId=randomUUID();
const shopId=randomUUID();
const adminUrl=new URL(ownerUrl);adminUrl.pathname='/postgres';
const testOwnerUrl=new URL(ownerUrl);testOwnerUrl.pathname='/'+dbName;
const testAppUrl=new URL(appUrl);testAppUrl.pathname='/'+dbName;
const env={...process.env,NODE_ENV:'test',
  DATABASE_OWNER_URL:testOwnerUrl.toString(),
  DATABASE_URL:testAppUrl.toString(),DATABASE_APP_PASSWORD:config.appPassword};
const admin=new pg.Client({connectionString:adminUrl.toString()});
let created=false,owner,appTx,appPool,forgedOwnerConsentAccepted=false,crossShopForgedConsentAccepted=false;
const migrate=()=>{
  const r=spawnSync('npm',['run','db:migrate'],{
    cwd:process.cwd(),env,encoding:'utf8',timeout:120000,maxBuffer:3*1024*1024
  });
  if(r.error||r.status!==0)
    throw Error('MIGRATION_FAIL '+String(r.error?.message||r.stderr).slice(-1800));
  const match=String(r.stdout).match(/\{"status":"MIGRATION_PASS"[^\n]+/);
  if(!match)throw Error('MIGRATION_PASS_MARKER_MISSING');
  return JSON.parse(match[0]);
};
async function denied(action,code,label){
  let received=null;
  try{await action();}catch(e){received=e.code??e.statusCode;}
  if(received!==code)
    throw Error(label+'_EXPECTED_'+code+'_GOT_'+String(received));
}
const eventArgs=(decision,revision)=>[
  shopId,customerId,'SMS','PROMOTIONAL_OFFERS',revision,
  randomUUID(),'b'.repeat(64),decision,'SHOP_OWNER',ownerId,
  'OWNER_RECORDED_AFFIRMATION','2026-11-01-v1',
  'This is a synthetic QA consent notice for testing only.'
];
const directInsert=`
  INSERT INTO marketing_consent_events
  (shop_id,customer_id,channel,purpose,revision,command_id,
   request_fingerprint,decision,actor_kind,actor_id,source,notice_version,notice_text)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`;

try{
  await admin.connect();
  await admin.query('CREATE DATABASE "'+dbName+'"');created=true;
  owner=new pg.Client({connectionString:testOwnerUrl.toString()});
  await owner.connect();
  const ver=(await owner.query("SELECT current_setting('server_version_num')::int AS n")).rows[0].n;
  if(ver<180000||ver>=190000)throw Error('POSTGRESQL_18_REQUIRED');
  const first=migrate(),second=migrate();
  if(first.applied!==55||second.applied!==0||second.skipped!==55)
    throw Error('55_MIGRATION_REPLAY_MISMATCH');

  // G11's pre-existing 056/057 security must remain intact on the SAME
  // 055-migration source; do not silently replace its dedicated platform
  // group with the older, conflicting A00 056/057 implementations.
  const dealerTables=["dealer_application_receipts","dealer_applications","dealer_command_requests","dealer_commission_eligibility_previews","dealer_contracts","dealer_events","dealer_lead_requests","dealer_leads","dealer_memberships","dealer_shop_attributions","dealer_territories","dealer_territory_grants","dealers","manual_saas_finance_approvers","manual_saas_finance_attestations","manual_saas_payment_claims","manual_saas_payment_reviews","manual_saas_receiving_accounts","manual_saas_settlement_clearing_candidates","manual_saas_subscription_allocation_candidates","saas_entitlement_charge_certificates","saas_manual_collection_receipts","saas_manual_receipt_refunds","saas_provider_refund_certificates","saas_provider_settlement_certificates","saas_refund_review_cases","saas_settlement_evidence_review_actions","saas_settlement_evidence_submissions","saas_settlement_proof_requests","saas_subscription_entitlement_activations"];
  const dealerAcl=await owner.query(`
    SELECT c.relname,c.relforcerowsecurity AS forced,
      c.relrowsecurity AS rls,
      (has_table_privilege('ozzyl_app',c.oid,'SELECT') OR
       has_table_privilege('ozzyl_app',c.oid,'INSERT') OR
       has_table_privilege('ozzyl_app',c.oid,'UPDATE') OR
       has_table_privilege('ozzyl_app',c.oid,'DELETE') OR
       has_any_column_privilege('ozzyl_app',c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))
        AS ordinary_app_grant
    FROM pg_class c
    WHERE c.relnamespace='public'::regnamespace AND c.relkind='r'
      AND c.relname=ANY($1::text[])
  `,[dealerTables]);
  if(dealerAcl.rowCount!==30||
     dealerAcl.rows.some(r=>r.ordinary_app_grant)||
     dealerAcl.rows.filter(r=>r.rls&&r.forced).length!==13)
    throw Error('G11_056_DEALER_TABLE_ACL_OR_FORCE_RLS_REGRESSED');

  const views=[
    'saas_entitlement_refund_review',
    'saas_settlement_evidence_metadata_review',
    'saas_settlement_evidence_independent_review',
    'saas_settlement_provider_auth_readiness'
  ];
  const viewAcl=await owner.query(`
    SELECT c.relname,
      has_table_privilege('ozzyl_app',c.oid,'SELECT') AS app_read
    FROM pg_class c
    WHERE c.relnamespace='public'::regnamespace AND c.relkind='v'
      AND c.relname=ANY($1::text[])
  `,[views]);
  if(viewAcl.rowCount!==4||viewAcl.rows.some(r=>r.app_read))
    throw Error('G11_056_DEALER_VIEWS_LEAKED');

  const guardNames=["dealer_enforce_territory_conflicts","dealer_lock_admin_authority","dealer_lock_member_authority","dealer_lock_signed_contract","dealer_lock_active_territory","manual_saas_distinct_reviewer","manual_saas_finance_attestation_guard","manual_saas_lock_finance_actor","manual_saas_allocation_candidate_guard","dealer_eligibility_preview_guard","manual_saas_clearing_candidate_guard","saas_manual_collection_receipt_guard","saas_manual_refund_guard","saas_subscription_entitlement_guard","saas_refund_review_case_guard","saas_settlement_proof_request_guard","saas_settlement_evidence_submission_guard","saas_settlement_evidence_review_guard"];
  const guardAcl=await owner.query(`
    SELECT p.proname,
      has_function_privilege('ozzyl_app',p.oid,'EXECUTE') AS app_execute
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname=ANY($1::text[])
  `,[guardNames]);
  if(guardAcl.rowCount!==18||guardAcl.rows.some(r=>r.app_execute))
    throw Error('G11_056_DEALER_HELPERS_LEAKED');

  const platformRole=await owner.query(`
    SELECT rolcanlogin,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,
      pg_has_role('ozzyl_app','ozzyl_dealer_platform','MEMBER') AS app_member
    FROM pg_roles WHERE rolname='ozzyl_dealer_platform'
  `);
  const role=platformRole.rows[0];
  if(platformRole.rowCount!==1||role.rolcanlogin||role.rolsuper||
      role.rolbypassrls||role.rolcreatedb||role.rolcreaterole||
      role.app_member)
    throw Error('G11_057_PLATFORM_NOLOGIN_BROKEN');
  const merchant=await owner.query(`
    SELECT has_table_privilege('ozzyl_app','public.invoices','SELECT') AS read,
      has_table_privilege('ozzyl_app','public.invoices','INSERT') AS write
  `);
  if(!merchant.rows[0]?.read||!merchant.rows[0]?.write)
    throw Error('POS_INVOICES_PRIVILEGE_REGRESSION');

  const cols=(await owner.query(`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema='public' AND table_name='marketing_consent_events'`))
    .rows.map(v=>v.column_name);
  if(!cols.includes('id')||!cols.includes('verification_ref')||
     cols.includes('event_id')||cols.includes('verification_evidence_hash'))
    throw Error('CANONICAL_054_SCHEMA_WAS_REPLACED');

  await owner.query(`
    INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
    VALUES ($1,$2,'Consent QA Owner','synthetic',now())`,
    [ownerId,'cp86-lock-owner-'+suffix+'@example.invalid']);
  await owner.query(`
    INSERT INTO shops(id,slug,name,owner_user_id,active_until)
    VALUES ($1,$2,'Consent QA',$3,now()+interval '90 days')`,
    [shopId,'cp86-lock-'+suffix,ownerId]);
  await owner.query(`
    INSERT INTO memberships(shop_id,user_id,role,active)
    VALUES ($1,$2,'OWNER',true)`,[shopId,ownerId]);
  await owner.query(`
    INSERT INTO customers(id,shop_id,name,phone,active)
    VALUES ($1,$2,'Consent QA Customer','+8801712345678',true)`,
    [customerId,shopId]);

  // Exercise the actual PG repository and consent policy, not only a raw
  // helper SQL function. Keep this source runtime import after retargeting.
  config.ownerUrl=testOwnerUrl.toString();
  config.databaseUrl=testAppUrl.toString();
  const {createPgMarketingConsentRepository}=await import('../src/marketing-consent-pg-repository.js');
  const {commandMarketingConsent}=await import('../src/marketing-consent-core.js');
  const {MARKETING_NOTICE_VERSION}=await import('../shared/marketing-consent-contract.js');
  appPool=(await import('../src/db.js')).pool;
  const scope={shopId,customerId,channel:'SMS',purpose:'PROMOTIONAL_OFFERS'};
  const actor={kind:'SHOP_OWNER',id:ownerId};
  const added=await commandMarketingConsent(createPgMarketingConsentRepository(),{
    scope,commandId:randomUUID(),decision:'OPT_IN',affirmative:true,
    expectedRevision:null,noticeVersion:MARKETING_NOTICE_VERSION
  },actor);
  if(!added.eligible||added.revision!=='1')
    throw Error('REAL_CONSENT_PG_ADAPTER_WRITE_FAILED');

  appTx=new pg.Client({connectionString:testAppUrl.toString()});
  await appTx.connect();
  // A single shared app SQL credential can issue SET LOCAL app.shop_id for
  // another tenant. Test whether it can also self-claim that tenant's valid
  // Owner UUID with no HTTP session binding. Every probe is ROLLBACK-only.
  const foreignShopId=randomUUID(),foreignOwnerId=randomUUID(),
    foreignCustomerId=randomUUID();
  await owner.query(
    "INSERT INTO users(id,email,display_name,password_hash,email_verified_at) "+
    "VALUES($1,$2,'Consent QA Foreign Owner','synthetic',now())",
    [foreignOwnerId,'cp86-foreign-owner-'+suffix+'@example.invalid']);
  await owner.query(
    "INSERT INTO shops(id,slug,name,owner_user_id,active_until) "+
    "VALUES($1,$2,'Consent QA Foreign Shop',$3,now()+interval '90 days')",
    [foreignShopId,'cp86-foreign-'+suffix,foreignOwnerId]);
  await owner.query(
    "INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",
    [foreignShopId,foreignOwnerId]);
  await owner.query(
    "INSERT INTO customers(id,shop_id,name,phone,active) "+
    "VALUES($1,$2,'Consent QA Foreign Customer','+8801712345678',true)",
    [foreignCustomerId,foreignShopId]);
  await appTx.query('BEGIN');
  try{
    await appTx.query("SELECT set_config('app.shop_id',$1,true)",[foreignShopId]);
    const foreignArgs=eventArgs('OPT_IN',1);
    foreignArgs[0]=foreignShopId;foreignArgs[1]=foreignCustomerId;
    foreignArgs[9]=foreignOwnerId;
    try{
      await appTx.query(directInsert,foreignArgs);
      crossShopForgedConsentAccepted=true;
    }catch(error){
      if(!['42501','23514'].includes(error?.code))throw error;
    }
  }finally{
    await appTx.query('ROLLBACK');
  }

  // Red-team negative control: ordinary POS SQL role has no authenticated
  // user session, yet can claim the valid Owner UUID and write OPT_IN.
  // This is a *disposable transaction*, always rolled back, so it cannot
  // affect other tests or real marketing permissions.
  await appTx.query('BEGIN');
  try{
    await appTx.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
    try{
      await appTx.query(directInsert,eventArgs('OPT_IN',2));
      forgedOwnerConsentAccepted=true;
    }catch(error){
      if(!['42501','23514'].includes(error?.code))
        throw error;
    }
  }finally{
    await appTx.query('ROLLBACK');
  }

  // An ordinary shop-scoped consent operation must not lock or inspect a
  // different shop's customer/Owner evidence through the DEFINER helper.
  await appTx.query('BEGIN');
  await appTx.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
  await denied(()=>appTx.query(
    'SELECT public.marketing_consent_lock_authority($1::uuid,$2::uuid,$3::uuid)',
    [randomUUID(),customerId,ownerId]),
    '42501','CROSS_SHOP_AUTHORITY_HELPER_DENIED');
  await appTx.query('ROLLBACK');
  // Revoke cannot overtake a consent INSERT and commit out of order.
  await appTx.query('BEGIN');
  await appTx.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
  await appTx.query(directInsert,eventArgs('REVOKE',2));
  await owner.query('BEGIN');
  await owner.query("SET LOCAL lock_timeout='220ms'");
  await denied(()=>owner.query(
    "UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",
    [shopId,ownerId]),'55P03','MEMBERSHIP_REVOKE_BLOCKED_BY_CONSENT');
  await owner.query('ROLLBACK');
  await appTx.query('COMMIT');
  await owner.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",
    [shopId,ownerId]);

  await appTx.query('BEGIN');
  await appTx.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
  await denied(()=>appTx.query(directInsert,eventArgs('OPT_IN',3)),
    '42501','REVOKED_OWNER_CANNOT_OPT_IN');
  await appTx.query('ROLLBACK');
  await owner.query(
    "UPDATE memberships SET active=true WHERE shop_id=$1 AND user_id=$2",
    [shopId,ownerId]);

  // Archival likewise cannot overtake a current consent action.
  await appTx.query('BEGIN');
  await appTx.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
  await appTx.query(directInsert,eventArgs('REVOKE',3));
  await owner.query('BEGIN');
  await owner.query("SET LOCAL lock_timeout='220ms'");
  await denied(()=>owner.query(
    "UPDATE customers SET active=false WHERE id=$1 AND shop_id=$2",
    [customerId,shopId]),'55P03','ARCHIVE_BLOCKED_BY_CONSENT');
  await owner.query('ROLLBACK');
  await appTx.query('COMMIT');
  await owner.query(
    "UPDATE customers SET active=false WHERE id=$1 AND shop_id=$2",
    [customerId,shopId]);

  await appTx.query('BEGIN');
  await appTx.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
  await denied(()=>appTx.query(directInsert,eventArgs('OPT_IN',4)),
    '23514','ARCHIVED_CUSTOMER_CANNOT_OPT_IN');
  await appTx.query('ROLLBACK');

  await appTx.query('BEGIN');
  await appTx.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
  await denied(()=>appTx.query(`
    INSERT INTO marketing_consent_events (
      shop_id,customer_id,channel,purpose,revision,command_id,
      request_fingerprint,decision,actor_kind,actor_id,
      verification_ref,source,notice_version,notice_text
    ) VALUES ($1,$2,'SMS','PROMOTIONAL_OFFERS',4,$3,
      $4,'UNSUBSCRIBE','VERIFIED_CUSTOMER',$2,$5,
      'VERIFIED_CUSTOMER_ACTION','2026-11-01-v1',
      'This is an untrusted synthetic verification claim.')`,
      [shopId,customerId,randomUUID(),'f'.repeat(64),'fake-verification-reference']),
    '42501','FORGED_VERIFIED_CUSTOMER_BLOCKED');
  await appTx.query('ROLLBACK');

  await appTx.query('BEGIN');
  await appTx.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
  await appTx.query(directInsert,eventArgs('REVOKE',4));
  await appTx.query('COMMIT');

  const count=await owner.query(
    "SELECT count(*)::int AS n,max(revision)::int AS rev FROM marketing_consent_events");
  if(count.rows[0].n!==4||count.rows[0].rev!==4)
    throw Error('CONSENT_HISTORY_REWRITE_OR_GAP');
  console.log(JSON.stringify({
    status:forgedOwnerConsentAccepted||crossShopForgedConsentAccepted
      ?'A00_CP86_CONSENT_059_ACTOR_BINDING_HOLD'
      :'A00_CP86_CONSENT_059_ACTOR_BINDING_PASS',pg18:true,
    forgedOwnerConsentAcceptedWithoutSession:forgedOwnerConsentAccepted,
    crossShopConsentAcceptedWithoutSession:crossShopForgedConsentAccepted,
    crossShopProbeTransactionRolledBack:true,
    forgedProbeTransactionRolledBack:true,
    migrationsApplied:55,migrationsReplayed:55,
    dealerTablesQuarantined:30,shopDealerForceRls:13,
    dealerViewsProtected:4,dealerHelpersProtected:18,
    dedicatedPlatformRoleNoLogin:true,merchantInvoiceGrantsIntact:true,
    canonicalIdAndVerificationRefPreserved:true,
    realPgConsentOptInPassed:true,
    membershipRevokeConcurrentBlocked:true,
    archivedCustomerConcurrentBlocked:true,
    revokedOwnerOptInDenied:true,archivedCustomerOptInDenied:true,
    forgedVerifiedCustomerDenied:true,crossShopAuthorityProbeDenied:true,
    immutableConsentEvents:4,
    outboundMessages:0,productionDatabaseMutated:false
  }));
  if(forgedOwnerConsentAccepted||crossShopForgedConsentAccepted)process.exitCode=2;
}catch(e){
  console.error(JSON.stringify({
    status:'A00_CP86_CANONICAL_059_PG18_FAIL',
    error:String(e).slice(0,1450),productionDatabaseMutated:false
  }));
  process.exitCode=1;
}finally{
  if(appPool)await appPool.end().catch(e=>{
    console.error('APP_POOL_CLEANUP_ERROR '+String(e));process.exitCode=1;
  });
  if(appTx)await appTx.end().catch(()=>undefined);
  if(owner)await owner.end().catch(()=>undefined);
  if(created){
    try{await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)');
      console.log('QA_CONSENT_DATABASE_DROPPED');}
    catch(e){console.error('QA_CONSENT_DB_CLEANUP_FAILED '+String(e));process.exitCode=1;}
  }
  await admin.end().catch(()=>undefined);
}
