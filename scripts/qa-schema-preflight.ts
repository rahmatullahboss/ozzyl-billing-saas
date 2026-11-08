/**
 * Canonical local QA schema gate. Intentionally refuses production/remote DBs.
 * Replays additive migrations, then verifies finance + stock permissions.
 */
import {config} from '../src/config.js';
import {migrate} from '../src/migrate.js';
import pg from 'pg';

const app=new URL(config.databaseUrl);
const owner=new URL(config.ownerUrl);
const allowedHost=(hostname:string)=>hostname==='127.0.0.1'||hostname==='localhost';
const databaseName=decodeURIComponent(app.pathname.slice(1));
const ownerDb=decodeURIComponent(owner.pathname.slice(1));

if(process.env.NODE_ENV==='production'||
   !allowedHost(app.hostname)||!allowedHost(owner.hostname)||
   app.port!=='55492'||owner.port!=='55492'||
   app.username!=='ozzyl_app'||owner.username!=='ozzyl_owner'||
   databaseName!==ownerDb||
   !(databaseName.startsWith('ozzyl_billing')||/^ozzyl_r08_qa_[a-f0-9]{16}$/.test(databaseName))){
  throw new Error('QA migration is restricted to the dedicated local PostgreSQL instance on loopback port 55492');
}

await migrate();
const client=new pg.Client({connectionString:config.ownerUrl});
try{
  await client.connect();
  const privileges=await client.query(
    "SELECT "+[
      "has_table_privilege('ozzyl_app','catalog_products','SELECT') AS catalog_select",
      "has_table_privilege('ozzyl_app','catalog_products','INSERT') AS catalog_insert",
      "has_column_privilege('ozzyl_app','catalog_products','stock_on_hand','UPDATE') AS catalog_stock_update",
      "has_table_privilege('ozzyl_app','stock_movements','SELECT') AS movements_select",
      "has_table_privilege('ozzyl_app','stock_movements','INSERT') AS movements_insert",
      "has_table_privilege('ozzyl_app','stock_movements','UPDATE') AS movements_update",
      "has_column_privilege('ozzyl_app','shops','default_template','UPDATE') AS template_update",
      "has_sequence_privilege('ozzyl_app','catalog_barcode_seq','USAGE') AS barcode_usage",
      "has_table_privilege('ozzyl_app','expense_categories','SELECT') AS expense_category_read",
      "has_table_privilege('ozzyl_app','expenses','INSERT') AS expense_insert",
      "has_table_privilege('ozzyl_app','expense_payments','INSERT') AS expense_payment_insert",
      "has_table_privilege('ozzyl_app','expense_payments','DELETE') AS expense_payment_delete",
      "has_table_privilege('ozzyl_app','expenses','DELETE') AS expense_delete",
      "has_table_privilege('ozzyl_app','invoice_handovers','SELECT') AS handover_read",
      "has_table_privilege('ozzyl_app','invoice_handovers','INSERT') AS handover_insert",
      "has_table_privilege('ozzyl_app','invoice_handovers','DELETE') AS handover_delete",
      "has_table_privilege('ozzyl_app','invoice_handover_lines','DELETE') AS handover_line_delete",
      "has_column_privilege('ozzyl_app','catalog_products','reserved_pieces','UPDATE') AS reserved_update"
    ].join(',')
  );
  const x=privileges.rows[0] as Record<string,boolean>;
  for(const key of ['catalog_select','catalog_insert','catalog_stock_update','movements_select','movements_insert','template_update','barcode_usage','expense_category_read','expense_insert','expense_payment_insert','handover_read','handover_insert','reserved_update']){
    if(x[key]!==true)throw new Error('QA schema missing required permission: '+key);
  }
  if(x.movements_update!==false||x.expense_payment_delete!==false||x.expense_delete!==false||x.handover_delete!==false||x.handover_line_delete!==false)throw new Error('QA financial ledger has unexpected mutation/deletion privilege');
  const rls=await client.query(
    "SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname = ANY($1::text[]) AND relkind='r'",
    [['invoices','invoice_lines','invoice_payments','catalog_products','stock_movements','expense_categories','expenses','expense_payments','invoice_handovers','invoice_handover_lines']]
  );
  if(rls.rows.length!==10||rls.rows.some(x=>!x.relrowsecurity||!x.relforcerowsecurity))
    throw new Error('QA financial/stock forced RLS is missing');
  console.log('LOCAL QA MIGRATION/PERMISSIONS PASS: PostgreSQL grants, immutable expense payments, 10 forced RLS tables');
}finally{
  await client.end().catch(()=>undefined);
}
