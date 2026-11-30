/**
 * Local disposable-only negative: the actual ozzyl_app session enters a
 * PostgreSQL SECURITY DEFINER function owned by ozzyl_g16_bill_poster.
 * A complete six-unit/eight-event same-XID forged graph must not acquire
 * original stock/custody authority. Not an app endpoint or migration.
 */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import type {Pool} from 'pg';
type Scope=(pool:Pool,fn:(tx:any)=>Promise<any>)=>Promise<any>;
export async function qaForgedApprovedPosterMixed(opts:{
 admin:Pool;app:Pool;scope:Scope;shop:string;invoice:string;line:string;owner:string;
 receiveBoxes:string[];releaseBoxes:string[];damagedIds:string[];
 before:unknown; fingerprint:()=>Promise<unknown>;
}){
 const {admin,app,scope,shop,invoice,line,owner,receiveBoxes,releaseBoxes,damagedIds,before,fingerprint}=opts;
 assert.equal(process.env.NODE_ENV,'test','Only disposable test mode may install temporary QA SECDEF');
 assert.equal(process.env.A00_FORGED_COMPLETE_APP_POSTER_QA,'YES','Explicit forged graph QA opt-in required');
 assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS,'CI/Codespaces runner forbidden');
 assert.match(process.env.DATABASE_OWNER_URL||'',/^postgres:\/\/postgres@127\.0\.0\.1:55\d{3}\/g16qa$/);
 assert.match(process.env.DATABASE_URL||'',/^postgres:\/\/ozzyl_app@127\.0\.0\.1:55\d{3}\/g16qa$/);
 const name='a00_qa_mixed_'+randomUUID().replaceAll('-','');
 const sig='public.'+name+'(uuid,uuid,uuid,uuid,uuid,uuid[],uuid[],uuid[],text)';
 const call='SELECT public.'+name+'($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::uuid[],$7::uuid[],$8::uuid[],$9::text) AS outcome';
 const definition=readFileSync(new URL('./fixtures/a00-approved-writer-same-xid-forgery.sql',import.meta.url),'utf8')
  .replaceAll('__QA_FN__',name);
 await scope(admin,async tx=>{
   await tx.query(definition);
   await tx.query('ALTER FUNCTION '+sig+' OWNER TO ozzyl_g16_bill_poster');
   await tx.query('REVOKE ALL ON FUNCTION '+sig+' FROM PUBLIC,ozzyl_g16_executor');
   await tx.query('GRANT EXECUTE ON FUNCTION '+sig+' TO ozzyl_app');
 });
 const args=[shop,randomUUID(),invoice,line,owner,receiveBoxes,releaseBoxes,damagedIds];
 try{
  const id=await scope(app,async tx=>(await tx.query(call,[...args,'IDENTITY'])).rows[0].outcome);
  assert.equal(id,'ozzyl_g16_bill_poster:ozzyl_app','Actual app session must enter approved definer role');
  console.log('A00_REAL_APP_SESSION_APPROVED_WRITER_IDENTITY_PASS');
  if(process.env.A00_PG248_SERIAL_TRUSTED_WRITER_QA==='YES'){
   assert.equal(process.env.A00_PG247_SERIAL_COMPAT_QA,'YES',
     'PG248 trusted-writer attack QA requires the exact 232 + PG247 predecessor schema');
   // PG248 deliberately rejects an unlisted SECURITY DEFINER wrapper at the
   // first serial-custody write. The complete FORGE_FULL body still attempts
   // the six-Q/eight-event same-XID graph; no partial ledger may persist.
   await assert.rejects(scope(app,async tx=>{
     await tx.query('INSERT INTO public.invoice_order_partial_returns(shop_id,id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) VALUES($1,$2,$3,$4,600,0,$5)',
       [shop,args[1],invoice,owner,'A00 PG248 full same-XID trusted-writer denial']);
     return tx.query(call,[...args,'FORGE_FULL']);
   }),(e:any)=>{
     assert.equal(e.code,'23514','PG248 must reject the forged approved-writer graph with check-violation SQLSTATE');
     assert.equal(String(e.message),'SERIAL_PACK_RETURN_ORIGINAL_SOURCE_REQUIRED',
       'PG248 must fail closed on the trusted-writer exact-statement allowlist');
     return true;
   });
   assert.deepEqual(await fingerprint(),before,
     'PG248 rejection must leave Finance, Stock, Serial, Custody and audit fingerprints unchanged');
   console.log('A00_REAL_APP_POSTER_GUARD_DENIAL_PASS');
   console.log('A00_REAL_APP_POSTER_FULL_SAME_XID_FORGED_GRAPH_REJECTED_PASS');
   console.log('A00_PG248_REAL_APP_POSTER_FULL_SAME_XID_FORGED_GRAPH_REJECTED_PASS');
   return;
  }
   await assert.rejects(scope(app,async tx=>{
     await tx.query('INSERT INTO public.invoice_order_partial_returns(shop_id,id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) VALUES($1,$2,$3,$4,600,0,$5)',
       [shop,args[1],invoice,owner,'A00 full same-XID Serial event stage']);
     const staged=await tx.query(call,[...args,'STAGE']);
     assert.equal(staged.rows[0].outcome,'A00_QA_SIX_Q_EIGHT_EVENTS_STAGED',
       'Forged partition and eight signed-looking Serial events must all be staged before final custody check');
     throw Error('A00_QA_EXPECTED_STAGE_ROLLBACK');
   }),e=>e?.message==='A00_QA_EXPECTED_STAGE_ROLLBACK');
   assert.deepEqual(await fingerprint(),before,
     'Rolled-back complete six Q/eight event graph must have zero persistent financial/stock/custody changes');
   console.log('A00_REAL_APP_POSTER_SAME_XID_ALL_SIX_Q_EIGHT_EVENTS_STAGED_ROLLBACK_PASS');
  await assert.rejects(scope(app,async tx=>{
    // The actual app login owns the source header; only child rows execute
    // under the approved poster SECURITY DEFINER, all in one original XID.
    await tx.query('INSERT INTO public.invoice_order_partial_returns(shop_id,id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) VALUES($1,$2,$3,$4,600,0,$5)',
      [shop,args[1],invoice,owner,'A00 exact SQL same-XID negative']);
    return tx.query(call,[...args,'FORGE']);
   }),(e:any)=>{
   assert.equal(e.code,'23514','Same-XID complete Serial event graph must be rejected by original business constraint');
   assert.equal(String(e.message),'SERIAL_PACK_RETURN_ORIGINAL_SOURCE_REQUIRED',
    'Must reject specifically on missing signed original stock/custody source, not an unrelated schema/ACL error');
   assert.doesNotMatch(String(e.message),/A00_QA_FORGERY_UNEXPECTEDLY_PASSED/);
   console.log('A00_REAL_APP_POSTER_GUARD_DENIAL_PASS',e.code,String(e.message).slice(0,160));
   return true;
  });
  assert.deepEqual(await fingerprint(),before,
   'Rejected approved-writer SQL forged graph modified original 20-table financial, stock, serial or audit ledger');
  console.log('A00_REAL_APP_POSTER_SAME_XID_FORGED_SERIAL_EVENTS_REJECTED_PASS');
  await assert.rejects(scope(app,async tx=>{
    await tx.query('INSERT INTO public.invoice_order_partial_returns(shop_id,id,invoice_id,actor_user_id,credit_minor,refund_minor,reason) VALUES($1,$2,$3,$4,600,0,$5)',
      [shop,args[1],invoice,owner,'A00 full forged stock and custody graph']);
    const full=await tx.query(call,[...args,'FORGE_FULL']);
    assert.equal(full.rows[0].outcome,'A00_QA_FULL_FORGED_GRAPH_STAGED',
      'Approved writer must stage the full same-XID stock, COGS, location and custody graph before deferred checks');
    await tx.query('SET CONSTRAINTS ALL IMMEDIATE');
    throw Error('A00_QA_FULL_FORGED_GRAPH_UNEXPECTEDLY_PASSED');
  }),(e:any)=>{
    console.log('A00_FULL_FORGE_DENIAL_DIAGNOSTIC',e.code,String(e.message),e.constraint??'',e.detail??'');
    assert.equal(e.code,'23514','Full forged approved-writer graph must fail with the original business guard');
    assert.equal(String(e.message),'SERIAL_PACK_RETURN_ORIGINAL_SOURCE_REQUIRED',
      'Full forged graph must be rejected for absent original signed sale/handover provenance');
    console.log('A00_REAL_APP_POSTER_FULL_SAME_XID_FORGED_GRAPH_REJECTED_PASS',e.code,String(e.message));
    return true;
  });
  assert.deepEqual(await fingerprint(),before,
    'Full forged approved-writer graph modified original 20-table financial, stock, serial or audit ledger');
 }finally{
  await scope(admin,tx=>tx.query('DROP FUNCTION IF EXISTS '+sig));
 }
}