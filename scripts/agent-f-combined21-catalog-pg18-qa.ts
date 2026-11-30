// Exact catalog contract for reviewed A00 29e1e96e; not release allowlist/admission.
// The original strict certification gate remains unchanged and must not be bypassed.
import assert from 'node:assert/strict';
import pg from 'pg';
if(process.env.NODE_ENV==='production'||['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'].some(k=>process.env[k]))throw Error('QA_ONLY');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const db=new pg.Client({connectionString:`postgres://postgres@127.0.0.1:${port}/g16qa`});
const P='ozzyl_g16_bill_poster',H='ozzyl_g16_shift_handover_writer',E='ozzyl_g16_executor',A='ozzyl_app',S='postgres';
const expected:Array<[string,string,string[]]>=[
 ['electronics_pack_apply_operation(uuid,uuid,uuid,uuid,text,bigint,text,uuid,uuid[],text,text)',P,[A]],
 ['electronics_pack_lock_source(uuid,uuid,boolean)',P,[A]],
 ['electronics_pack_post_original_loose_grn(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,jsonb)',P,[A]],
 ['electronics_pack_post_original_sealed_grn(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,jsonb)',P,[A]],
 ['electronics_serial_event_required()',P,[]],
 ['g16_accept_cash_shift_handover(uuid,uuid,uuid,uuid,text,text)',H,[]],
 ['g16_apply_original_tracked_order_line(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)',P,[A]],
 ['g16_approve_original_location_count(uuid,uuid,uuid,text)',P,[A]],
 ['g16_assert_actor(uuid,uuid,text,text,boolean)',S,[E,A,P,H]],
 ['g16_assert_opening_participant(uuid,uuid,uuid,boolean)',S,[E]],
 ['g16_assert_target_cashier(uuid,uuid)',S,[E]],
 ['g16_close_original_cash_shift(uuid,uuid,uuid,text,text,bigint,text,uuid)',H,[A]],
 ['g16_lock_active_branch(uuid,uuid,uuid,text)',S,[A,E,P,H]],
 ['g16_offer_cash_shift_handover(uuid,uuid,uuid,text,text,uuid)',H,[]],
 ['g16_open_original_cash_shift(uuid,uuid,text,text,uuid,bigint,uuid)',H,[A]],
 ['g16_post_canonical_grn(uuid,uuid,uuid,uuid,text,text,bigint)',P,[A]],
 ['g16_post_canonical_immediate_sale(uuid,uuid,uuid,uuid,text,text,bigint)',P,[A]],
 ['g16_post_canonical_supplier_return(uuid,uuid,uuid,text,text,bigint)',P,[A]],
 ['g16_release_original_paid_unhanded_return(uuid,uuid,uuid,uuid,text,bigint,uuid)',P,[A]],
 ['g16_restore_original_full_tracked_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)',P,[A]],
 ['g16_serial_apply_exact_transfer(uuid,uuid,uuid,text,text)',P,[E]],
 ['g16_serial_verify_location_event()',P,[]],
 ['g16_serial_verify_original_transfer_event()',P,[]],
 ['g16_stamp_canonical_invoice_payment(uuid,uuid,uuid,uuid,text,text,bigint)',P,[A]],
];
try{
 await db.connect();await db.query('BEGIN READ ONLY');
 const proof=(await db.query("SELECT current_database() db,current_setting('server_version_num')::int v,(SELECT count(*)::int FROM schema_migrations) ledger")).rows[0];assert.deepEqual([proof.db,Math.floor(proof.v/10000),proof.ledger],['g16qa',18,87]);
 const rows=(await db.query(`SELECT p.oid::regprocedure::text signature,pg_get_userbyid(p.proowner) owner,p.proconfig,
 has_function_privilege('ozzyl_app',p.oid,'EXECUTE') app_exec,
 (SELECT jsonb_agg(jsonb_build_object('grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,'grantor',pg_get_userbyid(a.grantor),'type',a.privilege_type,'option',a.is_grantable)) FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a) acl
 FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.prosecdef AND (p.proname LIKE 'g16_%' OR p.proname LIKE 'electronics_%')`)).rows;
 assert.deepEqual(rows.map(x=>x.signature).sort(),expected.map(x=>x[0]).sort());
 for(const [signature,owner,grants] of expected){const r=rows.find(x=>x.signature===signature);assert.ok(r,signature);assert.equal(r.owner,owner,signature);assert.deepEqual(r.proconfig,['search_path=pg_catalog, public'],signature);assert.equal(r.app_exec,grants.includes(A),signature);assert.deepEqual(r.acl.map((x:any)=>x.grantee).sort(),[owner,...grants].sort(),signature);assert.ok(r.acl.every((x:any)=>x.grantor===owner&&x.type==='EXECUTE'&&!x.option),signature);}
 console.log('CATALOG PASS: 24 exact signatures, owners, pinned search_path and exact execution grants; not release approval');
 const r=(await db.query(`SELECT rolcanlogin,rolinherit,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,(SELECT count(*)::int FROM pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid) memberships FROM pg_roles r WHERE rolname=$1`,[H])).rows[0];assert.deepEqual(r,{rolcanlogin:false,rolinherit:false,rolsuper:false,rolbypassrls:false,rolcreatedb:false,rolcreaterole:false,rolreplication:false,memberships:0});
 const t=(await db.query(`SELECT relname,relrowsecurity,relforcerowsecurity,has_any_column_privilege('ozzyl_app',oid,'INSERT') ins,has_any_column_privilege('ozzyl_app',oid,'UPDATE') upd,has_table_privilege('ozzyl_app',oid,'DELETE') del,has_table_privilege('ozzyl_app',oid,'TRUNCATE') trunc FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN('g16_cash_shift_handover_offers','g16_cash_shift_handover_receipts')`)).rows;assert.equal(t.length,2);for(const x of t)assert.deepEqual([x.relrowsecurity,x.relforcerowsecurity,x.ins,x.upd,x.del,x.trunc],[true,true,false,false,false,false],x.relname);
 const a=(await db.query("SELECT has_function_privilege('ozzyl_app','public.g16_guard_location_count_resolution()','EXECUTE') app_exec, EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl WHERE p.oid='public.g16_guard_location_count_resolution()'::regprocedure AND acl.grantee=0) public_exec")).rows[0];assert.deepEqual(a,{app_exec:false,public_exec:false});
 console.log('CATALOG PASS: shift role isolated, both metadata tables FORCE RLS, and count trigger ACL fixed');await db.query('ROLLBACK');
}finally{await db.end();}
