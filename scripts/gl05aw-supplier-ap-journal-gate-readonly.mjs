/**
 * GL05AW — Supplier AP source-to-GL admission audit (READ ONLY).
 * Does not create or authorize journal posts, source mappings, or bank payouts.
 */
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const whole=/^(0|[1-9][0-9]*)$/;
const readCount=(x,k,max)=>{
 if(typeof x!=='string'||!whole.test(x)||BigInt(x)>max)
  throw Error('GL05AW_INVALID_BOUNDED_COUNT_'+k);
 return BigInt(x);
};

export function evaluateSupplierApJournalGate(f){
 assert.ok(f&&typeof f==='object'&&!Array.isArray(f),'GL05AW_MISSING_FACTS');
 const caps={receipts:101n,payables:101n,payments:1001n,returns:1001n,
  journals:10001n,apNamedJournals:10001n,apNamedFunctions:101n,mappingRows:101n,currentValidApMappingShops:101n};
 const ns=Object.fromEntries(Object.entries(caps).map(([k,v])=>[k,readCount(f[k],k,v)]));
 for(const k of ['journalForceRls','payableForceRls','appJournalInsert','appJournalSelect',
 'approvedApMappingSlot','approvedApPostingContract','sourceChecksumMatched',
 'appHealthy','postgresHealthy']){
  if(typeof f[k]!=='boolean')throw Error('GL05AW_INVALID_EVIDENCE_'+k);
 }
 const reasons=[];
 if(!f.appHealthy||!f.postgresHealthy)reasons.push('UNHEALTHY_RUNTIME');
 if(!f.sourceChecksumMatched)reasons.push('SOURCE_OR_SCHEMA_VERSION_NOT_ADMITTED');
 if(!f.journalForceRls||!f.payableForceRls||f.appJournalInsert||f.appJournalSelect)
  reasons.push('GL_OR_AP_ROLE_BOUNDARY_UNSAFE');
 if(ns.currentValidApMappingShops===0n)reasons.push('NO_LIVE_VALID_SUPPLIER_AP_LIABILITY_MAPPING');
 if(!f.approvedApMappingSlot)reasons.push('NO_APPROVED_SUPPLIER_AP_LIABILITY_MAPPING');
 if(ns.currentValidApMappingShops>0n)reasons.push('CONFIGURED_MAPPING_IS_NOT_ACCOUNTING_APPROVAL');
 if(!f.approvedApPostingContract)reasons.push('NO_SOURCE_LOCKED_AP_POSTING_CONTRACT');
 if(f.privateCandidatePresent===true)reasons.push('PRIVATE_ENGINE_INSTALLED_NO_APP_POSTING_ADMISSION');
 if(ns.receipts===0n||ns.payables===0n)reasons.push('NO_RECORDED_AP_SOURCE_FOR_REAL_RECONCILIATION');
 if(ns.receipts>100n||ns.payables>100n||ns.payments>1000n||
  ns.returns>1000n||ns.journals>10000n||ns.apNamedJournals>10000n)
  reasons.push('BOUNDED_SOURCE_AUDIT_OVERFLOW');
 if(ns.apNamedJournals>0n)reasons.push('AP_LIKE_JOURNAL_REQUIRES_INDEPENDENT_PROVENANCE');
 if(ns.apNamedFunctions>0n)reasons.push('AP_NAMED_FUNCTION_REQUIRES_INDEPENDENT_REVIEW');
 reasons.push('AP_JOURNAL_RECEIPT_AND_BANK_PAYOUT_NOT_INDEPENDENTLY_ATTESTED');
 return {
  mode:'SUPPLIER_AP_JOURNAL_READINESS_READONLY',
  status:'NO_GO',releaseGateBlocked:true,apJournalVerified:false,
  apBankDisbursementVerified:false,apInventorySourceCovered:false,
  canPostJournal:false,
  boundedObservation:{
   receipts:ns.receipts.toString(),payables:ns.payables.toString(),
   recordedPayments:ns.payments.toString(),returns:ns.returns.toString(),
   allJournals:ns.journals.toString(),apNamedJournals:ns.apNamedJournals.toString(),
   apNamedFunctions:ns.apNamedFunctions.toString(),
   mappingRevisionsWithApSlot:ns.mappingRows.toString(),
   currentValidApMappingShops:ns.currentValidApMappingShops.toString()
  },reasons
 };
}

const docker=args=>execFileSync('docker',args,{
 cwd:root,timeout:30000,encoding:'utf8',maxBuffer:2e6,
 stdio:['ignore','pipe','pipe']}).trim();
