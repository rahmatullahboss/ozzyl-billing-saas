/**
 * LOCAL QA recovery drill: read a dump from the dedicated synthetic-data
 * Ozzyl Billing container and restore into a NEW isolated temporary container.
 *
 * This does not create an offsite backup and does not touch production.
 * It holds the compressed dump in memory and removes the temporary container.
 */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';

if(process.env.OZZYL_RESTORE_DRILL!=='1') throw new Error('Set OZZYL_RESTORE_DRILL=1 to allow this local QA drill');
const source='ozzyl-billing-local-postgres-1';
const sourceDb=process.env.OZZYL_RESTORE_SOURCE_DB??'ozzyl_billing';
if(!['ozzyl_billing','ozzyl_billing_stock_agent_qa','ozzyl_billing_print_qa_20261106'].includes(sourceDb))throw new Error('Refusing unexpected QA source DB');
const target='ozzyl-billing-restore-'+randomBytes(5).toString('hex');
const password=randomBytes(32).toString('base64url');

type RunResult={stdout:Buffer;stderr:Buffer};
function docker(args:string[],input?:Buffer,extraEnv?:Record<string,string>):RunResult{
  const result=spawnSync('docker',args,{
    input,encoding:'buffer',timeout:60000,maxBuffer:64*1024*1024,
    env:{...process.env,...extraEnv}
  });
  if(result.status!==0||result.error){
    const error=result.stderr?.toString('utf8').slice(0,2500)||String(result.error);
    throw new Error('docker '+args.slice(0,3).join(' ')+' failed: '+error);
  }
  return {stdout:result.stdout as Buffer,stderr:result.stderr as Buffer};
}
function sqlCount(container:string,table:string,valueColumn:'total_minor'|'amount_minor'|'unit_price_minor'='total_minor'){
  // Identifiers from a fixed allowlist; table is not taken from untrusted input.
  return docker(['exec',container,'psql','-U','ozzyl_owner','-d',sourceDb,'-tA','-c',
    "SELECT count(*)::text||','||coalesce(sum("+valueColumn+"),0)::text FROM "+table]).stdout.toString('utf8').trim();
}
function sqlScalar(container:string,statement:string){
  return docker(['exec',container,'psql','-U','ozzyl_owner','-d',sourceDb,'-tA','-c',statement]).stdout.toString('utf8').trim();
}

