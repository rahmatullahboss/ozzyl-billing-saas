#!/usr/bin/env node
// Verify one encrypted pilot backup by full restore into a disposable isolated PostgreSQL 18 container.
// Run: node --env-file=.env.pilot scripts/pilot-restore-check.mjs backups/pilot/FILE.pgc.gcm
import {randomBytes,createDecipheriv} from 'node:crypto';
import {readFile,stat} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {OPENING_RESTORE_MARKER,verifyOpeningRestore} from './gl04-opening-restore-proof.mjs';

const filename=process.argv[2];
if(!filename||!filename.endsWith('.pgc.gcm'))throw new Error('Provide encrypted .pgc.gcm backup path');
const key=Buffer.from(process.env.BILLING_BACKUP_KEY_B64??process.env.PILOT_BACKUP_KEY_B64??'','base64');
if(key.length!==32)throw new Error('PILOT_BACKUP_KEY_B64 must be a separate 32-byte Base64 key');
if((await stat(filename)).size>256*1024*1024)throw new Error('Pilot restore check limit 256 MiB (use streaming restore for larger files)');
const payload=await readFile(filename);
if(payload.subarray(0,8).toString('ascii')!=='OZZYLB1!'||payload.length<40)throw new Error('Invalid encrypted backup header');
const decryptor=createDecipheriv('aes-256-gcm',key,payload.subarray(8,20));
decryptor.setAuthTag(payload.subarray(payload.length-16));
const sqlDump=Buffer.concat([decryptor.update(payload.subarray(20,payload.length-16)),decryptor.final()]);
if(sqlDump.length<100)throw new Error('Invalid dump length');
const name='ozzyl-billing-check-'+randomBytes(5).toString('hex');
const password=randomBytes(24).toString('hex');
function run(args,input){
  const out=spawnSync('docker',args,{encoding:'buffer',input,timeout:60000,maxBuffer:8*1024*1024});
  if(out.error||out.status!==0)throw new Error('Docker restore check failed: '+String(out.stderr||out.error).slice(0,550));
  return out.stdout?.toString('utf8').trim()??'';
}
let created=false;
try{
  run(['run','-d','--rm','--network','none','--name',name,
    '-e','POSTGRES_DB=ozzyl_billing','-e','POSTGRES_USER=ozzyl_owner',
    '-e','POSTGRES_PASSWORD='+password,'postgres:18']);
  created=true;
  let ready=false;
  for(let attempt=0;attempt<35;attempt++){
    const status=spawnSync('docker',['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c','SELECT 1'],{timeout:3000,encoding:'utf8'});
    if(status.status===0){ready=true;break;}
    await new Promise(done=>setTimeout(done,300));
  }
  if(!ready)throw new Error('Disposable PostgreSQL did not become ready');
  // pg_dump --no-owner still includes explicit merchant app grants. Restoring
  // with --no-acl silently strips all runtime permissions while passing the
  // old table-count-only check. Precreate cluster-scoped roles with THROWAWAY
  // credentials, then restore the real role ACLs from the authenticated dump.
  run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
    '-v','ON_ERROR_STOP=1','-c',
    "CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD 'DISPOSABLE_RESTORE_QA_LOGIN_ONLY'"]);
  run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
    '-v','ON_ERROR_STOP=1','-c',
    "CREATE ROLE ozzyl_cash_refund_executor NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS"]);
  // PostgreSQL roles are cluster-global and are not included in pg_dump.
  // Recreate restricted, NOLOGIN placeholders so the actual 040–064 SQL
  // policies and ACL grants can be restored without --no-acl or owner bypass.
  // These are deliberately NOT usable login credentials.
  for(const role of [
    'ozzyl_dealer_platform','ozzyl_auth_session_writer',
    'ozzyl_auth_control_writer','ozzyl_consent_writer',
    'ozzyl_coupon_writer','ozzyl_domain_control_writer',
    'ozzyl_cash_refund_login','ozzyl_dealer_platform_login',
    'ozzyl_auth_session_login','ozzyl_auth_control_login','ozzyl_consent_login',
    // Roles introduced by newer commerce/G16/SMS migrations. Only NOLOGIN
    // placeholders in this isolated PostgreSQL; never production grants.
    'ozzyl_commerce_capability_writer','ozzyl_commerce_capability_login',
    'ozzyl_exchange_writer',
    'ozzyl_g16_authority_reader','ozzyl_g16_bill_poster',
    'ozzyl_g16_correction_writer','ozzyl_g16_executor',
    'ozzyl_g16_expiry_executor','ozzyl_g16_pharmacy_claim_attr_writer',
    'ozzyl_g16_pharmacy_verifier','ozzyl_g16_refund_allocation_writer',
    'ozzyl_g16_shift_handover_writer','ozzyl_g16_supplier_cash_writer',
    'ozzyl_marketing_writer','ozzyl_pos_sms_admin','ozzyl_pos_sms_dispatcher',
    'ozzyl_dealer_commission_runtime','ozzyl_dealer_public_ingress',
    // HR migrations 304–328: restore actual grants, never production login secrets.
    'ozzyl_hr_entitlement_login','ozzyl_hr_entitlement_writer',
    'ozzyl_hr_leave_decision_writer','ozzyl_hr_leave_login',
    'ozzyl_hr_payroll_login','ozzyl_hr_payroll_writer',
    'ozzyl_hr_roster_login','ozzyl_hr_roster_writer',
    // REST09 SQL348 introduces a restricted NOLOGIN refund GL poster.
    'ozzyl_restaurant_refund_poster'
  ]){
    run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
      '-v','ON_ERROR_STOP=1','-c',
      'CREATE ROLE '+role+' NOLOGIN NOINHERIT NOSUPERUSER '+
      'NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS']);
  }
  run(['exec','-i',name,'pg_restore','-U','ozzyl_owner','-d','ozzyl_billing','--no-owner','--exit-on-error'],sqlDump);
  const roleAcl=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
    "SELECT (has_table_privilege('ozzyl_app','public.invoices','SELECT') AND "+
    "has_table_privilege('ozzyl_app','public.invoice_lines','SELECT') AND "+
    "has_table_privilege('ozzyl_app','public.invoice_payments','SELECT') AND "+
    "NOT (SELECT rolsuper OR rolbypassrls OR rolcreaterole FROM pg_roles WHERE rolname='ozzyl_app'))::text"]);
  if(roleAcl!=='true'&&roleAcl!=='t')throw new Error('Restored app role grants or least-privilege attributes are invalid');
  // Conditional forward-schema recovery checks: historical snapshots before
  // 039 legitimately have no supplier receivable tables.
  const supplierVersion=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
    "SELECT to_regclass('public.purchase_supplier_return_allocations') IS NOT NULL"]);
  if(supplierVersion==='t'){
    const supplierAcl=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
      "SELECT has_table_privilege('ozzyl_app','public.purchase_payables','SELECT') "+
      "AND has_table_privilege('ozzyl_app','public.purchase_supplier_return_allocations','SELECT') "+
      "AND has_table_privilege('ozzyl_app','public.purchase_supplier_refund_receivables','SELECT') "+
      "AND has_table_privilege('ozzyl_app','public.purchase_supplier_credit_note_events','SELECT') "+
      "AND has_table_privilege('ozzyl_app','public.purchase_supplier_refund_receipts','SELECT')"]);
    if(supplierAcl!=='t')throw new Error('039 supplier read-only privileges were lost during recovery');
    const supplierRls=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
      "SELECT count(*)=4 AND bool_and(relrowsecurity AND relforcerowsecurity) "+
      "FROM pg_class WHERE relkind='r' AND relname IN "+
      "('purchase_supplier_return_allocations','purchase_supplier_refund_receivables',"+
      "'purchase_supplier_credit_note_events','purchase_supplier_refund_receipts')"]);
    if(supplierRls!=='t')throw new Error('039 FORCE RLS was lost during recovery');
    const securityFunction=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
      "SELECT count(*)=2 AND NOT bool_or(has_function_privilege('ozzyl_app',p.oid,'EXECUTE')) "+
      "FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace "+
      "WHERE n.nspname='public' AND p.proname IN "+
      "('confirm_physical_cash_refund','assert_cash_refund_owner')"]);
    if(securityFunction!=='t')throw new Error('038 cash-refund executor boundary was lost in recovery');
  }
  const integrity=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
    "SELECT (SELECT count(*) FROM invoices)::text||' invoices; '||(SELECT count(*) FROM invoice_payments)::text||' payments; '||(SELECT count(*) FROM shops)::text||' shops'"]);
  const expenseTableCount=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
    "SELECT count(*) FROM pg_class WHERE relname IN ('expense_categories','expenses','expense_payments') AND relkind='r'"]);
  if(expenseTableCount!=='0'&&expenseTableCount!=='3')throw new Error('Partial expense schema was restored');
  const customersRestored=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
    "SELECT to_regclass('public.customers') IS NOT NULL"]);
  if(process.env.BILLING_EXPECT_CUSTOMERS==='1'&&customersRestored!=='t')throw new Error('Customer directory missing from expected release backup');
  const customerPresent=customersRestored==='t';
  const expectedRls=(expenseTableCount==='3'?9:6)+(customerPresent?1:0);
  const rls=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
    "SELECT count(*) FILTER(WHERE relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE relname IN ('invoices','invoice_lines','invoice_payments','idempotency_keys','audit_events','catalog_products','expense_categories','expenses','expense_payments','customers')"]);
  if(rls!==String(expectedRls))throw new Error('Financial forced RLS policies not preserved');
  // 030 is an additive, post-2026-11-09 purchase-draft release. Old backups may
  // legitimately predate it; once any purchase table exists all 3 must be FORCE RLS.
  const purchaseSchema=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
    "SELECT count(*)::text||':'||count(*) FILTER(WHERE relrowsecurity AND relforcerowsecurity)::text FROM pg_class WHERE relkind='r' AND relname IN ('retail_suppliers','purchase_orders','purchase_order_lines')"]);
  if(purchaseSchema!=='0:0'&&purchaseSchema!=='3:3')
    throw new Error('Supplier/Purchase tables missing or restored without FORCE RLS');
  if(purchaseSchema==='3:3'){
    const purchaseIntegrity=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
      "SELECT NOT EXISTS(SELECT 1 FROM purchase_orders o LEFT JOIN retail_suppliers s ON s.shop_id=o.shop_id AND s.id=o.supplier_id WHERE s.id IS NULL)"]);
    if(purchaseIntegrity!=='t')throw new Error('Supplier/Purchase tenant FK integrity missing');
  }
  if(customerPresent){
    const customerRls=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
      "SELECT count(*)=1 AND bool_and(relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE relname='customers'"]);
    if(customerRls!=='t')throw new Error('Restored customer directory is not FORCE RLS protected');
    const customerSchema=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
      "SELECT count(*)=4 FROM information_schema.columns WHERE table_schema='public' AND table_name='invoices' AND column_name IN ('customer_id','customer_name','customer_phone','customer_address')"]);
    if(customerSchema!=='t')throw new Error('Restored invoice customer identity columns incomplete');
    const identity=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
      "SELECT count(*)::text||' customers; '||(SELECT count(*) FROM invoices WHERE customer_id IS NOT NULL)::text||' linked invoices' FROM customers"]);
    if(!identity.includes('customers'))throw new Error('Customer integrity evidence missing');
  }
  let expenseIntegrity='legacy pre-expense schema';
  if(expenseTableCount==='3'){
    expenseIntegrity=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
      "SELECT count(*)::text||' expenses; '||coalesce(sum(paid_minor),0)::text||' paid poisha' FROM expenses"]);
    const balanced=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing','-tA','-c',
      "SELECT NOT EXISTS(SELECT 1 FROM expenses e WHERE e.paid_minor<>(SELECT coalesce(sum(p.amount_minor),0) FROM expense_payments p WHERE p.shop_id=e.shop_id AND p.expense_id=e.id))"]);
    if(balanced!=='t')throw new Error('Restored expense and payment balances disagree');
  }
  // Forward-only 064 backups must retain all three separated identity/consent
  // privileges. The ordinary POS role remains unable to insert sessions,
  // create an Owner membership or forge a consent event.
  const auth064=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
    '-tA','-v','ON_ERROR_STOP=1','-c',
    "SELECT count(*) FROM schema_migrations WHERE filename='064_membership_row_lock_anchor.sql'"]);
  if(auth064==='1'){
    const acl=run(['exec',name,'psql','-U','ozzyl_owner','-d','ozzyl_billing',
      '-tA','-v','ON_ERROR_STOP=1','-c',`SELECT (
        NOT has_any_column_privilege('ozzyl_app','public.sessions','INSERT')
        AND NOT has_any_column_privilege('ozzyl_app','public.memberships','INSERT')
        AND NOT has_column_privilege('ozzyl_app','public.memberships','active','UPDATE')
        AND has_column_privilege('ozzyl_app','public.memberships','auth_lock_anchor','UPDATE')
        AND NOT has_any_column_privilege('ozzyl_app','public.marketing_consent_events','INSERT')
        AND NOT pg_has_role('ozzyl_app','ozzyl_auth_session_writer','MEMBER')
        AND NOT pg_has_role('ozzyl_app','ozzyl_auth_control_writer','MEMBER')
        AND NOT pg_has_role('ozzyl_app','ozzyl_consent_writer','MEMBER')
        AND (
          SELECT count(*)=4 AND bool_and(NOT rolcanlogin AND
            NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole)
          FROM pg_roles WHERE rolname IN (
            'ozzyl_dealer_platform','ozzyl_auth_session_writer',
            'ozzyl_auth_control_writer','ozzyl_consent_writer')
        )
      )::text`]);
    if(acl!=='t'&&acl!=='true')throw Error('064 restored auth/consent privilege integrity failed');
  }
  const opening=verifyOpeningRestore(q=>run(['exec',name,'psql','-X','-qAt','-U','ozzyl_owner','-d','ozzyl_billing','-v','ON_ERROR_STOP=1','-c',q]));
  console.log(OPENING_RESTORE_MARKER+JSON.stringify(opening));
  console.log('RESTORE PASS in fresh network-isolated PostgreSQL 18:',integrity,'RLS '+expectedRls+'/'+expectedRls,expenseIntegrity,'app-grants PASS');
}finally{
  if(created){
    const stop=spawnSync('docker',['rm','-f',name],{encoding:'utf8',timeout:15000});
    if(stop.status!==0)console.error('Could not remove isolated restore container; inspect manually:',name);
  }
}