export async function collectLiveSupplierApFacts(){
 const app=JSON.parse(docker(['inspect','ozzyl-billing-app-1']))[0];
 const pg=JSON.parse(docker(['inspect','ozzyl-billing-postgres-1']))[0];
 const manifest=readFileSync(resolve(root,'src/migration-manifest.ts'),'utf8');
 const liveBases=[['271','285_g15_shop_offline_draft_optin.sql'],
  ['272','286_gl_supplier_ap_liability_mapping_config_only.sql'],
  ['273','287_gl_verified_original_purchase_ap_post_restricted.sql'],
   ['274','288_gl_grn_ap_journal_readback_readonly.sql'],
   ['275','289_shop_owner_subscription_lifecycle_readonly.sql'],
   ['276','290_platform_plan_renewal_evidence_readonly.sql'],
   ['277','291_gl_recompute_original_grn_ap_source_digest_readonly.sql'],
    ['278','292_gl_recompute_grn_ap_journal_receipt_readonly.sql'],
    ['279','293_platform_subscription_manual_receipt_binding.sql'],
    ['280','294_gl_grn_ap_adjustment_recorded_source_readonly.sql'],
    ['281','295_gl_grn_ap_supplier_return_carrying_cost_readonly.sql'],
    ['282','296_platform_subscription_package_feature_policy.sql'],
    ['283','297_owner_subscription_package_evidence_readonly.sql'],
    ['284','298_owner_subscription_latest_activation_evidence_readonly.sql'],
    ['285','299_gl_supplier_ap_private_cash_return_refund_engines.sql'],
    ['286','300_gl_supplier_ap_source_to_journal_reconcile_readonly.sql']];
 const expectedSha=Object.fromEntries(liveBases.map(([n,file])=>[n,
  createHash('sha256').update(readFileSync(resolve(root,'sql/'+file))).digest('hex')]));
 const sql=[
  'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;',
  'SELECT json_build_object(',
  " 'migrations',(SELECT count(*)::text FROM public.schema_migrations),",
  " 'lastMigrationFile',(SELECT filename FROM public.schema_migrations ORDER BY filename DESC LIMIT 1),",
  " 'lastMigrationChecksum',(SELECT checksum FROM public.schema_migrations ORDER BY filename DESC LIMIT 1),",
  " 'receipts',(SELECT count(*)::text FROM (SELECT id FROM public.purchase_receipts LIMIT 101) t),",
  " 'payables',(SELECT count(*)::text FROM (SELECT id FROM public.purchase_payables LIMIT 101) t),",
  " 'payments',(SELECT count(*)::text FROM (SELECT id FROM public.purchase_supplier_payments LIMIT 1001) t),",
  " 'returns',(SELECT count(*)::text FROM (SELECT id FROM public.purchase_supplier_returns LIMIT 1001) t),",
  " 'journals',(SELECT count(*)::text FROM (SELECT id FROM public.gl_journal_entries LIMIT 10001) t),",
  " 'apNamedJournals',(SELECT count(*)::text FROM (SELECT id FROM public.gl_journal_entries",
  "  WHERE source_kind ~ '(SUPPLIER|PAYABLE|PURCHASE)' LIMIT 10001) t),",
  " 'apNamedFunctions',(SELECT count(*)::text FROM (SELECT p.oid FROM pg_catalog.pg_proc p",
  "  JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'",
  "  AND p.proname ~ '^g17_.*(supplier|payable|purchase_ap|grn_ap).*' LIMIT 101) t),",
  " 'mappingRows',(SELECT count(*)::text FROM (SELECT revision",
  "  FROM public.gl_payment_mapping_revisions",
  "  WHERE slots ? 'SUPPLIER_AP_PAYABLE' LIMIT 101) t),",
  " 'currentValidApMappingShops',(SELECT count(*)::text FROM (SELECT 1 FROM (",
  "  SELECT DISTINCT ON (shop_id) shop_id,slots FROM public.gl_payment_mapping_revisions",
  "  ORDER BY shop_id,revision DESC) m JOIN public.gl_chart_accounts a",
  "  ON a.shop_id=m.shop_id AND a.id=(CASE WHEN",
  "  COALESCE(pg_input_is_valid(m.slots->'SUPPLIER_AP_PAYABLE'->>'accountId','uuid'),false)",
  "  THEN (m.slots->'SUPPLIER_AP_PAYABLE'->>'accountId')::uuid ELSE NULL END)",
  "  WHERE a.active AND a.kind='LIABILITY'",
  "  AND a.revision::text=m.slots->'SUPPLIER_AP_PAYABLE'->>'accountRevision'",
  "  LIMIT 101) t),",
  " 'journalForceRls',(SELECT relforcerowsecurity FROM pg_catalog.pg_class",
  "  WHERE oid='public.gl_journal_entries'::regclass),",
  " 'payableForceRls',(SELECT relforcerowsecurity FROM pg_catalog.pg_class",
  "  WHERE oid='public.purchase_payables'::regclass),",
  " 'appJournalInsert',pg_catalog.has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT'),",
  " 'appJournalSelect',pg_catalog.has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT'),",
  " 'privateCandidatePresent',pg_catalog.to_regprocedure('public.g17_post_supplier_cash_refund_candidate(uuid,uuid)') IS NOT NULL",
  ')::text;',
  'COMMIT;'
 ].join('\n');
 const raw=docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
  '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',sql]);
 const row=raw.split('\n').find(x=>x.startsWith('{'));
 if(!row)throw Error('GL05AW_NO_READONLY_PROOF');
 const result=JSON.parse(row);
 return {
  ...result,
  // DDL and historical/valid current mapping do not prove merchant approval.
  approvedApMappingSlot:false,
  approvedApPostingContract:false,
  privateCandidatePresent:result.privateCandidatePresent===true,
  // A later source/migration change requires independent re-review.
  sourceChecksumMatched:liveBases.some(([n,file])=>
    result.migrations===n&&result.lastMigrationFile===file&&
    result.lastMigrationChecksum===expectedSha[n]&&
    manifest.includes("'"+file+"'")),
  appHealthy:app.State?.Health?.Status==='healthy',
  postgresHealthy:pg.State?.Health?.Status==='healthy'
 };
}

