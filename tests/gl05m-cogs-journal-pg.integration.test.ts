import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';

test('GL05M exact SQL270 read-only journal/actor/tenant audit projection on PG18',
 {timeout:120000},async t=>{
 const {config}=await import('../src/config.js');
 const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
 if(config.production||owner.hostname!=='127.0.0.1'||app.hostname!=='127.0.0.1'||
  owner.port!=='55492'||app.port!=='55492'||
  owner.username!=='ozzyl_owner'||app.username!=='ozzyl_app'){
  t.skip('Isolated pinned PostgreSQL18 only');return;
 }
 const dbName='ozzyl_gl05m_qa_'+randomUUID().replaceAll('-','').slice(0,12);
 const adminURL=new URL(owner);adminURL.pathname='/postgres';
 owner.pathname='/'+dbName;app.pathname='/'+dbName;
 const admin=new pg.Client({connectionString:adminURL.toString()});
 let db:pg.Client|undefined,appDb:pg.Client|undefined,created=false,connected=false;
 t.after(async()=>{
  await appDb?.end().catch(()=>undefined);await db?.end().catch(()=>undefined);
  if(created)await admin.query('DROP DATABASE "'+dbName+'" WITH (FORCE)');
  if(connected)await admin.end();
 });
 await admin.connect();connected=true;
 await admin.query('CREATE DATABASE "'+dbName+'"');created=true;
 db=new pg.Client({connectionString:owner.toString()});await db.connect();
 assert.match((await db.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 await db.query(`CREATE TABLE users(id uuid PRIMARY KEY,email_verified_at timestamptz);
 CREATE TABLE sessions(token_hash text PRIMARY KEY,user_id uuid REFERENCES users(id),expires_at timestamptz);
 CREATE TABLE shops(id uuid PRIMARY KEY,active_until timestamptz,
  subscription_mode text DEFAULT 'ONGOING',subscription_disabled_at timestamptz);
 CREATE TABLE memberships(shop_id uuid,user_id uuid,role text,active boolean DEFAULT true,
  invite_revoked_at timestamptz,PRIMARY KEY(shop_id,user_id));
 GRANT SELECT ON users,sessions,shops,memberships TO ozzyl_app;`);
 await db.query(await readFile(new URL('../sql/252_gl_owner_chart_config_only.sql',import.meta.url),'utf8'));
 await db.query(`CREATE TABLE gl_journal_entries(
  shop_id uuid,id uuid,effective_day date,source_kind text,source_id text,
  source_digest text,receipt_digest text,debit_minor bigint,credit_minor bigint,lines jsonb,
  PRIMARY KEY(shop_id,id),UNIQUE(shop_id,source_kind,source_id));
 CREATE TABLE gl_journal_source_audit(
  shop_id uuid,journal_id uuid,source_kind text,source_id text,source_digest text);
 ALTER TABLE gl_journal_entries ENABLE ROW LEVEL SECURITY;
 ALTER TABLE gl_journal_entries FORCE ROW LEVEL SECURITY;
 ALTER TABLE gl_journal_source_audit ENABLE ROW LEVEL SECURITY;
 ALTER TABLE gl_journal_source_audit FORCE ROW LEVEL SECURITY;
 CREATE POLICY qa_journal_owner ON gl_journal_entries TO ozzyl_owner
   USING(g17_chart_owner_authorized(shop_id))
   WITH CHECK(g17_chart_owner_authorized(shop_id));
 CREATE POLICY qa_journal_audit_owner ON gl_journal_source_audit TO ozzyl_owner
   USING(g17_chart_owner_authorized(shop_id))
   WITH CHECK(g17_chart_owner_authorized(shop_id));
 REVOKE ALL ON gl_journal_entries,gl_journal_source_audit FROM PUBLIC,ozzyl_app;`);
 await db.query(await readFile(new URL('../sql/270_gl_cogs_journal_reconciliation_readonly.sql',import.meta.url),'utf8'));
 assert.equal((await db.query(`SELECT
   has_function_privilege('ozzyl_app','public.g17_cogs_journal_reconciliation(uuid,uuid)','EXECUTE') yes`)).rows[0].yes,true);
 const actor=randomUUID(),shop=randomUUID(),other=randomUUID(),invoice=randomUUID(),
  token=randomUUID()+randomUUID(),issue=randomUUID(),cogs=randomUUID();
 await db.query('INSERT INTO users VALUES($1,now())',[actor]);
 await db.query("INSERT INTO shops(id,active_until) VALUES($1,now()+interval '1 year'),($2,now()+interval '1 year')",[shop,other]);
 await db.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$3,'OWNER'),($2,$3,'OWNER')",[shop,other,actor]);
 await db.query("INSERT INTO sessions VALUES($1,$2,now()+interval '1 year')",
  [createHash('sha256').update(token).digest('hex'),actor]);
 await db.query("SELECT set_config('app.shop_id',$1,false)",[shop]);
 await db.query("SELECT set_config('app.g17_bearer_token',$1,false)",[token]);
 appDb=new pg.Client({connectionString:app.toString()});await appDb.connect();
 const read=async(s:string)=>{
  await appDb!.query('BEGIN READ ONLY');
  try{
   await appDb!.query("SELECT set_config('app.shop_id',$1,true)",[s]);
   await appDb!.query("SELECT set_config('app.g17_bearer_token',$1,true)",[token]);
   return (await appDb!.query('SELECT * FROM g17_cogs_journal_reconciliation($1,$2)',[s,invoice])).rows[0];
  }finally{await appDb!.query('ROLLBACK');}
 };
 assert.equal((await read(shop)).cogs_journal_id,null);
 await assert.rejects(read(other+'-not-valid'),{code:'22P02'});
 await assert.rejects(appDb.query('SELECT * FROM gl_journal_entries'),{code:'42501'});
 const insert=async(kind:string,id:string)=>{
  await db!.query(`INSERT INTO gl_journal_entries(
  shop_id,id,effective_day,source_kind,source_id,source_digest,receipt_digest,
  debit_minor,credit_minor,lines)
  VALUES($1,$2,'2020-05-04',$3,$4,$5,$6,80,80,'[]'::jsonb)`,
   [shop,id,kind,invoice,'a'.repeat(64),'b'.repeat(64)]);
 };
 await insert('INVOICE_ISSUED',issue);
 await insert('SALE_COGS_VERIFIED',cogs);
 await db.query('INSERT INTO gl_journal_source_audit VALUES($1,$2,$3,$4,$5)',
  [shop,issue,'INVOICE_ISSUED',invoice,'a'.repeat(64)]);
 const before=await read(shop);
 assert.equal(before.issue_journal_id,issue);
 assert.equal(before.issue_audit_count,'1');
 assert.equal(before.cogs_journal_id,cogs);
 assert.equal(before.cogs_audit_count,'0');
 await db.query('INSERT INTO gl_journal_source_audit VALUES($1,$2,$3,$4,$5)',
  [shop,cogs,'SALE_COGS_VERIFIED',invoice,'a'.repeat(64)]);
 const after=await read(shop);
 assert.equal(after.cogs_audit_count,'1');
 assert.equal(after.cogs_debit_minor,'80');
 assert.equal(after.cogs_credit_minor,'80');
 assert.equal(after.cogs_source_id,invoice);
 assert.equal(after.cogs_source_digest,'a'.repeat(64));
 assert.equal((await read(other)).cogs_journal_id,null);
 await db.query('UPDATE gl_journal_source_audit SET source_digest=$1 WHERE journal_id=$2',
  ['c'.repeat(64),cogs]);
 assert.equal((await read(shop)).cogs_audit_count,'0');
 await appDb.query('BEGIN READ ONLY');
 try{
  await appDb.query("SELECT set_config('app.shop_id',$1,true)",[other]);
  await appDb.query("SELECT set_config('app.g17_bearer_token',$1,true)",[token]);
  await assert.rejects(appDb.query(
   'SELECT * FROM g17_cogs_journal_reconciliation($1,$2)',[shop,invoice]),{code:'42501'});
 }finally{await appDb.query('ROLLBACK');}
});
