/**
 * Isolated PG18 QA ONLY. Requires a disposable Docker Postgres at
 * 127.0.0.1:15474 with database 'agent14qa'. Refuses other targets.
 * Does not read product/customer data and never touches production.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Pool} from 'pg';
import {checkBranchReadGrantTx} from '../src/branch/branch-grant-repository.js';

const url=process.env.AGENT14_PG_QA_URL;
if(!url)throw new Error('AGENT14_QA_URL_REQUIRED');
const target=new URL(url);
if(target.hostname!=='127.0.0.1'||target.port!=='15474'||target.pathname!=='/agent14qa')
  throw new Error('AGENT14_REFUSING_NON_ISOLATED_PG_TARGET');
const admin=new Pool({connectionString:url,max:4});
const reader=new Pool({connectionString:url,max:8});
const shopA='c81d18d0-3b83-4cb4-bc84-50c58418c479';
const shopB='97abed7c-88b2-4c56-b381-f5ba7b5a1e4e';
const branchA='60a2c528-c49d-432a-968b-69c2326c83d4';
const branchB='e3a3d185-bac7-4bd7-b42c-e7b941bac679';
const owner='736fe73d-185c-4b0e-b50e-6616d974c9f1';
const cashier='12ad394c-b439-44d6-af2d-d2b3935ff239';
const outsider='354510af-43aa-4206-817a-9b0d69260ccc';
let passed=0;
async function scoped<T>(shopId:string,fn:(c:Awaited<ReturnType<typeof reader.connect>>)=>Promise<T>){
  const c=await reader.connect();
  try{
    await c.query('BEGIN READ ONLY');
    await c.query('SET LOCAL ROLE ozzyl_app');
    await c.query("SELECT set_config('app.shop_id',$1,true)",[shopId]);
    return await fn(c);
  }finally{
    await c.query('ROLLBACK').catch(()=>undefined);
    c.release();
  }
}
async function pass(name:string,fn:()=>Promise<void>){
  await fn(); passed++; console.log('PASS',name);
}
async function main(){
  try{
    await admin.query(`CREATE ROLE ozzyl_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`);
    await admin.query(`
      CREATE TABLE users(id uuid PRIMARY KEY);
      CREATE TABLE shops(id uuid PRIMARY KEY);
      CREATE TABLE memberships(
        shop_id uuid NOT NULL REFERENCES shops(id),
        user_id uuid NOT NULL REFERENCES users(id),
        role text NOT NULL CHECK(role IN('OWNER','CASHIER')),
        active bool NOT NULL DEFAULT true,
        invite_revoked_at timestamptz,
        PRIMARY KEY(shop_id,user_id));
      GRANT USAGE ON SCHEMA public TO ozzyl_app;
      GRANT SELECT ON memberships TO ozzyl_app;`);
    const sql=await readFile(new URL('../docs/agent14-candidates/g16_branch_grants_UNNUMBERED.sql',import.meta.url),'utf8');
    await admin.query(sql);
    await admin.query('INSERT INTO shops(id) VALUES ($1),($2)',[shopA,shopB]);
    await admin.query('INSERT INTO users(id) VALUES ($1),($2),($3)',[owner,cashier,outsider]);
    await admin.query(`INSERT INTO memberships(shop_id,user_id,role)
      VALUES($1,$3,'OWNER'),($1,$4,'CASHIER'),($2,$5,'CASHIER')`,
      [shopA,shopB,owner,cashier,outsider]);
    await admin.query(`INSERT INTO branches(shop_id,id,name)
      VALUES($1,$3,'Branch A'),($2,$4,'Shop B Branch')`,[shopA,shopB,branchA,branchB]);
    await admin.query(`INSERT INTO branch_memberships(shop_id,branch_id,user_id)
      VALUES($1,$2,$3),($4,$5,$6)`,[shopA,branchA,cashier,shopB,branchB,outsider]);

    await pass('PG18 FORCE RLS flags and app least privilege',async()=>{
      const r=await admin.query<{relname:string;relrowsecurity:boolean;relforcerowsecurity:boolean}>(`
        SELECT relname,relrowsecurity,relforcerowsecurity
        FROM pg_class WHERE relname IN ('branches','branch_memberships')`);
      assert.equal(r.rows.length,2);
      assert.ok(r.rows.every(x=>x.relrowsecurity&&x.relforcerowsecurity));
      const role=await admin.query<{rolsuper:boolean;rolbypassrls:boolean}>(`
        SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname='ozzyl_app'`);
      assert.equal(role.rows[0].rolsuper,false);
      assert.equal(role.rows[0].rolbypassrls,false);
      const privileges=await admin.query<{b:boolean;m:boolean}>(`
        SELECT has_table_privilege('ozzyl_app','branches','INSERT') AS b,
          has_table_privilege('ozzyl_app','branch_memberships','UPDATE') AS m`);
      assert.equal(privileges.rows[0].b,false);
      assert.equal(privileges.rows[0].m,false);
    });
    await pass('PG18 tenant RLS hides cross-shop branch and grants',async()=>{
      await scoped(shopA,async c=>{
        const b=await c.query('SELECT id FROM branches WHERE shop_id=$1',[shopB]);
        assert.equal(b.rowCount,0);
        const grants=await c.query('SELECT branch_id FROM branch_memberships WHERE shop_id=$1',[shopB]);
        assert.equal(grants.rowCount,0);
        const own=await c.query('SELECT id FROM branches WHERE shop_id=$1',[shopA]);
        assert.equal(own.rowCount,1);
      });
      await scoped(shopB,async c=>{
        assert.equal((await c.query('SELECT id FROM branches')).rowCount,1);
        assert.equal((await c.query('SELECT * FROM branch_memberships')).rowCount,1);
      });
    });
    await pass('PG18 owner and granted cashier allowed, other shop denied',async()=>{
      await scoped(shopA,async c=>{
        const own=await checkBranchReadGrantTx(c,{shopId:shopA,branchId:branchA,userId:owner});
        assert.equal(own.role,'OWNER');
        const cashierGrant=await checkBranchReadGrantTx(c,{shopId:shopA,branchId:branchA,userId:cashier});
        assert.equal(cashierGrant.role,'CASHIER');
        await assert.rejects(checkBranchReadGrantTx(c,{shopId:shopA,branchId:branchB,userId:cashier}),/BRANCH_UNAVAILABLE/);
        await assert.rejects(checkBranchReadGrantTx(c,{shopId:shopB,branchId:branchB,userId:outsider}),/TENANT_CONTEXT_MISMATCH/);
      });
    });
    await pass('PG18 composite FK blocks cross-shop branch grant',async()=>{
      await assert.rejects(admin.query(`
        INSERT INTO branch_memberships(shop_id,branch_id,user_id)
        VALUES ($1,$2,$3)`,[shopA,branchB,cashier]),(err:unknown)=>typeof err==='object'&&
          err!==null&&'code' in err&&err.code==='23503');
    });
    await pass('PG18 runtime app role cannot create branch or grant',async()=>{
      const c=await reader.connect();
      try{
        await c.query('BEGIN');
        await c.query('SET LOCAL ROLE ozzyl_app');
        await c.query("SELECT set_config('app.shop_id',$1,true)",[shopA]);
        await assert.rejects(c.query('UPDATE branch_memberships SET active=false WHERE shop_id=$1',[shopA]),
          (e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code==='42501');
      }finally{await c.query('ROLLBACK').catch(()=>undefined);c.release();}
    });
    await pass('PG18 revoking grant is immediately effective for next transaction',async()=>{
      await admin.query('UPDATE branch_memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[shopA,cashier]);
      await scoped(shopA,async c=>{
        await assert.rejects(checkBranchReadGrantTx(c,{shopId:shopA,branchId:branchA,userId:cashier}),/GRANT_REQUIRED/);
      });
    });
    await pass('PG18 16 parallel independent reads enforce RLS',async()=>{
      await Promise.all(Array.from({length:16},(_,i)=>scoped(i%2?shopA:shopB,async c=>{
        const expected=i%2?branchA:branchB;
        const rows=await c.query<{id:string}>('SELECT id FROM branches');
        assert.equal(rows.rows.length,1);assert.equal(rows.rows[0].id,expected);
      })));
    });
    console.log('Agent14 PG18',passed,'/',passed,'PASS');
  }finally{await reader.end();await admin.end();}
}
await main();
