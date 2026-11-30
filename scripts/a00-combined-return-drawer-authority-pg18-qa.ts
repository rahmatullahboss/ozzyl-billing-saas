/** A00 focused post-integration authority QA. Synthetic g16qa only; no committed mutations. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'].some(k=>process.env[k]))throw Error('QA_ONLY');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const url=(r:string)=>`postgres://${r}@127.0.0.1:${port}/g16qa`;
const admin=new pg.Client({connectionString:url('postgres')});const app=new pg.Client({connectionString:url('ozzyl_app')});
let n=0;
const pass=(label:string)=>console.log('A00_AUTHORITY_PASS',++n,label);
try{
 await admin.connect();await app.connect();
 const proof=(await admin.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger")).rows[0];
 assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.equal(proof.ledger,87);
 const signatures=[
 ['g16_post_original_manual_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text)','ozzyl_g16_shift_handover_writer',true],
 ['g16_restore_original_full_tracked_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)','ozzyl_g16_bill_poster',true],
 ['g16_restore_original_loose_full_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)','ozzyl_g16_bill_poster',false],
 ['g16_restore_original_sealed_full_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)','ozzyl_g16_bill_poster',false]
 ] as const;
 for(const [sig,role,allowed] of signatures){
 const c=(await admin.query(`SELECT p.prosecdef,r.rolname,p.proconfig,
 has_function_privilege('ozzyl_app',p.oid,'EXECUTE') AS app,
 pg_has_role('ozzyl_app',r.oid,'USAGE') AS role_member,
 NOT r.rolcanlogin AND NOT r.rolinherit AND NOT r.rolsuper AND NOT r.rolbypassrls AND NOT r.rolcreatedb AND NOT r.rolcreaterole AND NOT r.rolreplication AS restricted,
 EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_exec
 FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid=to_regprocedure($1)`,['public.'+sig])).rows[0];
 assert.ok(c,sig);assert.equal(c.prosecdef,true,sig);assert.equal(c.rolname,role,sig);assert.ok(c.proconfig?.includes('search_path=pg_catalog, public'),sig);
 assert.equal(c.app,allowed,sig);assert.equal(c.role_member,false,sig);assert.equal(c.restricted,true,sig);assert.equal(c.public_exec,false,sig);
 }
 pass('exact four definer signatures, fixed path, restricted owners, private inner return writers');
 const f=(await admin.query(`SELECT s.shop_id,s.id,s.branch_id,s.cashier_user_id,sh.owner_user_id,t.token_hash
 FROM cash_shifts s JOIN shops sh ON sh.id=s.shop_id JOIN g16_shop_authority a ON a.shop_id=s.shop_id AND a.mode='ACTIVE'
 JOIN sessions t ON t.user_id=sh.owner_user_id AND t.expires_at>now()
 WHERE sh.slug LIKE 'cashqa-%' AND s.status='OPEN' LIMIT 1`)).rows[0];
 assert.ok(f,'run original handover test first');
 await app.query('BEGIN');
 try{
 await app.query("SELECT set_config('app.shop_id',$1,true)",[f.shop_id]);
 const deny=async(sql:string,args:unknown[],code='42501')=>{
   await app.query('SAVEPOINT deny_probe');
   try{await assert.rejects(app.query(sql,args),(e:unknown)=>(e as {code?:string}).code===code);}
   finally{await app.query('ROLLBACK TO SAVEPOINT deny_probe');await app.query('RELEASE SAVEPOINT deny_probe');}
 };
 const cmd='SELECT * FROM public.g16_post_original_manual_drawer($1,$2,$3,$4,$5,$6,$7,$8,$9)';
 const params=[f.shop_id,f.id,f.owner_user_id,f.token_hash,'CASH_TOPUP','1','Synthetic scoped replay QA',null,randomUUID()];
 const bad=[...params];bad[3]='0'.repeat(64);await deny(cmd,bad);
 const wrongTenant=[...params];wrongTenant[0]=randomUUID();await deny(cmd,wrongTenant);
 pass('manual drawer definer denies invalid session and cross-tenant scope');
 for(const name of ['g16_restore_original_loose_full_return','g16_restore_original_sealed_full_return'])
   await deny('SELECT public.'+name+'($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)',[f.shop_id,randomUUID(),randomUUID(),f.owner_user_id,f.token_hash,1,null,randomUUID(),'[]']);
 pass('app cannot call either private return writer directly even with owner session');
 const first=(await app.query(cmd,params)).rows[0];const replay=(await app.query(cmd,params)).rows[0];
 assert.deepEqual(replay,first);
 const changed=[...params];changed[5]='2';await deny(cmd,changed,'23514');
 const count=(await app.query('SELECT count(*)::int n FROM cash_drawer_events WHERE shop_id=$1 AND shift_id=$2 AND g16_manual_request_key=$3',[f.shop_id,f.id,params[8]])).rows[0];
 assert.equal(count.n,1);
 pass('authenticated direct adjustment command exact replay, mismatched replay denial and single immutable event');
 }finally{await app.query('ROLLBACK');}
 console.log('A00_AUTHORITY_SUMMARY',n+'/'+n+' PASS; rolled back synthetic mutations');
}finally{await app.end();await admin.end();}
