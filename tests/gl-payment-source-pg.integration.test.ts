import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {readPaymentSourceTx,proposePaymentJournal,type PaymentAccountMapping} from '../src/retail/gl-payment-source.js';
import type {G16Principal,G16Tx} from '../src/branch/g16-common.js';
import type {JournalAccount} from '../src/retail/gl-journal-proposal.js';

test('GL05B isolated PG18: canonical payment reader, actual Owner authorization, tenant denial and exact dates',
 {timeout:120000},async t=>{
 const {config}=await import('../src/config.js');
 const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
 if(config.production||owner.hostname!=='127.0.0.1'||app.hostname!=='127.0.0.1'||
    owner.port!=='55492'||app.port!=='55492'||owner.username!=='ozzyl_owner'||app.username!=='ozzyl_app'){
   t.skip('Only pinned isolated local QA PostgreSQL endpoint');return;
 }
 const name='ozzyl_gl05b_qa_'+randomUUID().replaceAll('-','').slice(0,12);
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
 const version=await db.query('SHOW server_version_num');assert.match(version.rows[0].server_version_num,/^18/);
 // Minimal exact column interfaces, no real data or global role changes.
 await db.query(`
   CREATE TABLE sessions(token_hash text PRIMARY KEY,user_id uuid,expires_at timestamptz);
   CREATE TABLE shops(id uuid PRIMARY KEY,subscription_mode text,subscription_disabled_at timestamptz,active_until timestamptz);
   CREATE TABLE memberships(shop_id uuid,user_id uuid,role text,active boolean,invite_revoked_at timestamptz);
   CREATE TABLE invoices(id uuid PRIMARY KEY,shop_id uuid,created_at timestamptz,UNIQUE(shop_id,id));
   CREATE TABLE invoice_payments(id uuid PRIMARY KEY,shop_id uuid,invoice_id uuid,method text,amount_minor bigint,received_on date,received_at timestamptz,
    FOREIGN KEY(shop_id,invoice_id) REFERENCES invoices(shop_id,id));
   ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;ALTER TABLE invoices FORCE ROW LEVEL SECURITY;
   ALTER TABLE invoice_payments ENABLE ROW LEVEL SECURITY;ALTER TABLE invoice_payments FORCE ROW LEVEL SECURITY;
   CREATE POLICY invoice_scope ON invoices TO ozzyl_app USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
   CREATE POLICY payment_scope ON invoice_payments TO ozzyl_app USING(shop_id=nullif(current_setting('app.shop_id',true),'')::uuid);
   GRANT SELECT ON invoices,invoice_payments TO ozzyl_app;
 `);
 // Extract the exact installed function body from migration 102; migration 151
 // changes its owner and least-privilege ACL, not its authorization logic.
 const migration=await readFile(new URL('../sql/102_agent6_forward_g16_location_runtime.sql',import.meta.url),'utf8');
 const body=migration.match(/CREATE FUNCTION public\.g16_assert_actor\([\s\S]*?END \$g16_actor\$;/)?.[0];
 assert.ok(body);await db.query(body);
 await db.query('REVOKE ALL ON FUNCTION public.g16_assert_actor(uuid,uuid,text,text,boolean) FROM PUBLIC;GRANT EXECUTE ON FUNCTION public.g16_assert_actor(uuid,uuid,text,text,boolean) TO ozzyl_app');
 const shop=randomUUID(),foreign=randomUUID(),ownerId=randomUUID(),cashier=randomUUID(),invoice=randomUUID(),foreignInvoice=randomUUID();
 const pay=randomUUID(),foreignPay=randomUUID(),legacy=randomUUID();
 const session='a'.repeat(64),cashSession='b'.repeat(64);
 await db.query("INSERT INTO shops VALUES($1,'ONGOING',null,now()+interval '1 day'),($2,'ONGOING',null,now()+interval '1 day')",[shop,foreign]);
 await db.query("INSERT INTO sessions VALUES($1,$2,now()+interval '1 day'),($3,$4,now()+interval '1 day')",[session,ownerId,cashSession,cashier]);
 await db.query("INSERT INTO memberships VALUES($1,$2,'OWNER',true,null),($1,$3,'CASHIER',true,null)",[shop,ownerId,cashier]);
 await db.query("INSERT INTO invoices VALUES($1,$2,'2026-12-04T12:00:00Z'),($3,$4,'2026-12-04T12:00:00Z')",[invoice,shop,foreignInvoice,foreign]);
 await db.query(`INSERT INTO invoice_payments VALUES
   ($1,$2,$3,'CASH',9007199254740993,'2026-12-04','2026-12-04T18:00:00.000001Z'),
   ($4,$5,$6,'CASH',100,'2026-12-04','2026-12-04T18:00:00.000001Z'),
   ($7,$2,$3,'CASH',100,null,null)`,[pay,shop,invoice,foreignPay,foreign,foreignInvoice,legacy]);
 runtime=new pg.Client({connectionString:app.toString()});await runtime.connect();
 const principal={actor:{shopId:shop,id:ownerId,role:'OWNER'},sessionHash:session} as G16Principal;
 const run=async(p:G16Principal,id:string,scope=shop)=>{
   await runtime!.query('BEGIN');
   try{
     await runtime!.query("SELECT set_config('app.shop_id',$1,true)",[scope]);
     return await readPaymentSourceTx(runtime as unknown as G16Tx,p,id);
   }finally{await runtime!.query('ROLLBACK');}
 };
 const row=await run(principal,pay);assert.ok(row);
 assert.equal(row.amountMinor,'9007199254740993');assert.equal(row.recordedAt,'2026-12-04T18:00:00.000001Z');
 assert.equal(row.recordedDhakaDay,'2026-12-05');assert.equal(row.receivedOn,'2026-12-04');
 assert.equal(await run(principal,foreignPay),null);
 assert.equal((await run(principal,legacy))?.recordedAt,null);
 const ar=randomUUID(),clearing=randomUUID();
 const chart:JournalAccount[]=[{id:ar,shopId:shop,code:'AR',name:'AR',kind:'ASSET',active:true,revision:'1'},
 {id:clearing,shopId:shop,code:'CLEAR',name:'Cash clearing',kind:'ASSET',active:true,revision:'1'}];
 const mapping:PaymentAccountMapping={shopId:shop,slots:{RECEIVABLE:{accountId:ar,accountRevision:'1'},CASH_RECORDED_CLEARING:{accountId:clearing,accountRevision:'1'}}};
 assert.equal(proposePaymentJournal(row,mapping,chart).status,'PROPOSED');
 assert.equal(proposePaymentJournal((await run(principal,legacy))!,mapping,chart).status,'BLOCKED');
 await assert.rejects(run({...principal,actor:{...principal.actor,id:cashier,role:'CASHIER'},sessionHash:cashSession},pay));
 await assert.rejects(run({...principal,sessionHash:'c'.repeat(64)},pay));
 await assert.rejects(run(principal,pay,foreign));
 await db.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[shop,ownerId]);
 await assert.rejects(run(principal,pay));
});
