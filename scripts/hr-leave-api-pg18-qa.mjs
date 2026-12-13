import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_TEST_ONLY');
for(const k of['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','HR_LEAVE_DECISION_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 if(process.env[k])throw Error('EXTERNAL_DATABASE_FORBIDDEN_'+k);
const tag='hr-leave-api-'+randomBytes(4).toString('hex'),db='hrleaveapi';
const password=randomBytes(24).toString('hex'),appPassword=randomBytes(24).toString('hex'),
 writerPassword=randomBytes(24).toString('hex');
const d=args=>execFileSync('docker',args,{encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}).trim();
let started=false,client;
try{
 d(['run','--rm','-d','--pull=never','--name',tag,'--publish','127.0.0.1::5432',
  '-e','POSTGRES_DB='+db,'-e','POSTGRES_PASSWORD='+password,'postgres:18']);started=true;
 const port=/^127\.0\.0\.1:(\d+)$/.exec(d(['port',tag,'5432/tcp']))?.[1];assert.ok(port);
 const ownerUrl='postgres://postgres:'+password+'@127.0.0.1:'+port+'/'+db;
 for(let i=0;i<90;i++){const c=new pg.Client({connectionString:ownerUrl,connectionTimeoutMillis:1000});try{await c.connect();client=c;break;}catch{await c.end().catch(()=>{});await sleep(200);}}
 assert.ok(client);
 await client.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{NODE_ENV:'test',DATABASE_OWNER_URL:ownerUrl,
  DATABASE_URL:'postgres://ozzyl_app:'+appPassword+'@127.0.0.1:'+port+'/'+db,
  DATABASE_APP_PASSWORD:appPassword,DATABASE_APP_POOL_MAX:'2'});
 const {MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 const migration='317_hr_leave_decision_integrity.sql';
 assert.equal(MIGRATION_FILES.at(-1),migration);
 // Only this disposable fixture temporarily selects the canonical historical prefix.
 // Restore the real manifest before the upgrade; never change the production migrator.
 const historicalPrefix=MIGRATION_FILES.pop();
 const {migrate}=await import('../src/migrate.ts');
 try{await migrate();}finally{MIGRATION_FILES.push(historicalPrefix);}
 const sql=readFileSync(new URL('../sql/'+migration,import.meta.url),'utf8');
 const installed=(await client.query("SELECT 1 FROM pg_extension WHERE extname='btree_gist'")).rowCount>0;
 if(!installed){
   await assert.rejects(client.query(sql),
     error=>error?.code==='P0001'&&error?.message==='HR_LEAVE_BTREE_GIST_EXTENSION_REQUIRED');
 }
 await client.query('CREATE EXTENSION IF NOT EXISTS btree_gist');
 // Simulate historical duplicate approved dates in disposable PG18. Admission
 // MUST stop; never auto-fix historical leave decisions.
 const legacyShop='66666666-6666-4666-8666-666666666666';
 const legacyUser='33333333-3333-4333-8333-333333333333';
 const legacyEmp='77777777-7777-4777-8777-777777777777';
 await client.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,'legacy@example.com','Legacy','x',now())",[legacyUser]);
 await client.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,'legacy-hr','Legacy HR',$2,now()+interval '30 days')",[legacyShop,legacyUser]);
 await client.query("INSERT INTO hr_employees(id,shop_id,name,phone,role_title,department,join_date,status) VALUES($1,$2,'Legacy worker','1711000000','Cashier','Sales','2026-01-01','active')",[legacyEmp,legacyShop]);
 // This intentionally inconsistent historical PENDING row must hold admission.
 await client.query("INSERT INTO hr_leave_requests(shop_id,employee_id,from_date,to_date,leave_type,status,decided_by,decided_at) VALUES($1,$2,'2026-12-01','2026-12-02','CASUAL','PENDING',$3,now())",[legacyShop,legacyEmp,legacyUser]);
 await assert.rejects(client.query(sql),e=>e?.code==='P0001'&&e?.message==='HR_LEAVE_HISTORICAL_DECISION_EVIDENCE_HOLD');
 await client.query("DELETE FROM hr_leave_requests WHERE shop_id=$1",[legacyShop]);
 // Both APPROVED legacy rows have valid audit evidence; overlap itself must
 // still hold migration admission without silently rewriting historical facts.
 await client.query("INSERT INTO hr_leave_requests(shop_id,employee_id,from_date,to_date,leave_type,status,decided_by,decided_at) VALUES($1,$2,'2026-12-01','2026-12-03','CASUAL','APPROVED',$3,now()),($1,$2,'2026-12-03','2026-12-04','SICK','APPROVED',$3,now())",[legacyShop,legacyEmp,legacyUser]);
 await assert.rejects(client.query(sql),e=>e?.code==='P0001'&&e?.message==='HR_LEAVE_EXISTING_APPROVED_OVERLAP_HOLD');
 await client.query('DELETE FROM shops WHERE id=$1',[legacyShop]);
 await client.query('DELETE FROM users WHERE id=$1',[legacyUser]);
 // Same candidate must be admissible only on the now-clean isolated fixture.
 // Check the caller's settings INSIDE the surrounding transaction, so a
 // transaction-local setting leak cannot hide behind an implicit COMMIT.
 await client.query('BEGIN');
 try{
   await client.query("SET LOCAL row_security=on");
   await client.query("SET LOCAL lock_timeout='2s'");
   await client.query(sql);
   assert.equal((await client.query('SHOW row_security')).rows[0].row_security,'on');
   assert.equal((await client.query('SHOW lock_timeout')).rows[0].lock_timeout,'2s');
   // Roll back the manual rehearsal, then run the real canonical upgrade.
   await client.query('ROLLBACK');
 }catch(error){
   await client.query('ROLLBACK');
   throw error;
 }
 await migrate();
 const receipt=(await client.query('SELECT checksum FROM schema_migrations WHERE filename=$1',[migration])).rows[0];
 assert.equal(receipt?.checksum,createHash('sha256').update(sql).digest('hex'));
 await migrate();
 // Disposable QA-only LOGIN. Production credentials remain owner-provisioned.
 await client.query("CREATE ROLE hr_leave_qa_writer LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD '"+writerPassword+"'");
 await client.query('GRANT ozzyl_hr_leave_decision_writer TO hr_leave_qa_writer WITH INHERIT TRUE');
 process.env.HR_LEAVE_DECISION_DATABASE_URL=
   'postgres://hr_leave_qa_writer:'+writerPassword+'@127.0.0.1:'+port+'/'+db;
 process.env.HR_LEAVE_LOCAL_QA='YES';
 const {pool,scopedTx}=await import('../src/db.ts');
 const {scopedHrLeaveDecisionTx,closeHrLeaveWriterForLocalQa,isIsolatedHrLeaveWriter}=
   await import('../src/hr/leave-decision-writer.ts');
 assert.equal(isIsolatedHrLeaveWriter(process.env.DATABASE_URL,ownerUrl,
   process.env.HR_LEAVE_DECISION_DATABASE_URL),true);
 assert.equal(isIsolatedHrLeaveWriter(process.env.DATABASE_URL,ownerUrl,
   process.env.DATABASE_URL),false);
 const acl=await client.query("SELECT has_column_privilege('ozzyl_app','public.hr_leave_requests','status','UPDATE') AS generic_writer,has_column_privilege('hr_leave_qa_writer','public.hr_leave_requests','status','UPDATE') AS restricted_writer");
 assert.equal(acl.rows[0].generic_writer,false);
 assert.equal(acl.rows[0].restricted_writer,true);
 // row_security=off deliberately errors under a tenant-bound RLS role. A
 // cross-tenant historical audit must not silently see only that role's shop.
 await assert.rejects(scopedTx('44444444-4444-4444-8444-444444444444',async tx=>{
   await tx.query("SELECT set_config('row_security','off',true)");
   return tx.query("SELECT count(*) FROM public.hr_leave_requests");
 }),error=>error?.code==='42501');
 const {buildApp}=await import('../src/app.ts');
 const app=await buildApp();
 const shop='44444444-4444-4444-8444-444444444444', otherShop='55555555-5555-4555-8555-555555555555';
 const owner='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222';
 const ownerTok='a'.repeat(64), otherTok='b'.repeat(64);
 const hashTok=s=>createHash('sha256').update(s).digest('hex');
 await client.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,'o@example.com','O','x',now()),($2,'o2@example.com','O2','x',now())`,[owner,other]);
 await client.query(`INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,'s1','S1',$2,now()+interval '30 days'),($3,'s2','S2',$4,now()+interval '30 days')`,[shop,owner,otherShop,other]);
 await client.query(`INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true),($3,$4,'OWNER',true)`,[shop,owner,otherShop,other]);
 await client.query(`INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour'),($3,$4,now()+interval '1 hour')`,[hashTok(ownerTok),owner,hashTok(otherTok),other]);

 const empRes=await app.inject({method:'POST',url:`/api/shops/${shop}/hr/employees`,headers:{cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'},payload:{name:'Rahim',phone:'+8801711000000',roleTitle:'Cashier',department:'Sales',joinDate:'2026-12-01',status:'active'}});
 assert.equal(empRes.statusCode,200);
 const emp=empRes.json();

 const noAuth=await app.inject({method:'GET',url:`/api/shops/${shop}/hr/leaves`});
 assert.equal(noAuth.statusCode,401);

 const create=await app.inject({method:'POST',url:`/api/shops/${shop}/hr/leaves`,headers:{cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'},payload:{employeeId:emp.id,fromDate:'2026-12-12',toDate:'2026-12-13',leaveType:'CASUAL',reason:'Family'}});
 assert.equal(create.statusCode,200);
 const leave=create.json();
 assert.equal(leave.status,'PENDING');

 const decide=await app.inject({method:'POST',url:`/api/shops/${shop}/hr/leaves/${leave.id}/decision`,headers:{cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'},payload:{status:'APPROVED'}});
 assert.equal(decide.statusCode,200);
 assert.equal(decide.json().status,'APPROVED');
 const auditBefore=(await client.query('SELECT decided_at,updated_at,decided_by FROM hr_leave_requests WHERE id=$1',[leave.id])).rows[0];
 const replay=await app.inject({method:'POST',url:`/api/shops/${shop}/hr/leaves/${leave.id}/decision`,headers:{cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'},payload:{status:'APPROVED'}});
 assert.equal(replay.statusCode,200);
 const overwrite=await app.inject({method:'POST',url:`/api/shops/${shop}/hr/leaves/${leave.id}/decision`,headers:{cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'},payload:{status:'REJECTED'}});
 assert.equal(overwrite.statusCode,409);
 assert.equal(overwrite.json().code,'LEAVE_DECISION_FINAL');
 assert.deepEqual((await client.query('SELECT decided_at,updated_at,decided_by FROM hr_leave_requests WHERE id=$1',[leave.id])).rows[0],auditBefore);
 const invalidDate=await app.inject({method:'POST',url:`/api/shops/${shop}/hr/leaves`,headers:{cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'},payload:{employeeId:emp.id,fromDate:'2026-11-30',toDate:'2026-12-01',leaveType:'CASUAL'}});
 assert.equal(invalidDate.statusCode,409);
 const crossDecision=await app.inject({method:'POST',url:`/api/shops/${shop}/hr/leaves/${leave.id}/decision`,headers:{cookie:`ozzyl_session=${otherTok}`,'x-ozzyl-client':'1'},payload:{status:'APPROVED'}});
 assert.equal(crossDecision.statusCode,403);

 const ownerHeaders={cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'};
 const createLeave=async(fromDate,toDate)=>{
   const r=await app.inject({method:'POST',url:`/api/shops/${shop}/hr/leaves`,headers:ownerHeaders,
     payload:{employeeId:emp.id,fromDate,toDate,leaveType:'SICK'}});
   assert.equal(r.statusCode,200);
   return r.json();
 };
 const decideLeave=(id,status='APPROVED')=>app.inject({method:'POST',
   url:`/api/shops/${shop}/hr/leaves/${id}/decision`,
   headers:ownerHeaders,payload:{status}});
 const conflicting=await createLeave('2026-12-13','2026-12-15');
 const overlap=await decideLeave(conflicting.id);
 assert.equal(overlap.statusCode,409);
 assert.equal(overlap.json().code,'LEAVE_APPROVAL_OVERLAP');
 const savedConflict=(await client.query('SELECT status,decided_by,decided_at FROM hr_leave_requests WHERE id=$1',[conflicting.id])).rows[0];
 assert.equal(savedConflict.status,'PENDING');
 assert.equal(savedConflict.decided_by,null);
 assert.equal(savedConflict.decided_at,null);
 // Generic POS SQL MUST NOT update approved decisions, even using raw SQL.
 await assert.rejects(scopedTx(shop,tx=>tx.query(
   "UPDATE public.hr_leave_requests SET status='APPROVED',decided_by=$3,decided_at=now() WHERE shop_id=$1 AND id=$2",
   [shop,conflicting.id,owner]
 )),error=>error?.code==='42501');
 // The independent writer cannot bypass the overlap or decision-evidence rules.
 const proof={id:owner,shopId:shop,role:'OWNER',sessionTokenHash:hashTok(ownerTok)};
 await assert.rejects(scopedHrLeaveDecisionTx(proof,tx=>tx.query(
   "UPDATE public.hr_leave_requests SET status='APPROVED',decided_by=$3,decided_at=now() WHERE shop_id=$1 AND id=$2",
   [shop,conflicting.id,owner]
 )),error=>error?.code==='23P01'&&error?.constraint==='hr_leave_approved_no_overlap');
 await assert.rejects(scopedHrLeaveDecisionTx(proof,tx=>tx.query(
   "UPDATE public.hr_leave_requests SET status='REJECTED' WHERE shop_id=$1 AND id=$2",
   [shop,conflicting.id]
 )),error=>error?.code==='23514'&&error?.constraint==='hr_leave_decision_evidence_guard');
 await assert.rejects(scopedTx(shop,tx=>tx.query(
   "INSERT INTO public.hr_leave_requests(shop_id,employee_id,from_date,to_date,leave_type,status) VALUES($1,$2,'2026-12-16','2026-12-16','CASUAL','APPROVED')",
   [shop,emp.id]
 )),error=>error?.code==='23514'&&error?.constraint==='hr_leave_pending_insert_guard');
 await assert.rejects(scopedHrLeaveDecisionTx(proof,tx=>tx.query(
   "UPDATE public.hr_leave_requests SET status='CANCELLED' WHERE shop_id=$1 AND id=$2",
   [shop,leave.id]
 )),error=>error?.code==='23514'&&error?.constraint==='hr_leave_terminal_decision_guard');
 // Role identities and session proofs are required on every restricted write.
 const roleAcl=(await client.query(`
   SELECT pg_has_role('ozzyl_app','ozzyl_hr_leave_decision_writer','MEMBER') AS app_member,
     has_any_column_privilege('hr_leave_qa_writer','public.sessions','INSERT') AS session_insert,
     has_column_privilege('hr_leave_qa_writer','public.memberships','active','UPDATE') AS membership_update
 `)).rows[0];
 assert.equal(roleAcl.app_member,false);
 assert.equal(roleAcl.session_insert,false);
 assert.equal(roleAcl.membership_update,false);
 const restrictedReads=(await client.query(`
   SELECT
    has_column_privilege('hr_leave_qa_writer','public.users','password_hash','SELECT') AS password_hash,
    has_column_privilege('hr_leave_qa_writer','public.hr_employees','base_salary_minor','SELECT') AS base_salary,
    has_column_privilege('hr_leave_qa_writer','public.shops','subscription_mode','SELECT') AS subscription,
    has_column_privilege('hr_leave_qa_writer','public.users','email_verified_at','SELECT') AS verification,
    has_column_privilege('hr_leave_qa_writer','public.sessions','expires_at','SELECT') AS expiry
 `)).rows[0];
 assert.equal(restrictedReads.password_hash,false);
 assert.equal(restrictedReads.base_salary,false);
 assert.equal(restrictedReads.subscription,false);
 assert.equal(restrictedReads.verification,true);
 assert.equal(restrictedReads.expiry,true);
 const writerScope=(await client.query("SELECT has_column_privilege('hr_leave_qa_writer','public.hr_leave_requests','reason','UPDATE') AS can_change_reason,has_column_privilege('ozzyl_app','public.hr_leave_requests','reason','UPDATE') AS app_can_change_reason")).rows[0];
 assert.equal(writerScope.can_change_reason,false);
 assert.equal(writerScope.app_can_change_reason,true);
 // A dedicated HR login must refuse accidental inheritance of an auth/session
 // writer capability. This grant/revoke exists only inside the disposable DB.
 await client.query('GRANT ozzyl_auth_session_writer TO hr_leave_qa_writer WITH INHERIT TRUE');
 await assert.rejects(scopedHrLeaveDecisionTx(proof,async()=>undefined),
   error=>error?.statusCode===503&&error?.code==='HR_LEAVE_DECISION_WRITER_NOT_READY');
 await client.query('REVOKE ozzyl_auth_session_writer FROM hr_leave_qa_writer');
 // A general POS SQL role (or unexpected write grants) must never be combined
 // with the restricted approval login, even in a privileged DB setup.
 await client.query('GRANT ozzyl_app TO hr_leave_qa_writer WITH INHERIT TRUE');
 await assert.rejects(scopedHrLeaveDecisionTx(proof,async()=>undefined),
   error=>error?.statusCode===503&&error?.code==='HR_LEAVE_DECISION_WRITER_NOT_READY');
 await client.query('REVOKE ozzyl_app FROM hr_leave_qa_writer');
 await client.query('GRANT UPDATE(reason) ON public.hr_leave_requests TO hr_leave_qa_writer');
 await assert.rejects(scopedHrLeaveDecisionTx(proof,async()=>undefined),
   error=>error?.statusCode===503&&error?.code==='HR_LEAVE_DECISION_WRITER_NOT_READY');
 await client.query('REVOKE UPDATE(reason) ON public.hr_leave_requests FROM hr_leave_qa_writer');
 // Missing read privilege must not leak a raw SQL error or produce an
 // APPROVED decision; the server reports a controlled 503 readiness failure.
 await client.query('REVOKE SELECT(id,email_verified_at) ON public.users FROM ozzyl_hr_leave_decision_writer');
 await assert.rejects(scopedHrLeaveDecisionTx(proof,async()=>undefined),
   error=>error?.statusCode===503&&error?.code==='HR_LEAVE_DECISION_WRITER_NOT_READY');
 await client.query('GRANT SELECT(id,email_verified_at) ON public.users TO ozzyl_hr_leave_decision_writer');
 // Repo itself requires current Owner proof, not only the independent SQL LOGIN.
 await assert.rejects(scopedHrLeaveDecisionTx({...proof,role:'CASHIER'},
   async()=>undefined),error=>error?.statusCode===403);
 await assert.rejects(scopedHrLeaveDecisionTx({...proof,sessionTokenHash:''},
   async()=>undefined),error=>error?.statusCode===403);
 await assert.rejects(scopedHrLeaveDecisionTx({...proof,shopId:otherShop},
   async()=>undefined),error=>error?.statusCode===403);
 await client.query("UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2",[shop,owner]);
 await assert.rejects(scopedHrLeaveDecisionTx(proof,async()=>undefined),
   error=>error?.statusCode===403);
 await client.query("UPDATE memberships SET active=true WHERE shop_id=$1 AND user_id=$2",[shop,owner]);
 await client.query("UPDATE sessions SET expires_at=now()-interval '1 minute' WHERE token_hash=$1",[hashTok(ownerTok)]);
 await assert.rejects(scopedHrLeaveDecisionTx(proof,async()=>undefined),
   error=>error?.statusCode===403);
 await client.query("UPDATE sessions SET expires_at=now()+interval '1 hour' WHERE token_hash=$1",[hashTok(ownerTok)]);
 // Prove the second owner check prevents committing a pending->terminal write
 // when the session is revoked after the first check but before COMMIT.
 await assert.rejects(scopedHrLeaveDecisionTx(proof,async tx=>{
   await tx.query(
     "UPDATE public.hr_leave_requests SET status='REJECTED',decided_by=$3,decided_at=now(),updated_at=now() WHERE shop_id=$1 AND id=$2",
     [shop,conflicting.id,owner]
   );
   await client.query("UPDATE sessions SET expires_at=now()-interval '1 minute' WHERE token_hash=$1",[hashTok(ownerTok)]);
 }),error=>error?.statusCode===403&&error?.code==='HR_LEAVE_OWNER_SESSION_REVOKED');
 const rolledBack=(await client.query(
   'SELECT status,decided_by,decided_at FROM public.hr_leave_requests WHERE id=$1',
   [conflicting.id]
 )).rows[0];
 assert.equal(rolledBack.status,'PENDING');
 assert.equal(rolledBack.decided_by,null);
 assert.equal(rolledBack.decided_at,null);
 await client.query("UPDATE sessions SET expires_at=now()+interval '1 hour' WHERE token_hash=$1",[hashTok(ownerTok)]);
 const afterRaw=(await client.query('SELECT status,decided_at FROM hr_leave_requests WHERE id=$1',[conflicting.id])).rows[0];
 assert.equal(afterRaw.status,'PENDING');
 assert.equal(afterRaw.decided_at,null);
 const adjacent=await createLeave('2026-12-14','2026-12-15');
 const adjacentDecision=await decideLeave(adjacent.id);
 assert.equal(adjacentDecision.statusCode,200);
 assert.equal(adjacentDecision.json().status,'APPROVED');
 const concurrentA=await createLeave('2026-12-20','2026-12-21');
 const concurrentB=await createLeave('2026-12-21','2026-12-22');
 const concurrent=await Promise.all([decideLeave(concurrentA.id),decideLeave(concurrentB.id)]);
 assert.deepEqual(concurrent.map(x=>x.statusCode).sort(),[200,409]);
 assert.equal(concurrent.find(x=>x.statusCode===409)?.json().code,'LEAVE_APPROVAL_OVERLAP');
 const decisionStatuses=(await client.query('SELECT status,count(*)::int AS n FROM hr_leave_requests WHERE shop_id=$1 AND id=ANY($2::uuid[]) GROUP BY status',
   [shop,[concurrentA.id,concurrentB.id]])).rows;
 assert.equal(decisionStatuses.find(x=>x.status==='APPROVED')?.n,1);
 assert.equal(decisionStatuses.find(x=>x.status==='PENDING')?.n,1);

 const list=await app.inject({method:'GET',url:`/api/shops/${shop}/hr/leaves`,headers:{cookie:`ozzyl_session=${ownerTok}`,'x-ozzyl-client':'1'}});
 assert.equal(list.statusCode,200);
 assert.equal(list.json().length,5);

 const otherEmp=await app.inject({method:'POST',url:`/api/shops/${otherShop}/hr/employees`,
   headers:{cookie:`ozzyl_session=${otherTok}`,'x-ozzyl-client':'1'},
   payload:{name:'Other Shop',phone:'+8801711223333',roleTitle:'Cashier',department:'Sales',joinDate:'2026-12-01',status:'active'}});
 assert.equal(otherEmp.statusCode,200);
 const otherLeave=await app.inject({method:'POST',url:`/api/shops/${otherShop}/hr/leaves`,
   headers:{cookie:`ozzyl_session=${otherTok}`,'x-ozzyl-client':'1'},
   payload:{employeeId:otherEmp.json().id,fromDate:'2026-12-12',toDate:'2026-12-13',leaveType:'SICK'}});
 assert.equal(otherLeave.statusCode,200);
 const otherDecision=await app.inject({method:'POST',url:`/api/shops/${otherShop}/hr/leaves/${otherLeave.json().id}/decision`,
   headers:{cookie:`ozzyl_session=${otherTok}`,'x-ozzyl-client':'1'},
   payload:{status:'APPROVED'}});
 assert.equal(otherDecision.statusCode,200);
 // Same shop but a different employee may receive the same dates.
 const peer=await app.inject({method:'POST',url:`/api/shops/${shop}/hr/employees`,
   headers:ownerHeaders,payload:{name:'Peer',phone:'+8801711998888',
   roleTitle:'Cashier',department:'Sales',joinDate:'2026-12-01',status:'active'}});
 assert.equal(peer.statusCode,200);
 const peerLeave=await app.inject({method:'POST',url:`/api/shops/${shop}/hr/leaves`,
   headers:ownerHeaders,payload:{employeeId:peer.json().id,
   fromDate:'2026-12-12',toDate:'2026-12-13',leaveType:'OTHER'}});
 assert.equal(peerLeave.statusCode,200);
 const peerDecision=await decideLeave(peerLeave.json().id);
 assert.equal(peerDecision.statusCode,200);
 assert.equal(peerDecision.json().status,'APPROVED');

 // Current employee eligibility must be checked again on new approval.
 const eligibility=await createLeave('2026-12-27','2026-12-28');
 const updateEmp=payload=>app.inject({method:'PATCH',
   url:`/api/shops/${shop}/hr/employees/${emp.id}`,headers:ownerHeaders,payload});
 assert.equal((await updateEmp({status:'inactive'})).statusCode,200);
 const inactive=await decideLeave(eligibility.id);
 assert.equal(inactive.statusCode,409);
 assert.equal(inactive.json().code,'LEAVE_EMPLOYEE_INELIGIBLE');
 assert.equal((await updateEmp({status:'active',joinDate:'2026-12-28'})).statusCode,200);
 const prejoin=await decideLeave(eligibility.id);
 assert.equal(prejoin.statusCode,409);
 assert.equal(prejoin.json().code,'LEAVE_EMPLOYEE_INELIGIBLE');
 const stillPending=(await client.query(
   'SELECT status,decided_by,decided_at FROM hr_leave_requests WHERE id=$1',[eligibility.id])).rows[0];
 assert.equal(stillPending.status,'PENDING');
 assert.equal(stillPending.decided_by,null);
 assert.equal(stillPending.decided_at,null);
 // Existing terminal approval remains idempotent even if eligibility changed.
 assert.equal((await decideLeave(leave.id)).statusCode,200);
 assert.equal((await updateEmp({joinDate:'2026-12-01'})).statusCode,200);
 assert.equal((await decideLeave(eligibility.id)).statusCode,200);
 console.log('HR_LEAVE_EMPLOYEE_ELIGIBILITY_PASS');

 // Preserve actor evidence even when the existing user FK SET NULL runs.
 const departedActor='99999999-9999-4999-8999-999999999999';
 await client.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,'departed@example.com','Synthetic former reviewer','x',now())",[departedActor]);
 const departedLeave=await createLeave('2027-01-03','2027-01-04');
 await client.query("UPDATE hr_leave_requests SET status='REJECTED',decided_by=$2,decided_at=now() WHERE id=$1",[departedLeave.id,departedActor]);
 const actorBefore=(await client.query('SELECT decision_actor_snapshot,decided_at FROM hr_leave_requests WHERE id=$1',[departedLeave.id])).rows[0];
 assert.equal(actorBefore.decision_actor_snapshot,departedActor);
 await assert.rejects(client.query('UPDATE hr_leave_requests SET decided_by=NULL WHERE id=$1',[departedLeave.id]),e=>e?.code==='23514');
 await assert.rejects(client.query('UPDATE hr_leave_requests SET decision_actor_snapshot=$2 WHERE id=$1',[departedLeave.id,owner]),e=>e?.code==='23514');
 await client.query('DELETE FROM users WHERE id=$1',[departedActor]);
 const actorAfter=(await client.query('SELECT status,decided_by,decision_actor_snapshot,decided_at FROM hr_leave_requests WHERE id=$1',[departedLeave.id])).rows[0];
 assert.equal(actorAfter.status,'REJECTED');
 assert.equal(actorAfter.decided_by,null);
 assert.equal(actorAfter.decision_actor_snapshot,departedActor);
 assert.deepEqual(actorAfter.decided_at,actorBefore.decided_at);
 console.log('HR_LEAVE_ACTOR_RETENTION_PASS');

 const cross=await app.inject({method:'GET',url:`/api/shops/${shop}/hr/leaves`,headers:{cookie:`ozzyl_session=${otherTok}`,'x-ozzyl-client':'1'}});
 assert.equal(cross.statusCode,403);

 console.log('HR_LEAVE_API_PG18_PASS', JSON.stringify({id:leave.id,status:decide.json().status,count:list.json().length}));
 await app.close();
 await closeHrLeaveWriterForLocalQa();
 await pool.end();
} finally {
 if(client) await client.end().catch(()=>{});
 if(started) try{execFileSync('docker',['rm','-f',tag],{stdio:'ignore'});}catch{}
}
