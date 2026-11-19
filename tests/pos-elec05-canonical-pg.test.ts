import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import pg from 'pg';

test('ELEC-05 complete migration candidate on isolated real PostgreSQL 18 with canonical Fastify transaction acceptance',
 {timeout:180_000},async t=>{
 if(process.env.OZZYL_ELEC05_PG_QA!=='YES'){t.skip('Requires explicit disposable local PG18');return;}
 const {config}=await import('../src/config.js');
 const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
  const qaPort=process.env.OZZYL_ELEC05_QA_PORT==='55493'?'55493':'55492';
 if(process.env.NODE_ENV==='production'||config.production||owner.hostname!=='127.0.0.1'||
   app.hostname!=='127.0.0.1'||owner.port!==qaPort||app.port!==qaPort||
   owner.pathname!=='/ozzyl_billing'||app.pathname!=='/ozzyl_billing'||
   owner.username!=='ozzyl_owner'||app.username!=='ozzyl_app')
   throw Error('ELEC05 refuses any non-local or non-disposable PostgreSQL target');
 const name='ozzyl_ele05_p0_'+randomUUID().replaceAll('-','').slice(0,14);
 const adminURL=new URL(owner);adminURL.pathname='/postgres';
 const createdOwner=new URL(owner);createdOwner.pathname='/'+name;
 const createdApp=new URL(app);createdApp.pathname='/'+name;
 const admin=new pg.Client({connectionString:adminURL.toString()});
 await admin.connect();let created=false;
 try{
   await admin.query('CREATE DATABASE "'+name+'"');created=true;
   const env={...process.env,NODE_ENV:'test',DATABASE_URL:createdApp.toString(),
      DATABASE_OWNER_URL:createdOwner.toString(),OZZYL_ELECTRONICS_SERIAL_ENABLED:'1',
      OZZYL_SHOWROOM_EMI_ENABLED:'false',OZZYL_CUSTOMER_INVOICE_ENABLED:'false',
      OZZYL_G10_EXCHANGE_ENABLED:'false',POS_SMS_LIVE_ENABLED:'false'};
   const result=spawnSync(process.execPath,['--import','tsx','src/migrate.ts'],
     {cwd:process.cwd(),env:{...env,OZZYL_ELECTRONICS_SERIAL_ENABLED:'0'},
      encoding:'utf8',timeout:75_000,maxBuffer:3*1024*1024});
   assert.equal(result.status,0,'Canonical PG18 migrator: '+String(result.stderr||result.error).slice(-1900));
   const applied=JSON.parse(result.stdout.split('\n').find(x=>x.includes('"MIGRATION_PASS"'))??'{}');
   assert.ok(applied.ledgerEntries>=86,'Canonical SQL migration ledger');
   const db=new pg.Client({connectionString:createdOwner.toString()});
   await db.connect();
   try{
     assert.equal(readFileSync('sql/candidates/pos-elec05-electronics-serial.sql','utf8'),
        readFileSync('sql/097_electronics_serial.sql','utf8'),'Numbered migration must preserve reviewed serial candidate');
     const r=await db.query(`SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class
       WHERE relname=ANY($1)`,[[
         'electronics_serial_units','electronics_serial_events','electronics_serial_warranties',
         'electronics_product_profiles'
       ]]);
     assert.equal(r.rowCount,4);
     assert.ok(r.rows.every(x=>x.relrowsecurity&&x.relforcerowsecurity));
     const rows=await db.query(`SELECT count(*)::int AS n FROM schema_migrations`);
     assert.equal(rows.rows[0].n,applied.ledgerEntries,'Serial migration recorded exactly once');
      const serialRecorded=await db.query("SELECT COUNT(*)::int AS n FROM schema_migrations WHERE filename='097_electronics_serial.sql'");
      assert.equal(serialRecorded.rows[0].n,1);
       // Forward-only review SQL on the disposable database only.
       await db.query(readFileSync(
         'sql/candidates/a00_mus_serial_piece_counts_UNNUMBERED.sql','utf8'));
       const provisional=await db.query(`SELECT COUNT(*)::int AS n
         FROM schema_migrations WHERE filename LIKE '%mus_serial_piece%'`);
       assert.equal(provisional.rows[0].n,0,'Unnumbered SQL is not an installed migration');
   }finally{await db.end();}
   const e2e=spawnSync(process.execPath,['--import','tsx','tests/pos-elec05-canonical-http-pg.ts'],
     {cwd:process.cwd(),env:{...env,OZZYL_ELEC05_HTTP_QA:'YES'},
       encoding:'utf8',timeout:75_000,maxBuffer:3*1024*1024});
   assert.equal(e2e.status,0,'Real canonical Fastify/PG18: '+String(e2e.stdout||'').slice(-3500)+'\nSTDERR '+String(e2e.stderr||e2e.error||'').slice(-2000));
   assert.match(e2e.stdout,/ELEC05_FULL_PG18_CANONICAL_GRN_SALES_HANDOVER_RETURN_RLS_PASS/);
    assert.match(e2e.stdout,/ELEC05_MUS_CARTON_BOX_PIECE_SERIAL_PG18_PASS/);
   console.log('ELEC05_PG18_CANONICAL_FULL_SCHEMA_PROVENANCE_RLS_CONCURRENCY_PASS');
 }finally{
   if(created){
     await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1',[name]);
     await admin.query('DROP DATABASE "'+name+'"');
   }
   await admin.end();
 }
});
