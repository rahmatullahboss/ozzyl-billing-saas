import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { config } from './config.js';

export async function migrate() {
  const client = new pg.Client({ connectionString: config.ownerUrl });
  await client.connect();
  try {
    const role = await client.query("SELECT 1 FROM pg_roles WHERE rolname='ozzyl_app'");
    if (!role.rowCount) {
      // Local/bootstrap only. A production role should be provisioned separately.
      const escaped = config.appPassword.replaceAll("'", "''");
      await client.query("CREATE ROLE ozzyl_app LOGIN PASSWORD '" + escaped + "' NOSUPERUSER NOBYPASSRLS");
    }
    await client.query('BEGIN');
    // Print profile migration 020 is additive. Replaying original 007 after 020
    // would shrink the 25-template CHECK and invalidate live saved designs.
    const modernProfiles=await client.query("SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='shops' AND column_name='paper_template_preferences'");
    for (const filename of ['001_init.sql','002_platform.sql','003_identity.sql','005_catalog_receipts.sql','006_stock_barcodes.sql','007_invoice_templates.sql','008_subscription_control.sql','009_google_identity.sql','010_expense_management.sql','011_retail_catalog.sql','012_product_media.sql','013_stock_intelligence.sql','014_audit_ip.sql','015_refund_records.sql','016_tax_policy.sql','020_print_profile.sql','021_invoice_discount.sql','021_order_delivery_credit.sql','022_customer_management.sql']) {
      if(modernProfiles.rowCount&&filename==='007_invoice_templates.sql')continue;
      const sql = await readFile(new URL('../sql/'+filename, import.meta.url), 'utf8');
      await client.query(sql);
    }
    await client.query('COMMIT');
    console.log('Schema migrated; financial tables use forced RLS');
  } catch(error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally { await client.end(); }
}
// Allow both TypeScript local entry and compiled Docker/production entry.
if (process.argv[1] && /(?:^|\/)migrate\.(?:ts|js)$/.test(process.argv[1])) {
  migrate().catch((error) => { console.error(error); process.exitCode=1; });
}