if(process.argv.includes('--live-readonly')){
 if(process.argv.slice(2).length!==1)throw Error('GL05AW_UNSUPPORTED_ARG');
 const facts=await collectLiveSupplierApFacts();
 const report=evaluateSupplierApJournalGate(facts);
 process.stdout.write(JSON.stringify({...report,liveSchemaMigrations:facts.migrations,
  readOnly:true,liveProductionWrites:0,scope:'BOUNDED_AGGREGATES_NO_PII'})+'\n');
 process.exitCode=2; // Expected NO_GO: never suitable as a release approval.
}
,false)",
  "  THEN (m.slots->'SUPPLIER_AP_PAYABLE'->>'accountId')::uuid ELSE NULL END)",
  "  WHERE a.active AND a.kind='LIABILITY'",
  "  AND a.revision::text=m.slots->'SUPPLIER_AP_PAYABLE'->>'accountRevision'",
  "  LIMIT 101) t),"
  " 'journalForceRls',(SELECT relforcerowsecurity FROM pg_catalog.pg_class",
  "  WHERE oid='public.gl_journal_entries'::regclass),",
  " 'payableForceRls',(SELECT relforcerowsecurity FROM pg_catalog.pg_class",
  "  WHERE oid='public.purchase_payables'::regclass),",
  " 'appJournalInsert',pg_catalog.has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT'),",
  " 'appJournalSelect',pg_catalog.has_table_privilege('ozzyl_app','public.gl_journal_entries','SELECT'),",
  " 'privateCandidatePresent',pg_catalog.to_regprocedure('public.g17_post_supplier_cash_refund_candidate(uuid,uuid)') IS NOT NULL",
  ')::text;',
  'COMMIT;'
 ].join('\n');
 const raw=docker(['exec','ozzyl-billing-postgres-1','psql','-X','-qAt',
  '-v','ON_ERROR_STOP=1','-U','ozzyl_owner','-d','ozzyl_billing','-c',sql]);
 const row=raw.split('\n').find(x=>x.startsWith('{'));
 if(!row)throw Error('GL05AW_NO_READONLY_PROOF');
 const result=JSON.parse(row);
 return {
  ...result,
  approvedApMappingSlot:liveBases.some(([n])=>n===result.migrations&&Number(n)>=272)&&
    mapping.includes("'SUPPLIER_AP_PAYABLE'"),
  approvedApPostingContract:false,
  privateCandidatePresent:result.privateCandidatePresent===true,
  // A later source/migration change requires independent re-review.
  sourceChecksumMatched:liveBases.some(([n,file])=>
    result.migrations===n&&result.lastMigrationFile===file&&
    result.lastMigrationChecksum===expectedSha[n]&&
    manifest.includes("'"+file+"'")),
  appHealthy:app.State?.Health?.Status==='healthy',
  postgresHealthy:pg.State?.Health?.Status==='healthy'
 };
}

if(process.argv.includes('--live-readonly')){
 if(process.argv.slice(2).length!==1)throw Error('GL05AW_UNSUPPORTED_ARG');
 const facts=await collectLiveSupplierApFacts();
 const report=evaluateSupplierApJournalGate(facts);
 process.stdout.write(JSON.stringify({...report,liveSchemaMigrations:facts.migrations,
  readOnly:true,liveProductionWrites:0,scope:'BOUNDED_AGGREGATES_NO_PII'})+'\n');
 process.exitCode=2; // Expected NO_GO: never suitable as a release approval.
}
