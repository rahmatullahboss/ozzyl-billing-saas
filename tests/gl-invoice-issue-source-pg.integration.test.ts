import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {readInvoiceIssueSourceTx,proposeInvoiceIssueJournal,type InvoiceIssueMapping} from '../src/retail/gl-invoice-issue-source.js';
import type {G16Principal,G16Tx} from '../src/branch/g16-common.js';
import type {JournalAccount} from '../src/retail/gl-journal-proposal.js';

test('GL05E isolated PG18: original invoice/line/tax source, tenant and Owner authorization',
 {timeout:120000},async t=>{
 const {config}=await import('../src/config.js');
 const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
 if(config.production||owner.hostname!=='127.0.0.1'||app.hostname!=='127.0.0.1'||
    owner.port!=='55492'||app.port!=='55492'||owner.username!=='ozzyl_owner'||app.username!=='ozzyl_app'){
  t.skip('Only pinned isolated local QA PostgreSQL endpoint');return;
 }
 const name='ozzyl_gl05e_qa_'+randomUUID().replaceAll('-','').slice(0,12);
 const adminUrl=new URL(owner);adminUrl.pathname='/postgres';owner.pathname='/'+name;app.pathname='/'+name;
 const admin=new pg.Client({connectionString:adminUrl.toString()});
 let db:pg.Client|undefined,runtime:pg.Client|undefined,created=false,connected=false;
 t.after(async()=>{
  await runtime?.end().catch(()=>undefined);await db?.end().catch(()=>undefined);
  if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
  if(connected)await admin.end();
 });
 await admin.connect();connected=true;
 await admin.query('CREATE DATABASE "'+name+'"');created=true;
 db=new pg.Client({connectionString:owner.toString()});await db.connect();
 assert.match((await db.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 await db.query(`
  CREATE TABLE sessions(token_hash text PRIMARY KEY,user_id uuid,expires_at timestamptz);
  CREATE TABLE shops(id uuid PRIMARY KEY,subscription_mode text,subscription_disabled_at timestamptz,active_until timestamptz);
  CREATE TABLE memberships(shop_id uuid,user_id uuid,role text,active boolean,invite_revoked_at timestamptz);
  CREATE TABLE invoices(id uuid PRIMARY KEY,shop_id uuid,created_at timestamptz,status text,tracked_order boolean,
    total_minor bigint,discount_minor bigint,UNIQUE(shop_id,id));
  CREATE TABLE invoice_lines(id uuid PRIMARY KEY,shop_id uuid,invoice_id uuid,total_minor bigint,
    FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id));
  CREATE TABLE invoice_tax_snapshots(shop_id uuid,invoice_id uuid,subtotal_minor bigint,tax_minor bigint,
    total_minor bigint,policy_version bigint,rate_bps integer,calculation_mode text,
    PRIMARY KEY(shop_id,invoice_id),FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id));
  ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;ALTER TABLE invoices FORCE ROW LEVEL SECURITY;
  ALTER TABLE invoice_lines ENABLE ROW LEVEL SECURITY;ALTER TABLE invoice_lines FORCE ROW LEVEL SECURITY;
  ALTER TABLE invoice_tax_snapshots ENABLE ROW LEVEL SECURITY;ALTER TABLE invoice_tax_snapshots FORCE ROW LEVEL SECURITY;
  CREATE POLICY invoice_scope ON invoices TO ozzyl_app USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
  CREATE POLICY line_scope ON invoice_lines TO ozzyl_app USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
  CREATE POLICY tax_scope ON invoice_tax_snapshots TO ozzyl_app USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
  GRANT SELECT ON invoices,invoice_lines,invoice_tax_snapshots TO ozzyl_app;
 `);
 // Exact installed SQL102 authorization body, with synthetic table interfaces;
 // does not claim full migration151 ACL replay.
 const sql=await readFile(new URL('../sql/102_agent6_forward_g16_location_runtime.sql',import.meta.url),'utf8');
 const body=sql.match(/CREATE FUNCTION public\.g16_assert_actor\([\s\S]*?END \$g16_actor\$;/)?.[0];
 assert.ok(body);await db.query(body);
 await db.query('REVOKE ALL ON FUNCTION public.g16_assert_actor(uuid,uuid,text,text,boolean) FROM PUBLIC;GRANT EXECUTE ON FUNCTION public.g16_assert_actor(uuid,uuid,text,text,boolean) TO ozzyl_app');
 const shop=randomUUID(),foreign=randomUUID(),ownerId=randomUUID(),cashier=randomUUID();
 const inv=randomUUID(),foreignInv=randomUUID(),legacy=randomUUID(),dense=randomUUID();
 const session='a'.repeat(64),cashSession='b'.repeat(64);
 await db.query("INSERT INTO shops VALUES($1,'ONGOING',null,now()+interval '1 day'),($2,'ONGOING',null,now()+interval '1 day')",[shop,foreign]);
 await db.query("INSERT INTO sessions VALUES($1,$2,now()+interval '1 day'),($3,$4,now()+interval '1 day')",[session,ownerId,cashSession,cashier]);
 await db.query("INSERT INTO memberships VALUES($1,$2,'OWNER',true,null),($1,$3,'CASHIER',true,null)",[shop,ownerId,cashier]);
 await db.query(`INSERT INTO invoices VALUES
  ($1,$2,'2026-12-04T18:00:00.000001Z','POSTED',false,9450,1000),
  ($3,$4,'2026-12-04T18:00:00Z','POSTED',false,100,0),
  ($5,$2,'2026-12-04T18:00:00Z','POSTED',false,9007199254740993,1),
  ($6,$2,'2026-12-04T18:00:00Z','POSTED',false,1001,0)`,[inv,shop,foreignInv,foreign,legacy,dense]);
 await db.query(`INSERT INTO invoice_lines VALUES
  (gen_random_uuid(),$1,$2,6000),(gen_random_uuid(),$1,$2,4000),
  (gen_random_uuid(),$3,$4,100),(gen_random_uuid(),$1,$5,9007199254740994)`,[shop,inv,foreign,foreignInv,legacy]);
 await db.query('INSERT INTO invoice_lines SELECT gen_random_uuid(),$1,$2,1 FROM generate_series(1,1001)',[shop,dense]);
 await db.query("INSERT INTO invoice_tax_snapshots VALUES($1,$2,9000,450,9450,1,500,'EXCLUSIVE')",[shop,inv]);
 runtime=new pg.Client({connectionString:app.toString()});await runtime.connect();
 const principal={actor:{shopId:shop,id:ownerId,role:'OWNER'},sessionHash:session} as G16Principal;
 const run=async(p:G16Principal,id:string,scope=shop)=>{
  await runtime!.query('BEGIN');
  try{
   await runtime!.query("SELECT set_config('app.shop_id',$1,true)",[scope]);
   return await readInvoiceIssueSourceTx(runtime as unknown as G16Tx,p,id);
  }finally{await runtime!.query('ROLLBACK');}
 };
 const row=await run(principal,inv);assert.ok(row);
 assert.equal(row.totalMinor,'9450');assert.equal(row.issuedAt,'2026-12-04T18:00:00.000001Z');
 assert.equal(row.issuedDay,'2026-12-05');assert.equal(row.lines.length,2);assert.equal(row.tax?.taxMinor,'450');
 const ids=[randomUUID(),randomUUID(),randomUUID()];
 const slots=['RECEIVABLE','SALES_REVENUE','SALES_TAX_PAYABLE'] as const,kinds=['ASSET','REVENUE','LIABILITY'] as const;
 const chart:JournalAccount[]=ids.map((id,i)=>({id,shopId:shop,code:slots[i],name:slots[i],kind:kinds[i],active:true,revision:'1'}));
 const mapping:InvoiceIssueMapping={shopId:shop,slots:Object.fromEntries(slots.map((k,i)=>[k,{accountId:ids[i],accountRevision:'1'}]))};
 assert.equal(proposeInvoiceIssueJournal(row,mapping,chart).check?.debitMinor,'9450');
 const old=await run(principal,legacy);assert.equal(old?.tax,null);
 assert.equal(proposeInvoiceIssueJournal(old!,mapping,chart).check?.debitMinor,'9007199254740993');
 const large=await run(principal,dense);assert.equal(large?.lines.length,1001);
 assert.equal(proposeInvoiceIssueJournal(large!,mapping,chart).status,'BLOCKED');
 assert.equal(await run(principal,foreignInv),null);
 await assert.rejects(run({...principal,actor:{...principal.actor,id:cashier,role:'CASHIER'},sessionHash:cashSession},inv));
 await assert.rejects(run({...principal,sessionHash:'c'.repeat(64)},inv));
 await assert.rejects(run(principal,inv,foreign));
 await db.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[shop,ownerId]);
 await assert.rejects(run(principal,inv));
});
