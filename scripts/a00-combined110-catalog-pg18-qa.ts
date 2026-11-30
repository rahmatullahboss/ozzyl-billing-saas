// A00 110-candidate successor with original D 106 custody and E 107 read-only index. of the exact A00 105-candidate catalog contract. Original A00 test remains untouched; this QA-only source adds the origin-receipt writer at 106.
// The original strict certification gate remains unchanged and must not be bypassed.
import assert from 'node:assert/strict';
import pg from 'pg';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
if(process.env.NODE_ENV==='production'||['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'].some(k=>process.env[k]))throw Error('QA_ONLY');
const port=process.env.G16_QA_PORT;assert.match(port??'',/^55\d{3}$/);
const db=new pg.Client({connectionString:`postgres://postgres@127.0.0.1:${port}/g16qa`});
const P='ozzyl_g16_bill_poster',H='ozzyl_g16_shift_handover_writer',E='ozzyl_g16_executor',A='ozzyl_app',S='ozzyl_g16_authority_reader',C='ozzyl_g16_supplier_cash_writer',R='ozzyl_g16_refund_allocation_writer',X='ozzyl_g16_expiry_executor',V='ozzyl_g16_pharmacy_verifier';
const expected:Array<[string,string,string[]]>=[
 ['g16_post_original_manual_method_reclassification(uuid,uuid,uuid,uuid,uuid,text,bigint,text,text)','ozzyl_g16_correction_writer',[A]],
 ['g16_post_original_non_cash_payment_correction(uuid,uuid,uuid,uuid,uuid,text,bigint,text)','ozzyl_g16_correction_writer',[A]],
 ['g16_correction_refund_source_cap()','postgres',[]],
 ['pharmacy_validate_manual_recall_contact()','postgres',[]],
 ['g16_pharmacy_held_relocation_complete()',V,[]],
 ['pharmacy_g16_relocate_held_lot(uuid,uuid,uuid,uuid,bigint,bigint,text,text,uuid,text)',P,[A]],
 ['g16_pharmacy_hold_complete()',V,[]],
 ['pharmacy_g16_hold_lot(uuid,uuid,uuid,text,text,text,uuid,text)',P,[A]],
 ['g16_pharmacy_supplier_return_complete()',V,[]],
 ['pharmacy_g16_dispose_lot(uuid,uuid,uuid,bigint,bigint,text,text,uuid,text)',P,[A]],
 ['g16_open_nonstock_pack(uuid,uuid,uuid,uuid,text,bigint,text,text,jsonb)',P,[A]],
 ['g16_restore_nonstock_tracked_serial(uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text,boolean)',P,[A]],
 ['g16_tracked_salvage_complete()',P,[]],
 ['g16_post_original_transfer_loss(uuid,uuid,text,uuid,uuid,bigint)',P,[E]],
  ['g16_assert_cash_refund_principal(uuid,uuid,text,uuid,uuid)',S,['ozzyl_cash_refund_executor']],
  ['pharmacy_original_grn_line_immutable()',V,[]],
 ['g16_pharmacy_location_guard()',V,[]],
 ['g16_pharmacy_location_complete()',V,[]],
 ['g16_pharmacy_verify_transfer_event()',V,[]],
 ['g16_pharmacy_apply_exact_transfer(uuid,uuid,uuid,text,text)',P,[E]],
  ['g16_open_quarantined_sealed_pack(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,text)',P,[A]],
 ['g16_assert_expiry_worker_scope(uuid)',S,[P]],
 ['g16_expire_original_authorized_order_private(uuid,uuid)',P,[]],
 ['g16_assert_expiry_delegation(uuid,uuid,uuid)',S,[P]],
 ['g16_authorize_original_auto_expiry(uuid,uuid,uuid,text)',P,[A]],
 ['g16_due_auto_expiry_orders(uuid,integer)',P,[X]],
 ['g16_expire_original_authorized_order(uuid,uuid)',P,[X]],
 ['g16_restore_original_immediate_refund(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)',P,[A]],
 ['g16_dispose_original_pcs_quarantine(uuid,uuid,text,uuid,uuid,bigint,bigint,uuid,uuid,text,uuid)',P,[E]],
 ['g16_allocate_original_return_payment(uuid,uuid,uuid,uuid,text,jsonb)',R,[A]],
 ['g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean)',P,[]],
 ['g16_apply_warranty_repair(uuid,uuid,uuid,text,text,text,text,uuid,boolean,text)',P,[A]],
 ['g16_open_exact_warranty_claim(uuid,uuid,uuid,text,text,uuid)',P,[]],
 ['g16_open_exact_warranty_claim(uuid,uuid,uuid,text,text,uuid,text)',P,[A]],
 ['g16_reconcile_historical_pack_release(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text)',P,[A]],
 ['g16_dispose_original_pcs_quarantine(uuid,uuid,text,uuid,uuid,bigint,bigint,uuid,uuid,text)',P,[E]],
 ['g16_restore_original_mixed_full_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)',P,[]],
 ['g16_serial_combined_partial_line_complete()',P,[]],
 ['g16_serial_nonstock_disposition(uuid,uuid,uuid,uuid,uuid,text,bigint,text,text,text,text,boolean)',P,[A]],
 ['electronics_pack_pin_original_invoice(uuid,uuid,uuid,text,text,bigint,uuid[])',P,[A]],
 ['electronics_pack_verify_pinned_invoice()',P,[]],
 ['electronics_pack_verify_whole_transition()',P,[]],
 ['g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)',P,[A]],
 ['g16_confirm_original_supplier_cash(uuid,uuid,text,uuid,uuid,uuid)',C,[A]],
 ['g16_post_original_manual_drawer(uuid,uuid,uuid,text,text,bigint,text,text,text)',H,[A]],
 ['g16_restore_original_loose_full_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)',P,[]],
 ['g16_restore_original_multilocation_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)',P,[A]],
 ['g16_restore_original_sealed_full_return(uuid,uuid,uuid,uuid,text,bigint,uuid,uuid,jsonb)',P,[]],
 ['g16_serial_release_quarantine(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text)',P,[A]],
 ['g16_set_original_reservation_expiry(uuid,uuid,uuid,text,date)',P,[A]],
 ['electronics_pack_apply_operation(uuid,uuid,uuid,uuid,text,bigint,text,uuid,uuid[],text,text)',P,[A]],
 ['electronics_pack_lock_source(uuid,uuid,boolean)',P,[A]],
 ['electronics_pack_post_original_loose_grn(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,jsonb)',P,[A]],
 ['electronics_pack_post_original_sealed_grn(uuid,uuid,uuid,uuid,uuid,text,bigint,uuid,text,jsonb)',P,[A]],
 ['electronics_serial_event_required()',P,[]],
 ['g16_accept_cash_shift_handover(uuid,uuid,uuid,uuid,text,text)',H,[]],
 ['g16_apply_original_tracked_order_line(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text,uuid,text)',P,[A]],
 ['g16_approve_original_location_count(uuid,uuid,uuid,text)',P,[A]],
 ['g16_assert_actor(uuid,uuid,text,text,boolean)',S,[E,A,P,H,C,R,'ozzyl_g16_correction_writer']],
 ['g16_assert_opening_participant(uuid,uuid,uuid,boolean)',S,[E]],
 ['g16_assert_target_cashier(uuid,uuid)',S,[E]],
 ['g16_close_original_cash_shift(uuid,uuid,uuid,text,text,bigint,text,uuid)',H,[A]],
 ['g16_lock_active_branch(uuid,uuid,uuid,text)',S,[A,E,P,H,C,R,'ozzyl_g16_correction_writer']],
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
 FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.prosecdef AND (p.proname LIKE 'g16_%' OR p.proname LIKE 'electronics_%' OR p.proname IN ('pharmacy_original_grn_line_immutable','pharmacy_g16_dispose_lot','pharmacy_g16_hold_lot','pharmacy_g16_relocate_held_lot','pharmacy_validate_manual_recall_contact'))`)).rows;
 assert.deepEqual(rows.map(x=>x.signature).sort(),expected.map(x=>x[0]).sort());
 for(const [signature,owner,grants] of expected){const r=rows.find(x=>x.signature===signature);assert.ok(r,signature);assert.equal(r.owner,owner,signature);assert.deepEqual(r.proconfig,['search_path=pg_catalog, public'],signature);assert.equal(r.app_exec,grants.includes(A),signature);assert.deepEqual(r.acl.map((x:any)=>x.grantee).sort(),[owner,...grants].sort(),signature);assert.ok(r.acl.every((x:any)=>x.grantor===owner&&x.type==='EXECUTE'&&!x.option),signature);}
 console.log('CATALOG PASS: 74 exact signatures, owners, pinned search_path and exact execution grants; not release approval');

 // Compare the installed body with the latest exact source definition, including
 // ALTER ... RENAME, not with a hash copied from the installed database.
 const manifest=JSON.parse(await readFile(new URL('../docs/coordination/tasks/A00-G16-COMBINED-SCHEMA-MANIFEST-20261120.json',import.meta.url),'utf8'));
 assert.equal(manifest.candidates.length,110);assert.equal(manifest.status,'QA_ONLY_NOT_ADMITTED');
 const sourceBodies=new Map<string,{path:string;body:string}>();
 const sha=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
 const signatureKey=(sig:string)=>sig.slice(0,sig.indexOf('('))+'/'+(sig.slice(sig.indexOf('(')+1,-1).trim()?sig.slice(sig.indexOf('(')+1,-1).split(',').length:0);
 for(const [i,m] of manifest.candidates.entries()){
  assert.equal(m.order,i+1);assert.equal(m.admission,'NOT_ADMITTED');assert.match(m.path,/^sql\/candidates\/[a-z0-9_]+_UNNUMBERED\.sql$/);
  const bytes=await readFile(new URL('../'+m.path,import.meta.url));assert.equal(sha(bytes),m.sha256,m.path);
  const sql=bytes.toString('utf8');
  const changes=sql.matchAll(/\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.([a-z0-9_]+)\s*\(([^)]*)\)[\s\S]*?\bAS\s+(\$[a-zA-Z0-9_]*\$)|\bALTER\s+FUNCTION\s+public\.([a-z0-9_]+)\s*\(([^)]*)\)\s+RENAME\s+TO\s+([a-z0-9_]+)/gi);
  // CREATE bodies may themselves contain SQL. Advance past their dollar string
  // rather than scanning embedded DDL or comments as new definitions.
  let consumed=0;
  for(const match of changes){
   if(match.index!<consumed)continue;
   if(match[4]){
    const key=signatureKey(match[4]+'('+match[5]+')'),next=signatureKey(match[6]+'('+match[5]+')');
    const prior=sourceBodies.get(key);assert.ok(prior,m.path+' missing rename source '+key);
    sourceBodies.delete(key);sourceBodies.set(next,prior);continue;
   }
   const start=match.index!+match[0].length,end=sql.indexOf(match[3],start);assert.ok(end>=start,m.path+' missing dollar terminator');
   const key=signatureKey(match[1]+'('+match[2]+')');
   sourceBodies.set(key,{path:m.path,body:sql.slice(start,end)});consumed=end+match[3].length;
  }
 }
 // The supplier return owner source is a single exact substitution in #99.
 const patchSql=await readFile(new URL('../sql/candidates/agent_c_g16_pharmacy_supplier_return_salvage_wac_UNNUMBERED.sql',import.meta.url),'utf8');
 const needle=patchSql.match(/needle text:='([^']+)'/)! [1];
 const replacement=patchSql.match(/EXECUTE replace\(f,needle,'([^']+)'\)/)! [1];
 const original=sourceBodies.get('g16_post_canonical_supplier_return/6')!;
 assert.equal(original.body.split(needle).length,2);
 sourceBodies.set('g16_post_canonical_supplier_return/6',{path:original.path+' + exact #99 substitution',body:original.body.replace(needle,replacement)});
 // Apply the exact three source substitutions in #101 to the already pinned #99 writer.
 const movedSql=await readFile(new URL('../sql/candidates/agent_c_g16_pharmacy_damaged_supplier_return_UNNUMBERED.sql',import.meta.url),'utf8');
 const moveNeedle=movedSql.match(/needle text:='([^']+)'/)! [1];
 const moveGate=movedSql.match(/gate text:='([^']+)'/)! [1];
 const sourceGate=movedSql.match(/source_gate text:='([^']+)'/)! [1];
 const moveReplacement=movedSql.match(/f:=replace\(replace\(f,needle,'((?:[^']|'')+)'\),gate,gate\|\|'([^']+)'\);/)!;
 const moveSource=movedSql.match(/f:=replace\(f,source_gate,\$source\$([\s\S]*?)\$source\$\);/)! [1];
 const previous=sourceBodies.get('g16_post_canonical_supplier_return/6')!;
 let patched=previous.body;
 for(const [from,to] of [[moveNeedle,moveReplacement[1].replace(/''/g,"'")],[moveGate,moveGate+moveReplacement[2]],[sourceGate,moveSource]]){
   assert.equal(patched.split(from).length,2,'expected exact supplier writer source substitution');
   patched=patched.replace(from,to);
 }
 sourceBodies.set('g16_post_canonical_supplier_return/6',{path:previous.path+' + exact #101 substitutions',body:patched});
 const relocationSql=await readFile(new URL('../sql/candidates/a00_pharmacy_relocated_supplier_return_UNNUMBERED.sql',import.meta.url),'utf8');
 const substitutions=[...relocationSql.matchAll(/needle text:=\$needle\$([^\n]+)\$needle\$;\n replacement text:=\$replacement\$([^\n]+)\$replacement\$;/g)];
 assert.equal(substitutions.length,3);
 for(const [i,signature] of ['g16_post_canonical_supplier_return/6','pharmacy092_apply_canonical_movement/0','cogs_record_stock_movement/0'].entries()){
  const prev=sourceBodies.get(signature)!;const [,from,to]=substitutions[i];
  assert.equal(prev.body.split(from).length,i===2?3:2);
  sourceBodies.set(signature,{path:prev.path+' + exact #105 successor',body:prev.body.replaceAll(from,to)});
 }
 const cost=(await db.query("SELECT prosrc FROM pg_proc WHERE oid='public.cogs_record_stock_movement()'::regprocedure")).rows[0];
 assert.equal(sha(cost.prosrc),sha(sourceBodies.get('cogs_record_stock_movement/0')!.body));
 const installed=(await db.query("SELECT p.oid::regprocedure::text signature,p.prosrc body FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.prosecdef AND (p.proname LIKE 'g16_%' OR p.proname LIKE 'electronics_%' OR p.proname IN ('pharmacy_original_grn_line_immutable','pharmacy_g16_dispose_lot','pharmacy_g16_hold_lot','pharmacy_g16_relocate_held_lot','pharmacy_validate_manual_recall_contact'))")).rows;
 for(const row of installed){const pinned=sourceBodies.get(signatureKey(row.signature));assert.ok(pinned,row.signature+' source body absent');assert.equal(sha(row.body),sha(pinned.body),row.signature+' source body differs from '+pinned.path);}
 console.log('CATALOG PASS: all 74 installed definer bodies match exact ordered candidate SQL, including renamed private writer');

 for(const role of [H,C,P,R,S,X,V,'ozzyl_g16_correction_writer']){const r=(await db.query(`SELECT rolcanlogin,rolinherit,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,(SELECT count(*)::int FROM pg_auth_members m WHERE m.roleid=r.oid OR m.member=r.oid) memberships FROM pg_roles r WHERE rolname=$1`,[role])).rows[0];assert.deepEqual(r,{rolcanlogin:false,rolinherit:false,rolsuper:false,rolbypassrls:false,rolcreatedb:false,rolcreaterole:false,rolreplication:false,memberships:0},role);}
 const t=(await db.query(`SELECT relname,relrowsecurity,relforcerowsecurity,has_any_column_privilege('ozzyl_app',oid,'INSERT') ins,has_any_column_privilege('ozzyl_app',oid,'UPDATE') upd,has_table_privilege('ozzyl_app',oid,'DELETE') del,has_table_privilege('ozzyl_app',oid,'TRUNCATE') trunc FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND (relname LIKE 'g16_%' OR relname LIKE 'electronics_serial_pack%' OR relname='electronics_serial_partial_return_units')`)).rows;assert.equal(t.length,19);for(const x of t)assert.deepEqual([x.relrowsecurity,x.relforcerowsecurity,x.ins,x.upd,x.del,x.trunc],[true,true,false,false,false,false],x.relname);
 for(const table of ['g16_expiry_worker_assignments','g16_expiry_attempt_state']){
  const perms=(await db.query("SELECT has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES') broad,has_any_column_privilege($1,$2,'SELECT,INSERT,UPDATE,REFERENCES') column_grant",[X,'public.'+table])).rows[0];
  assert.deepEqual(perms,{broad:false,column_grant:false},table);
 }
 const a=(await db.query("SELECT has_function_privilege('ozzyl_app','public.g16_guard_location_count_resolution()','EXECUTE') app_exec, EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl WHERE p.oid='public.g16_guard_location_count_resolution()'::regprocedure AND acl.grantee=0) public_exec")).rows[0];assert.deepEqual(a,{app_exec:false,public_exec:false});
 console.log('CATALOG PASS: four writer roles, one authority reader, one pharmacy verifier and one unprovisioned worker role isolated; 19 metadata tables FORCE RLS with no app DML, and count trigger ACL fixed');const schema=(await db.query("SELECT has_schema_privilege('ozzyl_app','public','CREATE') app_create, has_schema_privilege('ozzyl_app','public','USAGE') app_usage")).rows[0];assert.deepEqual(schema,{app_create:false,app_usage:true});
 const triggers=['g16_correction_payment_insert_guard()','g16_correction_refund_source_cap()','pharmacy_validate_manual_recall_contact()','pharmacy_recall_manual_contact_immutable()','g16_pharmacy_held_relocation_complete()','g16_pharmacy_hold_complete()','g16_pharmacy_guard_recall_flag()','g16_pharmacy_supplier_return_complete()','g16_nonstock_pack_open_event_guard()','g16_tracked_salvage_event_guard()','g16_tracked_salvage_movement_guard()','g16_tracked_salvage_complete()','g16_partial_mixed_return_complete()','g16_tracked_refund_allocation_complete_guard()','pharmacy_grn_manufacturer_guard()','pharmacy_original_grn_line_immutable()','serial_warranty_carryover_write_guard()','serial_warranty_carryover_commit_guard()','g16_cash_refund_payout_principal_guard()','g16_pharmacy_location_guard()','g16_pharmacy_location_complete()','g16_pharmacy_verify_transfer_event()','g16_guard_cross_branch_order_shape()','g16_supplier_noncash_branch_guard()','g16_guard_location_count_resolution()','g16_guard_original_manual_drawer()','g16_supplier_cash_source_guard()','g16_guard_original_expiry()','electronics_pack_verify_pinned_invoice()','electronics_pack_verify_whole_transition()','g16_serial_verify_location_event()','g16_serial_verify_original_transfer_event()','g16_serial_combined_partial_line_complete()','g16_serial_partial_return_evidence_guard()','g16_serial_partial_return_event_guard()','g16_historical_pack_event_guard()','g16_warranty_open_guard()','g16_warranty_command_key_guard()','g16_warranty_repair_status_guard()','g16_warranty_repair_event_guard()','g16_warranty_serial_event_guard()','g16_serial_open_claim_return_guard()','g16_serial_nonstock_event_guard()','g16_serial_stock_disposal_guard()','g16_immediate_refund_complete()','g16_guard_auto_expiry_delegation()','g16_pack_inspection_event_guard()','g16_pack_transfer_event_guard()','electronics_pack_metadata_guard()'];
 for(const sig of triggers){const row=(await db.query(`SELECT has_function_privilege('ozzyl_app',p.oid,'EXECUTE') app_exec, EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0) public_exec, EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgfoid=p.oid AND NOT t.tgisinternal AND t.tgenabled<>'D') bound FROM pg_proc p WHERE p.oid=to_regprocedure($1)`,['public.'+sig])).rows[0];assert.deepEqual(row,{app_exec:false,public_exec:false,bound:true},sig);}
 console.log('CATALOG PASS: app cannot create in public; 49 private trigger functions installed and non-callable');const helper=(await db.query("SELECT NOT p.prosecdef AS invoker,pg_get_userbyid(p.proowner) AS owner,p.proconfig,has_function_privilege('ozzyl_app',p.oid,'EXECUTE') AS app_exec,has_function_privilege('ozzyl_g16_executor',p.oid,'EXECUTE') AS executor_exec,EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_exec FROM pg_proc p WHERE p.oid=to_regprocedure('public.g16_apply_exact_serial_partial_return(uuid,uuid,uuid,uuid,uuid,jsonb)')")).rows[0];assert.deepEqual(helper,{invoker:true,owner:P,proconfig:['search_path=pg_catalog, public'],app_exec:false,executor_exec:false,public_exec:false});console.log('CATALOG PASS: one exact serialized partial unit helper, invoker-only and restricted to bill poster');
 for(const sig of ['g16_pack_shortage_partition(uuid,uuid,uuid)','g16_open_shortage_root(uuid,uuid,uuid,uuid)','g16_immediate_damaged_refund_member(uuid,uuid,uuid,boolean)','g16_sealed_transfer_group_units(uuid,uuid,uuid)','g16_exact_sealed_transfer_roots(uuid,uuid,uuid[],text)','g16_move_received_sealed_pack(uuid,uuid,uuid,uuid,uuid)','g16_move_received_open_loose(uuid,uuid,uuid,uuid,uuid)','g16_whole_pack_loss_source(uuid,uuid,uuid,uuid,uuid)','g16_whole_pack_loss_receipt_proven(uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid[],uuid[])','g16_record_whole_pack_loss(uuid,uuid,uuid,uuid,uuid,uuid)','g16_historical_pack_release_proven(uuid,uuid,uuid,uuid,uuid,uuid,uuid)','g16_pack_release_proven(uuid,uuid,uuid,uuid,uuid,uuid,uuid)','g16_move_released_open_loose(uuid,uuid,uuid,uuid,uuid,uuid,uuid)']){
  const row=(await db.query(`SELECT NOT p.prosecdef invoker,pg_get_userbyid(p.proowner) owner,p.proconfig,
   has_function_privilege('ozzyl_app',p.oid,'EXECUTE') app_exec,has_function_privilege('ozzyl_g16_executor',p.oid,'EXECUTE') executor_exec,
   EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0) public_exec
   FROM pg_proc p WHERE p.oid=to_regprocedure($1)`,['public.'+sig])).rows[0];
  assert.deepEqual(row,{invoker:true,owner:P,proconfig:['search_path=pg_catalog, public'],app_exec:false,executor_exec:false,public_exec:false},sig);
 }
 for(const table of ['electronics_serial_pack_containers','electronics_serial_pack_memberships']){
  const policy=(await db.query(`SELECT has_column_privilege('ozzyl_app',$1,'origin_location_id','UPDATE') app_edit,
   has_column_privilege('ozzyl_g16_executor',$1,'location_id','UPDATE') executor_edit,
   has_column_privilege('ozzyl_g16_bill_poster',$1,'location_id','UPDATE') poster_edit`,[table])).rows[0];
  assert.deepEqual(policy,{app_edit:false,executor_edit:false,poster_edit:true},table);
 }
 console.log('CATALOG PASS: exact pack group and move helpers are private invoker-only; no direct app or executor location DML');


  // New whole-lot verification reads are distinct from the original posting role.
  for(const [sig,owner,grants] of [
    ['g16_pharmacy_transfer_lanes(uuid,uuid)',P,[V]],
    ['g16_pharmacy_verify_product(uuid,uuid)',V,[]],
  ] as Array<[string,string,string[]]>){
   const x=(await db.query(`SELECT NOT p.prosecdef invoker,pg_get_userbyid(p.proowner) owner,p.proconfig,
    (SELECT jsonb_agg(jsonb_build_object('grantee',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,'grantor',pg_get_userbyid(a.grantor),'type',a.privilege_type,'option',a.is_grantable)) FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a) acl
    FROM pg_proc p WHERE p.oid=to_regprocedure($1)`,['public.'+sig])).rows[0];
   assert.ok(x,sig);assert.equal(x.invoker,true,sig);assert.equal(x.owner,owner,sig);assert.deepEqual(x.proconfig,['search_path=pg_catalog, public'],sig);
   assert.deepEqual(x.acl.map((a:any)=>a.grantee).sort(),[owner,...grants].sort(),sig);assert.ok(x.acl.every((a:any)=>a.grantor===owner&&a.type==='EXECUTE'&&!a.option),sig);
  }
  const owned=(await db.query("SELECT oid::regprocedure::text sig FROM pg_proc WHERE proowner=(SELECT oid FROM pg_roles WHERE rolname=$1) ORDER BY 1",[V])).rows.map(r=>r.sig);
  assert.deepEqual(owned,['g16_pharmacy_held_relocation_complete()','g16_pharmacy_hold_complete()','g16_pharmacy_supplier_return_complete()','g16_pharmacy_location_complete()','g16_pharmacy_location_guard()','g16_pharmacy_verify_product(uuid,uuid)','g16_pharmacy_verify_transfer_event()','pharmacy_original_grn_line_immutable()','pharmacy_grn_manufacturer_guard()'].sort());
  const grants=(await db.query(`SELECT c.relname,
    has_table_privilege($1,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES') dml,
    has_any_column_privilege($1,c.oid,'INSERT,UPDATE,REFERENCES') column_dml
    FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN('r','p','v','m','f')`,[V])).rows;
  assert.ok(grants.every(r=>!r.dml&&!r.column_dml),'verifier must never own a physical or money writer');
  assert.deepEqual((await db.query("SELECT pg_has_role('ozzyl_app',$1,'MEMBER') app_member,pg_has_role('ozzyl_g16_executor',$1,'MEMBER') executor_member,has_schema_privilege($1,'public','CREATE') schema_create",[V])).rows[0],{app_member:false,executor_member:false,schema_create:false});
  assert.deepEqual((await db.query("SELECT reloptions FROM pg_class WHERE oid='public.g16_pharmacy_lot_location'::regclass")).rows[0].reloptions.sort(),['security_barrier=true','security_invoker=true']);
  const example=(await db.query("SELECT shop_id FROM public.g16_pharmacy_transfer_lot_receipts LIMIT 1")).rows[0];assert.ok(example,'run whole-lot fixture before catalog');
  await db.query('SET LOCAL ROLE ozzyl_g16_pharmacy_verifier');
  await db.query("SELECT set_config('app.shop_id','',true)");
  assert.equal((await db.query("SELECT count(*)::int n FROM public.g16_pharmacy_lot_location")).rows[0].n,0);
  await db.query("SELECT set_config('app.shop_id',$1,true)",[example.shop_id]);
  assert.ok((await db.query("SELECT count(*)::int n FROM public.g16_pharmacy_lot_location")).rows[0].n>0);
  assert.equal((await db.query("SELECT count(*)::int n FROM public.g16_pharmacy_lot_location WHERE shop_id<>$1",[example.shop_id])).rows[0].n,0);
  await db.query('RESET ROLE');
  console.log('CATALOG PASS: dedicated pharmacy verifier owns only nine functions, has no relation DML or caller membership, and exact tenant-scoped read visibility');

 // The whole-lot quarantine extension writes only the two original batch counters.
 const counterGrants=(await db.query(`SELECT a.attname FROM pg_attribute a WHERE a.attrelid='public.pharmacy_batches'::regclass
   AND a.attnum>0 AND NOT a.attisdropped AND has_column_privilege($1,a.attrelid,a.attnum,'UPDATE') ORDER BY a.attname`,[P])).rows.map(x=>x.attname);
 assert.deepEqual(counterGrants,['quarantined_pieces','recalled','saleable_pieces']);
 for(const role of [A,E,V])assert.equal((await db.query("SELECT has_any_column_privilege($1,'public.pharmacy_batches','UPDATE') AS edit",[role])).rows[0].edit,false,role);
 assert.equal((await db.query("SELECT has_table_privilege($1,'public.pharmacy_batches','UPDATE,DELETE,INSERT') AS broad",[P])).rows[0].broad,false);
 const sale=(await db.query("SELECT prosrc FROM pg_proc WHERE oid='public.pharmacy092_apply_canonical_movement()'::regprocedure")).rows[0];
 assert.equal(sha(sale.prosrc),sha(sourceBodies.get('pharmacy092_apply_canonical_movement/0')!.body));
 console.log('CATALOG PASS: exact original pharmacy FEFO body, protected two-counter and guarded recall flag update only, no app/executor/verifier update');
 const relocationACL=(await db.query("SELECT relrowsecurity,relforcerowsecurity,has_table_privilege('ozzyl_app',oid,'INSERT,UPDATE,DELETE,TRUNCATE') app_write,has_table_privilege('ozzyl_g16_executor',oid,'INSERT,UPDATE,DELETE,TRUNCATE') executor_write,has_table_privilege('ozzyl_g16_bill_poster',oid,'INSERT') poster_insert,has_table_privilege('ozzyl_g16_bill_poster',oid,'UPDATE,DELETE,TRUNCATE') poster_mutate,has_table_privilege('ozzyl_g16_pharmacy_verifier',oid,'SELECT') verifier_read FROM pg_class WHERE oid='public.pharmacy_g16_held_relocations'::regclass")).rows[0];
 assert.deepEqual(relocationACL,{relrowsecurity:true,relforcerowsecurity:true,app_write:false,executor_write:false,poster_insert:true,poster_mutate:false,verifier_read:true});
 console.log('CATALOG PASS: exact held-relocation evidence, tenant RLS and insert-only original writer');
 const recallIndex=(await db.query("SELECT i.indisvalid,i.indisready,pg_get_indexdef(i.indexrelid) AS definition FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid WHERE c.oid=to_regclass('public.pharmacy_batch_events_original_lot_trace')")).rows;
 assert.equal(recallIndex.length,1,'index #107 must be installed once');
 assert.equal(recallIndex[0].indisvalid,true);assert.equal(recallIndex[0].indisready,true);
 assert.match(recallIndex[0].definition,/pharmacy_batch_events_original_lot_trace/);
 assert.match(recallIndex[0].definition,/shop_id, batch_id, recorded_at, id/);
 assert.match(recallIndex[0].definition,/INCLUDE.*kind.*pieces.*stock_movement_id.*original_sale_event_id/);
 console.log('CATALOG PASS: #107 original immutable event lookup index exact provenance and usable state');
 const manualContactAcl=(await db.query(`SELECT c.relrowsecurity,c.relforcerowsecurity,
  has_table_privilege('ozzyl_app',c.oid,'SELECT') AS can_read,
  has_table_privilege('ozzyl_app',c.oid,'INSERT') AS can_insert,
  has_table_privilege('ozzyl_app',c.oid,'UPDATE,DELETE,TRUNCATE') AS can_mutate
  FROM pg_class c WHERE c.oid='public.pharmacy_recall_manual_contacts'::regclass`)).rows[0];
 assert.deepEqual(manualContactAcl,{relrowsecurity:true,relforcerowsecurity:true,can_read:true,can_insert:true,can_mutate:false});
 const correctionAcl=(await db.query(`SELECT
  has_table_privilege('ozzyl_g16_correction_writer','public.location_stock','INSERT,UPDATE,DELETE') stock_dml,
  has_table_privilege('ozzyl_g16_correction_writer','public.invoice_payments','INSERT') can_append,
  has_table_privilege('ozzyl_g16_correction_writer','public.invoice_payments','UPDATE,DELETE') can_mutate,
  has_table_privilege('ozzyl_g16_correction_writer','public.audit_events','INSERT') audit_write`)).rows[0];
 assert.deepEqual(correctionAcl,{stock_dml:false,can_append:true,can_mutate:false,audit_write:true});
 const guardExists=(await db.query(`SELECT count(*)::int n FROM pg_trigger WHERE tgrelid IN
  ('public.invoice_payments'::regclass,'public.g16_refund_payment_allocations'::regclass,
   'public.pharmacy_recall_manual_contacts'::regclass) AND NOT tgisinternal AND tgname IN
  ('g16_correction_payment_guard','g16_correction_refund_cap','pharmacy_validate_manual_recall_contact',
   'pharmacy_recall_manual_contact_immutable')`)).rows[0].n;
 assert.equal(guardExists,4);
 console.log('CATALOG PASS: #108 signed noncash correction writer strictly isolated, #109 recalled contact append-only RLS and all four guards');
 const originalGuard=(await db.query("SELECT prosrc FROM pg_proc WHERE oid='public.g16_correction_payment_insert_guard()'::regprocedure")).rows[0];
 assert.equal(sha(originalGuard.prosrc),sha(sourceBodies.get('g16_correction_payment_insert_guard/0')!.body),'original signed correction guard must match newest #110 exact source');
 const pairCheck=(await db.query("SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='public.invoice_payments'::regclass AND conname='invoice_payments_amount_minor_check'")).rows;
 assert.equal(pairCheck.length,1);
 assert.match(pairCheck[0].definition,/g16_correction_paired_payment_id/);
 const pairIndex=(await db.query("SELECT indisvalid,indisready FROM pg_index WHERE indexrelid='public.g16_correction_pair_once'::regclass")).rows[0];
 assert.deepEqual(pairIndex,{indisvalid:true,indisready:true});
 const methodWriter=(await db.query("SELECT pg_get_userbyid(proowner) AS owner,prosecdef AS definer,has_function_privilege('ozzyl_app',oid,'EXECUTE') app_exec,has_function_privilege('ozzyl_g16_executor',oid,'EXECUTE') executor_exec FROM pg_proc WHERE oid='public.g16_post_original_manual_method_reclassification(uuid,uuid,uuid,uuid,uuid,text,bigint,text,text)'::regprocedure")).rows[0];
 assert.deepEqual(methodWriter,{owner:'ozzyl_g16_correction_writer',definer:true,app_exec:true,executor_exec:false});
 console.log('CATALOG PASS: #110 original signed method pair guard/body, immutable source and narrowly scoped definer');
 await db.query('ROLLBACK');
}finally{await db.end();}
