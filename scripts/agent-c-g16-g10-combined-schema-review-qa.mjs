// Review-only DDL on an already staged disposable 36 + allocation schema.
// Never register any candidate or use external database credentials.
import pg from 'pg';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
if(process.env.NODE_ENV==='production'||process.env.A00_COMBINED_DISPOSABLE_QA!=='YES')throw Error('DISPOSABLE_QA_REQUIRED');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])if(process.env[k])throw Error('EXISTING_TARGET_DENIED '+k);
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const db=new pg.Client({connectionString:'postgres://postgres@127.0.0.1:'+port+'/g16qa'});await db.connect();
try{
 const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int version,(SELECT count(*)::int FROM schema_migrations) ledger,to_regclass('g16_refund_payment_allocations') alloc,to_regprocedure('public.g16_restore_original_multilocation_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)') multi")).rows[0];
 assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.version/10000),18);assert.equal(proof.ledger,87);assert.ok(proof.alloc);assert.ok(proof.multi);
 const a=fs.readFileSync(new URL('../sql/candidates/102_g10_non_cash_exchange_allocation.sql',import.meta.url),'utf8');
 const b=fs.readFileSync(new URL('../docs/coordination/tasks/G10-103-ATOMIC-DERIVATIVE-QA-ONLY-20261121.sql',import.meta.url),'utf8');
 assert.equal(createHash('sha256').update(a).digest('hex'),'dc0f0d48f002c349fba663bc4a9d7edc75e82dc907874bc6e68dab1f769e00dd');
 assert.equal(createHash('sha256').update(b).digest('hex'),'47457a0fcdd58611ee49d7496a2a481df6281a2c66132deb848ef3f03b92144f');
 await db.query('BEGIN');
 try{await db.query(a);await db.query(b);await assert.rejects(db.query('SELECT 1/0'),e=>e.code==='22012');}finally{await db.query('ROLLBACK');}
 assert.equal((await db.query("SELECT to_regclass('g10_exchange_allocations') IS NULL AS absent")).rows[0].absent,true);
 await db.query('BEGIN');try{await db.query(a);await db.query(b);await db.query('COMMIT');}catch(e){await db.query('ROLLBACK');throw e;}
 assert.equal((await db.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n,87);
 console.log('PASS canonical 36 + refund allocation + G10 102/atomic 103 populated QA DDL rollback and retry; original ledger unchanged; no admission');
}finally{await db.end();}