let running=false;
try{
  // Guard against accidentally reading a similarly named production container.
  const label=docker(['inspect','-f','{{ index .Config.Labels "com.docker.compose.project" }}',source]).stdout.toString().trim();
  if(label!=='ozzyl-billing-local')throw new Error('Refusing: source container is not the isolated Ozzyl Billing QA project');
  const sourceStats={
    invoices:sqlCount(source,'invoices'),
    users:sqlScalar(source,'SELECT count(*) FROM users'),
    verifiedUsers:sqlScalar(source,'SELECT count(*) FROM users WHERE email_verified_at IS NOT NULL'),
    identityTokens:sqlScalar(source,'SELECT count(*) FROM identity_tokens'),
    shops:sqlScalar(source,'SELECT count(*) FROM shops'),
    trackedOrders:sqlScalar(source,"SELECT count(*) FROM invoices WHERE tracked_order=true"),
    trackedOrderHash:sqlScalar(source,"SELECT md5(coalesce(string_agg(id::text||':'||total_minor::text||':'||paid_minor::text||':'||delivery_stage||':'||coalesce(payment_due_on::text,''),'|' ORDER BY id),'')) FROM invoices WHERE tracked_order=true"),
    trackedPaymentBalance:sqlScalar(source,"SELECT NOT EXISTS(SELECT 1 FROM invoices i WHERE i.tracked_order AND i.paid_minor<>(SELECT coalesce(sum(p.amount_minor),0) FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id))"),
    reservedPiecesTotal:sqlScalar(source,"SELECT coalesce(sum(reserved_pieces),0)::text FROM catalog_products"),
    reservedStockIntegrity:sqlScalar(source,"SELECT NOT EXISTS(SELECT 1 FROM catalog_products WHERE reserved_pieces<0 OR reserved_pieces>stock_on_hand)"),
    handovers:sqlScalar(source,"SELECT count(*) FROM invoice_handovers"),
    handoverLines:sqlScalar(source,"SELECT count(*) FROM invoice_handover_lines"),
    handoverStateHash:sqlScalar(source,"SELECT md5(coalesce(string_agg(id::text||':'||invoice_id::text||':'||invoice_line_id::text||':'||quantity::text,'|' ORDER BY id),'')) FROM invoice_handover_lines"),
    payments:sqlCount(source,'invoice_payments','amount_minor'),
    expenseCategories:sqlScalar(source,'SELECT count(*) FROM expense_categories'),
    expenses:sqlCount(source,'expenses','amount_minor'),
    expensePaid:sqlScalar(source,'SELECT coalesce(sum(paid_minor),0)::text FROM expenses'),
    expensePayments:sqlCount(source,'expense_payments','amount_minor'),
    expenseStateHash:sqlScalar(source,"SELECT md5(coalesce(string_agg(id::text||':'||shop_id::text||':'||category_id::text||':'||amount_minor::text||':'||paid_minor::text||':'||status,'|' ORDER BY id),'')) FROM expenses"),
    expenseBalanceIntegrity:sqlScalar(source,'SELECT NOT EXISTS(SELECT 1 FROM expenses e WHERE e.paid_minor<>(SELECT coalesce(sum(p.amount_minor),0) FROM expense_payments p WHERE p.shop_id=e.shop_id AND p.expense_id=e.id))'),
    products:sqlCount(source,'catalog_products','unit_price_minor'),
    stockTotal:sqlScalar(source,'SELECT coalesce(sum(stock_on_hand),0)::text FROM catalog_products'),
    stockStateHash:sqlScalar(source,"SELECT md5(coalesce(string_agg(id::text||':'||track_stock::text||':'||stock_on_hand::text||':'||reserved_pieces::text||':'||barcode_code,'|' ORDER BY id),'')) FROM catalog_products"),
    stockMovementCount:sqlScalar(source,'SELECT count(*) FROM stock_movements'),
    stockMovementHash:sqlScalar(source,"SELECT md5(coalesce(string_agg(id::text||':'||product_id::text||':'||kind||':'||delta_pieces::text||':'||before_pieces::text||':'||after_pieces::text||':'||coalesce(handover_line_id::text,'')||':'||coalesce(reverses_id::text,''),'|' ORDER BY id),'')) FROM stock_movements"),
    stockLinkedLines:sqlScalar(source,'SELECT count(*) FROM invoice_lines WHERE product_id IS NOT NULL'),
    labelPrefsHash:sqlScalar(source,"SELECT md5(coalesce(string_agg(id::text||':'||label_width_mm::text||':'||label_height_mm::text||':'||label_gap_mm::text||':'||label_margin_mm::text||':'||label_columns::text||':'||label_page_format,'|' ORDER BY id),'')) FROM shops"),
    catalogHash:sqlScalar(source,"SELECT md5(coalesce(string_agg(id::text||':'||name||':'||active::text||':'||unit_price_minor::text,'|' ORDER BY id),'')) FROM catalog_products"),
    brandingHash:sqlScalar(source,"SELECT md5(coalesce(string_agg(id::text||':'||name||':'||receipt_address||':'||receipt_phone||':'||receipt_footer||':'||coalesce(receipt_logo_data_url,'')||':'||default_paper,'|' ORDER BY id),'')) FROM shops"),
    audit:sqlScalar(source,'SELECT count(*) FROM audit_events'),
    admins:sqlScalar(source,'SELECT count(*) FROM platform_admins'),
    renewals:sqlScalar(source,'SELECT count(*) FROM platform_subscription_audit'),
    renewalHash:sqlScalar(source,"SELECT md5(coalesce(string_agg(id::text||':'||request_hash||':'||extract(epoch from new_until)::text,'|' ORDER BY id),'')) FROM platform_subscription_audit"),
    subscriptionStateHash:sqlScalar(source,"SELECT md5(coalesce(string_agg(id::text||':'||subscription_mode||':'||subscription_kind||':'||coalesce(subscription_disabled_at::text,'')||':'||trial_days_granted::text||':'||active_until::text,'|' ORDER BY id),'')) FROM shops"),
    platformSettingsHash:sqlScalar(source,"SELECT md5(coalesce(string_agg(singleton_id::text||':'||trial_days::text||':'||billing_contact_email||':'||google_client_id,'|' ORDER BY singleton_id),'')) FROM platform_settings"),
    policyChangesCount:sqlScalar(source,'SELECT count(*) FROM platform_policy_audit'),
    policyChangesHash:sqlScalar(source,"SELECT md5(coalesce(string_agg(id::text||':'||request_hash||':'||new_mode||':'||new_disabled::text,'|' ORDER BY id),'')) FROM platform_policy_audit"),
    settingsChangesCount:sqlScalar(source,'SELECT count(*) FROM platform_settings_audit'),
    googleIdentityCount:sqlScalar(source,'SELECT count(*) FROM google_identities'),
    googleIdentityHash:sqlScalar(source,"SELECT md5(coalesce(string_agg(google_sub||':'||user_id::text||':'||email_at_link,'|' ORDER BY google_sub),'')) FROM google_identities"),
    googleConfigAuditCount:sqlScalar(source,'SELECT count(*) FROM platform_google_config_audit'),
    googleNonceCount:sqlScalar(source,'SELECT count(*) FROM google_auth_nonces'),
    googleNonceHash:sqlScalar(source,"SELECT md5(coalesce(string_agg(nonce_hash||':'||coalesce(consumed_at::text,''),'|' ORDER BY nonce_hash),'')) FROM google_auth_nonces"),
    hash:sqlScalar(source,"SELECT md5(coalesce(string_agg(id::text||':'||invoice_no::text||':'||status||':'||total_minor::text,'|' ORDER BY id),'')) FROM invoices")
  };
  const dump=docker(['exec',source,'pg_dump','-U','ozzyl_owner','-d',sourceDb,'--format=custom','--no-owner']).stdout;
  if(dump.length<500)throw new Error('Unexpectedly short PostgreSQL dump');
  docker(['run','--rm','-d','--name',target,'--network','none','-e','POSTGRES_DB='+sourceDb,
    '-e','POSTGRES_USER=ozzyl_owner','-e','POSTGRES_PASSWORD','postgres:18'],undefined,{POSTGRES_PASSWORD:password});
  running=true;
  let ready=false;
  for(let attempt=0;attempt<40;attempt++){
    const result=spawnSync('docker',['exec',target,'psql','-U','ozzyl_owner','-d',sourceDb,'-tA','-c','SELECT 1'],{timeout:5000,encoding:'utf8'});
    if(result.status===0){ready=true;break;}
    await new Promise(resolve=>setTimeout(resolve,300));
  }
  if(!ready)throw new Error('Temporary PostgreSQL restore container never became ready');
  docker(['exec','-i',target,'pg_restore','-U','ozzyl_owner','-d',sourceDb,'--no-owner','--no-acl','--exit-on-error'],dump);
  const restoredStats={
    invoices:sqlCount(target,'invoices'),
    users:sqlScalar(target,'SELECT count(*) FROM users'),
    verifiedUsers:sqlScalar(target,'SELECT count(*) FROM users WHERE email_verified_at IS NOT NULL'),
    identityTokens:sqlScalar(target,'SELECT count(*) FROM identity_tokens'),
    shops:sqlScalar(target,'SELECT count(*) FROM shops'),
    trackedOrders:sqlScalar(target,"SELECT count(*) FROM invoices WHERE tracked_order=true"),
    trackedOrderHash:sqlScalar(target,"SELECT md5(coalesce(string_agg(id::text||':'||total_minor::text||':'||paid_minor::text||':'||delivery_stage||':'||coalesce(payment_due_on::text,''),'|' ORDER BY id),'')) FROM invoices WHERE tracked_order=true"),
    trackedPaymentBalance:sqlScalar(target,"SELECT NOT EXISTS(SELECT 1 FROM invoices i WHERE i.tracked_order AND i.paid_minor<>(SELECT coalesce(sum(p.amount_minor),0) FROM invoice_payments p WHERE p.shop_id=i.shop_id AND p.invoice_id=i.id))"),
    reservedPiecesTotal:sqlScalar(target,"SELECT coalesce(sum(reserved_pieces),0)::text FROM catalog_products"),
    reservedStockIntegrity:sqlScalar(target,"SELECT NOT EXISTS(SELECT 1 FROM catalog_products WHERE reserved_pieces<0 OR reserved_pieces>stock_on_hand)"),
    handovers:sqlScalar(target,"SELECT count(*) FROM invoice_handovers"),
    handoverLines:sqlScalar(target,"SELECT count(*) FROM invoice_handover_lines"),
    handoverStateHash:sqlScalar(target,"SELECT md5(coalesce(string_agg(id::text||':'||invoice_id::text||':'||invoice_line_id::text||':'||quantity::text,'|' ORDER BY id),'')) FROM invoice_handover_lines"),
    payments:sqlCount(target,'invoice_payments','amount_minor'),
    expenseCategories:sqlScalar(target,'SELECT count(*) FROM expense_categories'),
    expenses:sqlCount(target,'expenses','amount_minor'),
    expensePaid:sqlScalar(target,'SELECT coalesce(sum(paid_minor),0)::text FROM expenses'),
    expensePayments:sqlCount(target,'expense_payments','amount_minor'),
    expenseStateHash:sqlScalar(target,"SELECT md5(coalesce(string_agg(id::text||':'||shop_id::text||':'||category_id::text||':'||amount_minor::text||':'||paid_minor::text||':'||status,'|' ORDER BY id),'')) FROM expenses"),
    expenseBalanceIntegrity:sqlScalar(target,'SELECT NOT EXISTS(SELECT 1 FROM expenses e WHERE e.paid_minor<>(SELECT coalesce(sum(p.amount_minor),0) FROM expense_payments p WHERE p.shop_id=e.shop_id AND p.expense_id=e.id))'),
    products:sqlCount(target,'catalog_products','unit_price_minor'),
    stockTotal:sqlScalar(target,'SELECT coalesce(sum(stock_on_hand),0)::text FROM catalog_products'),
    stockStateHash:sqlScalar(target,"SELECT md5(coalesce(string_agg(id::text||':'||track_stock::text||':'||stock_on_hand::text||':'||reserved_pieces::text||':'||barcode_code,'|' ORDER BY id),'')) FROM catalog_products"),
    stockMovementCount:sqlScalar(target,'SELECT count(*) FROM stock_movements'),
    stockMovementHash:sqlScalar(target,"SELECT md5(coalesce(string_agg(id::text||':'||product_id::text||':'||kind||':'||delta_pieces::text||':'||before_pieces::text||':'||after_pieces::text||':'||coalesce(handover_line_id::text,'')||':'||coalesce(reverses_id::text,''),'|' ORDER BY id),'')) FROM stock_movements"),
    stockLinkedLines:sqlScalar(target,'SELECT count(*) FROM invoice_lines WHERE product_id IS NOT NULL'),
    labelPrefsHash:sqlScalar(target,"SELECT md5(coalesce(string_agg(id::text||':'||label_width_mm::text||':'||label_height_mm::text||':'||label_gap_mm::text||':'||label_margin_mm::text||':'||label_columns::text||':'||label_page_format,'|' ORDER BY id),'')) FROM shops"),
    catalogHash:sqlScalar(target,"SELECT md5(coalesce(string_agg(id::text||':'||name||':'||active::text||':'||unit_price_minor::text,'|' ORDER BY id),'')) FROM catalog_products"),
    brandingHash:sqlScalar(target,"SELECT md5(coalesce(string_agg(id::text||':'||name||':'||receipt_address||':'||receipt_phone||':'||receipt_footer||':'||coalesce(receipt_logo_data_url,'')||':'||default_paper,'|' ORDER BY id),'')) FROM shops"),
    audit:sqlScalar(target,'SELECT count(*) FROM audit_events'),
    admins:sqlScalar(target,'SELECT count(*) FROM platform_admins'),
    renewals:sqlScalar(target,'SELECT count(*) FROM platform_subscription_audit'),
    renewalHash:sqlScalar(target,"SELECT md5(coalesce(string_agg(id::text||':'||request_hash||':'||extract(epoch from new_until)::text,'|' ORDER BY id),'')) FROM platform_subscription_audit"),
    subscriptionStateHash:sqlScalar(target,"SELECT md5(coalesce(string_agg(id::text||':'||subscription_mode||':'||subscription_kind||':'||coalesce(subscription_disabled_at::text,'')||':'||trial_days_granted::text||':'||active_until::text,'|' ORDER BY id),'')) FROM shops"),
    platformSettingsHash:sqlScalar(target,"SELECT md5(coalesce(string_agg(singleton_id::text||':'||trial_days::text||':'||billing_contact_email||':'||google_client_id,'|' ORDER BY singleton_id),'')) FROM platform_settings"),
    policyChangesCount:sqlScalar(target,'SELECT count(*) FROM platform_policy_audit'),
    policyChangesHash:sqlScalar(target,"SELECT md5(coalesce(string_agg(id::text||':'||request_hash||':'||new_mode||':'||new_disabled::text,'|' ORDER BY id),'')) FROM platform_policy_audit"),
    settingsChangesCount:sqlScalar(target,'SELECT count(*) FROM platform_settings_audit'),
    googleIdentityCount:sqlScalar(target,'SELECT count(*) FROM google_identities'),
    googleIdentityHash:sqlScalar(target,"SELECT md5(coalesce(string_agg(google_sub||':'||user_id::text||':'||email_at_link,'|' ORDER BY google_sub),'')) FROM google_identities"),
    googleConfigAuditCount:sqlScalar(target,'SELECT count(*) FROM platform_google_config_audit'),
    googleNonceCount:sqlScalar(target,'SELECT count(*) FROM google_auth_nonces'),
    googleNonceHash:sqlScalar(target,"SELECT md5(coalesce(string_agg(nonce_hash||':'||coalesce(consumed_at::text,''),'|' ORDER BY nonce_hash),'')) FROM google_auth_nonces"),
    hash:sqlScalar(target,"SELECT md5(coalesce(string_agg(id::text||':'||invoice_no::text||':'||status||':'||total_minor::text,'|' ORDER BY id),'')) FROM invoices")
  };
  const rls=sqlScalar(target,"SELECT count(*)=12 AND bool_and(relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE relname IN ('invoices','invoice_lines','invoice_payments','idempotency_keys','audit_events','catalog_products','stock_movements','expense_categories','expenses','expense_payments','invoice_handovers','invoice_handover_lines')");
  if(rls!=='t')throw new Error('Forced RLS was not restored on all 12 financial/order tables');
  if(sourceStats.expenseBalanceIntegrity!=='t'||restoredStats.expenseBalanceIntegrity!=='t')throw new Error('Expense payments must equal recorded paid balances');
  if(sourceStats.trackedPaymentBalance!=='t'||restoredStats.trackedPaymentBalance!=='t')throw new Error('Tracked order paid amount differs from collected payment events');
  if(sourceStats.reservedStockIntegrity!=='t'||restoredStats.reservedStockIntegrity!=='t')throw new Error('Restored reserved stock exceeds physical stock');
  for(const key of Object.keys(sourceStats) as (keyof typeof sourceStats)[]){
    if(restoredStats[key]!==sourceStats[key])throw new Error('Restore mismatch: '+key);
  }
  console.log(JSON.stringify({status:'PASS',scope:'isolated LOCAL QA',source:'ozzyl-billing-local',
    verifiedMetrics:Object.keys(sourceStats).length,rls:'FORCED',compressedDumpBytes:dump.byteLength,
    sourceStats,restoredStats,offsiteBackup:false},null,2));
}finally{
  if(running)try{docker(['rm','-f',target]);}catch(e){console.error('Unable to remove ephemeral restore container',String(e));}
}
