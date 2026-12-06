/** GL05X source-only production GL reversal readiness census.
 * No invoice/merchant IDs, no customer data and NO SQL mutation.
 * Local trusted host only; no HTTP access or credential printing.
 */
import {hostname} from 'node:os';
import {spawnSync} from 'node:child_process';
if(hostname()!=='pcare'||process.env.GITHUB_ACTIONS||process.env.CODESPACES)
 throw Error('LOCAL_PCARE_ONLY');
const sql=`
BEGIN READ ONLY;
SELECT json_build_object(
 'invoices',(SELECT count(*) FROM public.invoices),
 'saleStockMovements',(SELECT count(*) FROM public.stock_movements WHERE kind='SALE'),
 'returnStockMovements',(SELECT count(*) FROM public.stock_movements WHERE kind IN('RETURN','REFUND')),
 'bookedSaleCogs',(SELECT count(*) FROM public.gl_journal_entries WHERE source_kind='SALE_COGS_VERIFIED'),
 'allGlJournals',(SELECT count(*) FROM public.gl_journal_entries),
 'glAuditRows',(SELECT count(*) FROM public.gl_journal_source_audit),
 'trackedFullReturnDocs',(SELECT count(*) FROM public.invoice_order_returns),
 'partialReturnDocs',(SELECT count(*) FROM public.invoice_order_partial_returns),
 'recordedRefundRows',(SELECT count(*) FROM public.refund_records),
 'cashRefundPayouts',(SELECT count(*) FROM public.cash_refund_payouts),
 'appCanPostOriginalCogs',
    has_function_privilege('ozzyl_app','public.g17_post_verified_cogs_engine(uuid,uuid)','EXECUTE'),
 'appCanInsertJournal',
    has_table_privilege('ozzyl_app','public.gl_journal_entries','INSERT')
);
ROLLBACK;`;
const p=spawnSync('docker',['exec','ozzyl-billing-postgres-1','psql',
 '-X','-qAt','-v','ON_ERROR_STOP=1','-U','ozzyl_owner',
 '-d','ozzyl_billing','-c',sql],
 {encoding:'utf8',timeout:16000,maxBuffer:1024*1024});
if(p.error||p.status!==0)throw Error('GL05X_READ_ONLY_SOURCE_INVENTORY_FAILED');
const line=p.stdout.trim().split('\n').find(x=>x.trim().startsWith('{'));
if(!line)throw Error('GL05X_READ_ONLY_SOURCE_INVENTORY_MISSING');
const counts=JSON.parse(line);
const required=['invoices','saleStockMovements','returnStockMovements','bookedSaleCogs',
 'allGlJournals','glAuditRows','trackedFullReturnDocs','partialReturnDocs',
 'recordedRefundRows','cashRefundPayouts'];
if(required.some(k=>!Number.isSafeInteger(counts[k])||counts[k]<0))
 throw Error('GL05X_READ_ONLY_SOURCE_INVENTORY_MALFORMED');
if(counts.appCanPostOriginalCogs!==false||counts.appCanInsertJournal!==false)
 throw Error('GL05X_FINANCIAL_LEAST_PRIVILEGE_DRIFT');
const actualReturnDocs=counts.trackedFullReturnDocs+counts.partialReturnDocs;
const dataReady=counts.bookedSaleCogs>0&&counts.glAuditRows>0&&
 actualReturnDocs>0&&counts.returnStockMovements>0;
console.log(JSON.stringify({
 status:'GL05X_READ_ONLY_SOURCE_INVENTORY_PASS',counts,
 merchantReturnReversalSourceDataReady:dataReady,
 noReturnSourceSyntheticPosting:!dataReady,
 externalSettlementEvidenceVerified:false,
 normalAppPostingEnabled:false,
 financialMutation:false
}));
