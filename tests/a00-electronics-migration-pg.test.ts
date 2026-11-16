import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import pg from 'pg';

/** A00 destructive SQL must only ever touch an independently created localhost QA DB. */
test('A00 Electronics 087/088: full local PG18 bootstrap, checksum replay, tenant RLS and restricted grants',
  {timeout:120_000},async t=>{
    if(process.env.OZZYL_A00_MIGRATION_QA!=='YES'){
      t.skip('Only run with explicit disposable PG18 opt-in');return;
    }
    const {config}=await import('../src/config.js');
    const target=new URL(config.ownerUrl);
    const appTarget=new URL(config.databaseUrl);
    if(config.production||process.env.NODE_ENV==='production'||
      target.hostname!=='127.0.0.1'||target.port!=='55492'||
      appTarget.hostname!=='127.0.0.1'||appTarget.port!=='55492'||
      target.username!=='ozzyl_owner'||appTarget.username!=='ozzyl_app'||
      target.pathname!=='/ozzyl_billing'||appTarget.pathname!=='/ozzyl_billing')
      throw new Error('A00 refuses non-local, production or unknown PG target');
    const dbName='ozzyl_a00_elec_'+randomUUID().replaceAll('-','').slice(0,14);
    const adminUrl=new URL(target);adminUrl.pathname='/postgres';
    const dbOwnerUrl=new URL(target);dbOwnerUrl.pathname='/'+dbName;
    const dbAppUrl=new URL(appTarget);dbAppUrl.pathname='/'+dbName;
    const admin=new pg.Client({connectionString:adminUrl.toString()});
    await admin.connect();let created=false;
    try {
      await admin.query('CREATE DATABASE "'+dbName+'"');
      created=true;
      const env={...process.env,NODE_ENV:'test',DATABASE_OWNER_URL:dbOwnerUrl.toString(),
        DATABASE_URL:dbAppUrl.toString(),OZZYL_SHOWROOM_EMI_ENABLED:'false',
        OZZYL_CUSTOMER_INVOICE_ENABLED:'false',OZZYL_ELECTRONICS_SERIAL_ENABLED:'false',
        POS_SMS_LIVE_ENABLED:'false'};
      function migrate(){
        const x=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],
          {cwd:process.cwd(),env,encoding:'utf8',timeout:60_000,maxBuffer:2*1024*1024});
        assert.equal(x.status,0,'Disposable migration failed: '+String(x.stderr||x.error).slice(-1600));
        const line=x.stdout.trim().split('\n').find(s=>s.includes('"MIGRATION_PASS"'));
        assert.ok(line,'Expected canonical migrator success receipt');
        return JSON.parse(line) as {applied:number;skipped:number;ledgerEntries:number};
      }
      const first=migrate();
      assert.equal(first.ledgerEntries,74);
      assert.equal(first.applied,74);
      const replay=migrate();
      assert.deepEqual({applied:replay.applied,skipped:replay.skipped,ledgerEntries:replay.ledgerEntries},
        {applied:0,skipped:74,ledgerEntries:74});
      const owner=new pg.Client({connectionString:dbOwnerUrl.toString()});
      await owner.connect();
      try {
        const files=['087_showroom_emi.sql','088_customer_invoice_shares.sql'];
        const history=await owner.query('SELECT filename,checksum FROM schema_migrations WHERE filename=ANY($1)',[files]);
        assert.equal(history.rowCount,files.length);
        for(const f of files){
          const sum=createHash('sha256').update(readFileSync(new URL('../sql/'+f,import.meta.url))).digest('hex');
          assert.equal(history.rows.find(r=>r.filename===f)?.checksum,sum,'Immutable SQL digest: '+f);
        }
        const tables=['showroom_emi_plans','showroom_emi_revisions','showroom_emi_installments',
          'showroom_emi_events','customer_invoice_shares','customer_invoice_share_access'];
        const rls=await owner.query("SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname=ANY($1)",[tables]);
        assert.equal(rls.rowCount,6);
        assert.ok(rls.rows.every(r=>r.relrowsecurity&&r.relforcerowsecurity),
          'Each A00 table must enforce RLS even for its owner');
        const grants=await owner.query(`SELECT
          has_table_privilege('ozzyl_app','showroom_emi_revisions','UPDATE') AS rewrite_revisions,
          has_table_privilege('ozzyl_app','showroom_emi_events','UPDATE') AS rewrite_events,
          has_column_privilege('ozzyl_app','showroom_emi_plans','original_total_minor','UPDATE') AS rewrite_original,
          has_table_privilege('ozzyl_app','customer_invoice_share_access','INSERT') AS access_audit,
          to_regclass('public.pos_sms_outbox') IS NULL AS sms_still_uninstalled,
          to_regclass('public.electronics_serial_units') IS NULL AS serial_still_uninstalled`);
        assert.equal(grants.rows[0].rewrite_revisions,false);
        assert.equal(grants.rows[0].rewrite_events,false);
        assert.equal(grants.rows[0].rewrite_original,false);
        assert.equal(grants.rows[0].access_audit,true);
        assert.equal(grants.rows[0].sms_still_uninstalled,true);
        assert.equal(grants.rows[0].serial_still_uninstalled,true);
      }finally{await owner.end();}
      const http=spawnSync(process.execPath,['--import','tsx','tests/a00-electronics-http-pg-smoke.ts'],
        {cwd:process.cwd(),env:{...env,OZZYL_A00_HTTP_SMOKE:'YES',
          OZZYL_SHOWROOM_EMI_ENABLED:'true',OZZYL_CUSTOMER_INVOICE_ENABLED:'true'},
          encoding:'utf8',timeout:45_000,maxBuffer:2*1024*1024});
      assert.equal(http.status,0,'Real Fastify/PG18 A00 acceptance failed: '+
        String(http.stderr||http.error||http.stdout).slice(-2100));
      assert.match(http.stdout,/A00_REAL_FASTIFY_PG18_EMI_PAYMENT_CONCURRENCY_INVOICE_PUBLIC_RLS_PASS/);
      console.log('A00_PG18_MIGRATION_087_088_CHECKSUM_REPLAY_RLS_GRANTS_PASS');
    }finally{
      if(created){
        await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1",[dbName]);
        await admin.query('DROP DATABASE "'+dbName+'"');
      }
      await admin.end();
    }
  });
