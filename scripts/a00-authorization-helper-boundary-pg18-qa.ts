/** Direct PG18 test: original helper ownership, scope, and revocation locking. */
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'].some(k=>process.env[k]))throw Error('QA_ONLY');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^\d{4,5}$/);assert.ok(Number(port)>=1024);
const client=(role:string)=>new pg.Client({connectionString:'postgres://'+role+'@127.0.0.1:'+port+'/g16qa',connectionTimeoutMillis:3000});
const admin=client('postgres'),app=client('ozzyl_app'),executor=client('g16_writer'),revoker=client('postgres');
const [shop,other,owner,cashier,foreignOwner,branch,foreignBranch,location]=Array.from({length:8},()=>randomUUID());
const hash=()=>createHash('sha256').update(randomUUID()).digest('hex');
const ownerHash=hash(),cashierHash=hash(),expiredHash=hash();
let groups=0;
const pass=(label:string)=>console.log('AUTH_BOUNDARY_PASS',++groups,label);
const scoped=async(c:pg.Client,fn:()=>Promise<void>)=>{
 await c.query('BEGIN');
 try{await c.query("SELECT set_config('app.shop_id',$1,true)",[shop]);await fn();await c.query('COMMIT');}
 catch(e){await c.query('ROLLBACK');throw e;}
};
const yes=async(c:pg.Client,sql:string,args:unknown[])=>{assert.equal((await c.query(sql,args)).rows[0].ok,true);};
const deny=async(c:pg.Client,sql:string,args:unknown[],message:string,code='42501')=>{
 await c.query('SAVEPOINT rejected');
 try{await assert.rejects(c.query(sql,args),(e:unknown)=>{
   const x=e as {code?:string;message?:string};return x.code===code&&(!message||x.message?.includes(message));
 });}finally{await c.query('ROLLBACK TO SAVEPOINT rejected');await c.query('RELEASE SAVEPOINT rejected');}
};
const actor='SELECT public.g16_assert_actor($1,$2,$3,$4,$5) AS ok';
const branchLock='SELECT public.g16_lock_active_branch($1,$2,$3,$4) AS ok';
const target='SELECT public.g16_assert_target_cashier($1,$2) AS ok';
const opening='SELECT public.g16_assert_opening_participant($1,$2,$3,$4) AS ok';
try{
 await Promise.all([admin.connect(),app.connect(),executor.connect(),revoker.connect()]);
 const proof=(await admin.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger")).rows[0];assert.equal(proof.db,'g16qa');assert.equal(Math.floor(proof.v/10000),18);assert.ok([87,230,231,232].includes(proof.ledger),'unexpected ledger '+proof.ledger);
 await scoped(admin,async()=>{
  for(const id of [owner,cashier,foreignOwner]){
   await admin.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Authority QA','synthetic',now())",[id,id+'@example.invalid']);
  }
  for(const [id,who] of [[shop,owner],[other,foreignOwner]])await admin.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,'Synthetic authority QA',$3,now()+interval '30 days')",[id,'authqa-'+id.slice(0,13),who]);
  await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($1,$3,'CASHIER',true),($4,$5,'OWNER',true)",[shop,owner,cashier,other,foreignOwner]);
  await admin.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day'),($3,$4,now()+interval '1 day'),($5,$4,now()-interval '1 day')",[ownerHash,owner,cashierHash,cashier,expiredHash]);
  await admin.query("INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'QA','QA branch',$3),($4,$5,'QA','Foreign branch',$6)",[shop,branch,owner,other,foreignBranch,foreignOwner]);
  await admin.query("INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$3,$4)",[shop,branch,cashier,owner]);
  await admin.query("INSERT INTO inventory_locations(shop_id,id,branch_id,code,name,kind,created_by) VALUES($1,$2,$3,'QA','QA shelf','SALEABLE',$4)",[shop,location,branch,owner]);
 });
 const role='ozzyl_g16_authority_reader';
 const helpers=(await admin.query("SELECT proname,pg_get_userbyid(proowner) owner,prosecdef,proconfig FROM pg_proc WHERE proname=ANY($1::text[])",[['g16_assert_actor','g16_lock_active_branch','g16_assert_target_cashier','g16_assert_opening_participant']])).rows;
 assert.equal(helpers.length,4);for(const x of helpers){assert.equal(x.owner,role);assert.equal(x.prosecdef,true);assert.deepEqual(x.proconfig,['search_path=pg_catalog, public']);}
 assert.equal((await admin.query("SELECT pg_has_role('ozzyl_app',$1,'MEMBER') OR pg_has_role('g16_writer',$1,'MEMBER') AS reachable",[role])).rows[0].reachable,false);
 const perms=(await admin.query("SELECT has_column_privilege($1,'public.sessions','expires_at','UPDATE') mutate_session,has_column_privilege($1,'public.memberships','active','UPDATE') mutate_member,has_column_privilege($1,'public.shops','subscription_mode','UPDATE') mutate_shop,has_column_privilege($1,'public.branches','active','UPDATE') mutate_branch,has_column_privilege($1,'public.branch_memberships','active','UPDATE') mutate_grant,has_column_privilege($1,'public.inventory_locations','active','UPDATE') mutate_location,has_any_column_privilege($1,'public.users','SELECT') read_users,has_any_column_privilege($1,'public.catalog_products','UPDATE') mutate_stock",[role])).rows[0];assert.ok(Object.values(perms).every(x=>x===false));
 pass('four original helpers have isolated no-login owner and no business-data mutation permissions');
 await scoped(app,async()=>{
  await yes(app,actor,[shop,owner,ownerHash,'OWNER',true]);
  await yes(app,actor,[shop,cashier,cashierHash,'CASHIER',false]);
  await yes(app,branchLock,[shop,branch,owner,'OWNER']);
  await yes(app,branchLock,[shop,branch,cashier,'CASHIER']);
  await deny(app,actor,[shop,cashier,expiredHash,'CASHIER',false],'G16_SESSION_REVOKED');
  await deny(app,actor,[shop,owner,hash(),'OWNER',true],'G16_SESSION_REVOKED');
  await deny(app,actor,[shop,cashier,cashierHash,'OWNER',true],'G16_MEMBERSHIP_REVOKED');
  await deny(app,actor,[other,owner,ownerHash,'OWNER',true],'G16_EXECUTOR_CONTEXT_DENIED');
  await deny(app,branchLock,[shop,branch,cashier,'OWNER'],'G16_MEMBERSHIP_REVOKED');
  await deny(app,branchLock,[shop,branch,cashier,null],'G16_ROLE_REJECTED');
  await deny(app,branchLock,[shop,foreignBranch,owner,'OWNER'],'G16_BRANCH_INACTIVE');
  await deny(app,target,[shop,cashier],'permission denied');
  await deny(app,opening,[shop,cashier,location,false],'permission denied');
 });
 pass('app original authorization and foreign tenant/role/session/target-call rejection');
 await scoped(executor,async()=>{
  await yes(executor,actor,[shop,cashier,cashierHash,'CASHIER',false]);
  await yes(executor,target,[shop,cashier]);
  await yes(executor,opening,[shop,cashier,location,false]);
  await yes(executor,opening,[shop,owner,location,true]);
  await deny(executor,target,[shop,owner],'G16_TARGET_NOT_ACTIVE_CASHIER');
  await deny(executor,opening,[shop,cashier,location,true],'G16_OPENING_MEMBER_REVOKED');
  await deny(executor,opening,[other,cashier,location,false],'G16_OPENING_EXECUTOR_DENIED');
 });
 pass('executor target and opening membership rules retained');
 // Hold original row locks across a second connection. A genuine lock timeout
 // proves that a revocation cannot slip between verification and commit.
 const blocked=async(sql:string,args:unknown[])=>{
  await revoker.query('BEGIN');
  try{await revoker.query("SET LOCAL lock_timeout='150ms'");await assert.rejects(revoker.query(sql,args),(e:unknown)=>(e as {code?:string}).code==='55P03');}
  finally{await revoker.query('ROLLBACK');}
 };
 await scoped(executor,async()=>{
  await yes(executor,actor,[shop,cashier,cashierHash,'CASHIER',false]);
  await yes(executor,branchLock,[shop,branch,cashier,'CASHIER']);
  await yes(executor,opening,[shop,cashier,location,false]);
  await blocked('DELETE FROM public.sessions WHERE token_hash=$1',[cashierHash]);
  await blocked('UPDATE public.memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[shop,cashier]);
  await blocked("UPDATE public.shops SET subscription_disabled_at=now() WHERE id=$1",[shop]);
  await blocked('UPDATE public.branches SET active=false WHERE shop_id=$1 AND id=$2',[shop,branch]);
  await blocked('UPDATE public.branch_memberships SET active=false,revoked_at=now() WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3',[shop,branch,cashier]);
  await blocked('UPDATE public.inventory_locations SET active=false WHERE shop_id=$1 AND id=$2',[shop,location]);
 });
 pass('all six original row locks serialize concurrent revocation until the checked transaction commits');
 await admin.query('DELETE FROM public.sessions WHERE token_hash=$1',[cashierHash]);
 await admin.query('UPDATE public.branch_memberships SET active=false,revoked_at=now() WHERE shop_id=$1 AND branch_id=$2 AND user_id=$3',[shop,branch,cashier]);
 await scoped(app,async()=>{
  await deny(app,actor,[shop,cashier,cashierHash,'CASHIER',false],'G16_SESSION_REVOKED');
  await deny(app,branchLock,[shop,branch,cashier,'CASHIER'],'G16_BRANCH_GRANT_REQUIRED');
 });
 await scoped(executor,async()=>{await deny(executor,opening,[shop,cashier,location,false],'G16_OPENING_BRANCH_GRANT_REVOKED');});
 pass('actual committed session and branch revocations deny all next operations');
 await scoped(admin,async()=>{
  await admin.query('SET LOCAL ROLE ozzyl_g16_authority_reader');
  await deny(admin,'UPDATE public.sessions SET expires_at=now() WHERE token_hash=$1',[ownerHash],'permission denied');
  await deny(admin,"UPDATE public.memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,owner],'permission denied');
  await deny(admin,'UPDATE public.sessions SET g16_auth_lock_anchor=1 WHERE token_hash=$1',[ownerHash],'','23514');
  await deny(admin,'SELECT password_hash FROM public.users',[],'permission denied');
  await deny(admin,'SELECT * FROM public.invoice_payments',[],'permission denied');
  await admin.query('RESET ROLE');
 });
 pass('restricted role cannot mutate original identity or money or read user credentials; inert lock anchor enforced');
 console.log('AUTH_BOUNDARY_SUMMARY '+groups+'/'+groups+' PASS');
}finally{await Promise.all([admin.end(),app.end(),executor.end(),revoker.end()]);}
