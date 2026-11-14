import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import pg from 'pg';
import {config} from './config.js';
import {MIGRATION_FILES,legacyBaselineEnd,assertMigrationPrefix,assertMigrationNamespaceCompatible,MigrationHistoryError,type LegacyMarkers} from './migration-manifest.js';

/**
 * Transactional, owner-only schema migration engine. Every file is identified by
 * its immutable content checksum. A legacy release predating the tracking table
 * is baselined only after checking the expected current Retail/Customer markers.
 * Concurrency uses one PostgreSQL transaction-scoped advisory lock.
 */
export async function migrate():Promise<void>{
  const client=new pg.Client({connectionString:config.ownerUrl});
  await client.connect();
  let begun=false;
  try{
    await client.query('BEGIN');begun=true;
    // Same lock for every deployment / QA migrator on this database.
    await client.query('SELECT pg_advisory_xact_lock(2026,1106)');
    const role=await client.query("SELECT 1 FROM pg_roles WHERE rolname='ozzyl_app'");
    if(!role.rowCount){
      // Bootstrap only. Owner credential is not passed to browser/application.
      const escaped=config.appPassword.replaceAll("'","''");
      await client.query("CREATE ROLE ozzyl_app LOGIN PASSWORD '"+escaped+"' NOSUPERUSER NOBYPASSRLS");
    }
    const existed=await client.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present");
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations(
      filename TEXT PRIMARY KEY,
      checksum TEXT NOT NULL CHECK(checksum ~ '^[a-f0-9]{64}$'),
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      baselined BOOLEAN NOT NULL DEFAULT false
    )`);
    // No application role grants on the migration control table. Startup/admin
    // migrations always use DATABASE_OWNER_URL.
    const scripts=await Promise.all(MIGRATION_FILES.map(async filename=>{
      const sql=await readFile(new URL('../sql/'+filename,import.meta.url),'utf8');
      return {filename,sql,checksum:createHash('sha256').update(sql).digest('hex')};
    }));
    const history=await client.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename');
    const recorded=new Map<string,string>(history.rows.map(r=>[r.filename,r.checksum]));
    // CP80: enforce pinned, immutable POSNEXT/Dealer version namespace
    // *before any historical SQL baseline, checksum replay, or new DDL*.
    // A Dealer-only 032 record cannot masquerade as POSNEXT 032.
    assertMigrationNamespaceCompatible(MIGRATION_FILES,[...recorded.keys()]);
    for(const filename of recorded.keys()){
      if(!scripts.some(s=>s.filename===filename))
        throw new MigrationHistoryError('UNKNOWN_MIGRATION','Unexpected recorded migration '+filename);
    }
    if(recorded.size===0 && !existed.rows[0].present){
      const markerResult=await client.query(`SELECT
        to_regclass('public.shops') IS NOT NULL AS shops,
        to_regclass('public.invoices') IS NOT NULL AS invoices,
        to_regclass('public.invoice_lines') IS NOT NULL AS lines,
        to_regclass('public.invoice_payments') IS NOT NULL AS payments,
        to_regclass('public.expense_categories') IS NOT NULL AS expense,
        to_regclass('public.catalog_categories') IS NOT NULL AS categories,
        to_regclass('public.product_media') IS NOT NULL AS media,
        to_regclass('public.product_media_events') IS NOT NULL AS media_events,
        to_regclass('public.refund_records') IS NOT NULL AS refunds,
        to_regclass('public.invoice_tax_snapshots') IS NOT NULL AS tax,
        to_regclass('public.stock_movements') IS NOT NULL AS stock,
        to_regclass('public.customers') IS NOT NULL AS customer,
        to_regclass('public.invoice_handovers') IS NOT NULL AS handovers,
        EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public'
          AND table_name='shops' AND column_name='paper_template_preferences') AS print,
        EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public'
          AND table_name='invoices' AND column_name='discount_minor') AS discount,
        EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public'
          AND table_name='invoices' AND column_name='tracked_order') AS tracked`);
      const m=markerResult.rows[0];
      const markers:LegacyMarkers={
        base:m.shops&&m.invoices&&m.lines&&m.payments,
        partialBase:[m.shops,m.invoices,m.lines,m.payments].some(Boolean)&&
          ![m.shops,m.invoices,m.lines,m.payments].every(Boolean),
        print:m.print,discount:m.discount,customer:m.customer,
        tracked:m.tracked&&m.handovers,
        expense:m.expense,categories:m.categories,productMedia:m.media,
        mediaEvents:m.media_events,refunds:m.refunds,tax:m.tax,
        stockMovement:m.stock
      };
      if(m.tracked!==m.handovers)throw new MigrationHistoryError('PARTIAL_ORDERS','Incomplete tracked order schema, cannot baseline');
      const end=legacyBaselineEnd(markers);
      for(let i=0;i<=end;i++){
        const script=scripts[i];
        await client.query('INSERT INTO schema_migrations(filename,checksum,baselined) VALUES($1,$2,true)',
          [script.filename,script.checksum]);
        recorded.set(script.filename,script.checksum);
      }
    }
    // Reject a previously created but empty tracking table on an existing schema.
    if(recorded.size===0 && existed.rows[0].present){
      const hasShops=await client.query("SELECT to_regclass('public.shops') IS NOT NULL AS value");
      if(hasShops.rows[0].value)
        throw new MigrationHistoryError('EMPTY_HISTORY','Existing database has an empty migration ledger');
    }
    // Authenticate every already-applied SQL SHA before considering the
    // narrowly pinned 065→080 production history. A forged 080 checksum must
    // never qualify for the known out-of-order adoption exception.
    for(const script of scripts){
      const checksum=recorded.get(script.filename);
      if(checksum!==undefined&&checksum!==script.checksum)
        throw new MigrationHistoryError('MIGRATION_CHECKSUM_MISMATCH',
          'Previously recorded SQL was modified: '+script.filename);
    }
    // Other history gaps still fail closed. The only exception permits a
    // verified, existing 080 after the immutable 065 prefix, then atomically
    // applies the missing 066–069 without rerunning 080.
    assertMigrationPrefix(new Set(recorded.keys()));
    let applied=0,skipped=0;
    for(const script of scripts){
      const checksum=recorded.get(script.filename);
      if(checksum!==undefined){
        if(checksum!==script.checksum)
          throw new MigrationHistoryError('MIGRATION_CHECKSUM_MISMATCH',
            'Previously recorded SQL was modified: '+script.filename);
        skipped++;continue;
      }
      await client.query(script.sql);
      await client.query('INSERT INTO schema_migrations(filename,checksum) VALUES($1,$2)',
        [script.filename,script.checksum]);
      applied++;
    }
    const finalCount=await client.query('SELECT count(*)::int AS total FROM schema_migrations');
    if(finalCount.rows[0].total!==scripts.length)
      throw new MigrationHistoryError('MIGRATION_HISTORY_INCOMPLETE','Migration history does not match the manifest');
    await client.query('COMMIT');begun=false;
    console.log(JSON.stringify({status:'MIGRATION_PASS',applied,skipped,ledgerEntries:finalCount.rows[0].total,
      history:'sha256+advisory-lock+transaction',targetSchemaModified:applied>0}));
  }catch(error){
    if(begun)await client.query('ROLLBACK').catch(()=>undefined);
    throw error;
  }finally{await client.end();}
}
if(process.argv[1] && /(?:^|\/)migrate\.(?:ts|js)$/.test(process.argv[1])){
  migrate().catch(error=>{console.error(error);process.exitCode=1;});
}
