/** Isolated 221-schema regression driver. Derives disposable QA scripts only; never edits the canonical manifest. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve,join} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.equal(process.env.AGENT3_FINAL_221_QA,'YES');
for(const v of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','CI','CODESPACES','GITHUB_ACTIONS'])
 assert.ok(!process.env[v],v+' must not point to an external target');
assert.notEqual(process.env.NODE_ENV,'production');
const harness=readFileSync(join(root,'scripts/agent6-final-migrator-pg18-qa.mjs'),'utf8');
const sealed=readFileSync(join(root,'scripts/agent-a-sealed-sales-pg18-qa.ts'),'utf8');
const replaceOnce=(src,find,replace)=>{
 assert.equal(src.split(find).length,2,'QA fixture changed, review required: '+find.slice(0,50));
 return src.replace(find,replace);
};
const fixture=join(root,'scripts/.agent3-final-sealed-221-'+process.pid+'.ts');
const originalFixture=join(root,'scripts/.agent3-original-sealed-221-'+process.pid+'.ts');
const mobileFixture=join(root,'scripts/.agent3-mobile-sealed-221-'+process.pid+'.ts');
const cashFixture=join(root,'scripts/.agent3-cash-sealed-221-'+process.pid+'.ts');
const runner=join(root,'scripts/.agent3-final-migrator-221-'+process.pid+'.mjs');
let edited=replaceOnce(sealed,"assert.equal(proof.rows[0].ledger,87)","assert.equal(proof.rows[0].ledger,221)");
edited=replaceOnce(edited,
"const pass=async(label:string,fn:()=>Promise<void>)=>{await fn();console.log('AGENT_A_SEALED_PASS',++passed,label);};",
`const focused=new Set([
 'authentic sealed carton, four boxes, and loose GRN',
 'tracked same-line mixed whole packs and remaining reservation cancellation'
]);
const pass=async(label:string,fn:()=>Promise<void>)=>{
 if(!focused.has(label))return;
 await fn();
 console.log('AGENT_A_SEALED_PASS',++passed,label);
};`);
edited=replaceOnce(edited,"import pg,{type PoolClient} from 'pg';",`import pg,{type PoolClient} from 'pg';
import {COGS_PHYSICAL_PROOF_SQL} from '../src/retail/cogs-physical-evidence-audit.js';`);
const receiptMarker="console.log('AGENT_A_TRACKED_NONSTOCK_RESTORE_PASS exact original saleable recovery and historical cost, no cash or second credit');";
edited=replaceOnce(edited,receiptMarker,`const verified=await scope(app,tx=>tx.query(COGS_PHYSICAL_PROOF_SQL,[shop,product,1000]));
    const candidate=verified.rows.find(x=>x.id===pair[0].json().stockMovementId);
    assert.ok(candidate,'actual persisted salvage stock movement missing from canonical COGS source query');
    assert.equal(candidate.nonstock_salvage_proven,true,'RETURNED origin / NONSTOCK_SALVAGED link not independently verified');
    assert.equal(candidate.cost_minor,'100','original known COGS not carried');
    assert.equal(candidate.unknown_reason,null,'unknown cost not permitted');
    const linked=await scope(app,tx=>tx.query(\`SELECT orig.event_type origin,se.event_type salvage,m.order_partial_return_id AS "returnId",
       to_jsonb(se)->>'nonstock_origin_event_id' AS "originId", orig.id::text AS "originalId"
       FROM stock_movements m
       JOIN electronics_serial_events se ON se.shop_id=m.shop_id AND se.id=m.nonstock_salvage_event_id
       JOIN electronics_serial_events orig ON orig.shop_id=se.shop_id
          AND orig.id::text=to_jsonb(se)->>'nonstock_origin_event_id'
       WHERE m.shop_id=$1 AND m.id=$2 AND orig.unit_id=se.unit_id\`,[shop,pair[0].json().stockMovementId]));
    assert.equal(linked.rowCount,1,'exact immutable origin/restore pair missing');
    assert.deepEqual(linked.rows[0],{origin:'RETURNED',salvage:'NONSTOCK_SALVAGED',returnId:result.returnId,originId:linked.rows[0].originalId,originalId:linked.rows[0].originalId});
    console.log('AGENT3_ACTUAL_RETURNED_TO_NONSTOCK_SALVAGED_VERIFIED_COGS_PASS');
    ${receiptMarker}`);
const targetStart=edited.indexOf("if(process.env.AGENT_A_TRACKED_MIXED_PACK_QA==='YES')await pass(");
assert.ok(targetStart>0,'tracked mixed test not found');
const paidPair='const idem=key(),pair=await Promise.all([post(path,body,idem),post(path,body,idem)]);assert.deepEqual(pair.map(r=>r.statusCode).sort(),[200,201],pair.map(r=>r.body).join(\' / \'));';
const pairAt=edited.indexOf(paidPair,targetStart);
assert.ok(pairAt>targetStart,'tracked paid concurrent return source changed');
let originalEdited=edited.slice(0,pairAt)+`const idem=key(),pair=await Promise.all([post(path,body,idem),post(path,body,idem)]);
   assert.deepEqual(pair.map(r=>r.statusCode).sort(),[409,409],pair.map(r=>r.body).join(' / '));
   assert.ok(pair.every(r=>r.json().code==='G16_PARTIAL_RETURN_REFUND_INVALID'),pair.map(r=>r.body).join(' / '));
   assert.deepEqual(await facts(),before,'original 221 failure must roll back stock');
   const rejected=await scope(app,tx=>tx.query("SELECT (SELECT count(*)::int FROM invoice_order_partial_returns WHERE shop_id=$1 AND invoice_id=$2) partials,(SELECT count(*)::int FROM refund_records WHERE shop_id=$1 AND invoice_id=$2) refunds",[shop,invoice]));
   assert.deepEqual(rejected.rows,[{partials:0,refunds:0}],'original 221 failure must roll back finance/return event');
   console.log('AGENT3_ORIGINAL_221_AUTHENTICATED_MIXED_REFUND_INVALID_REPRODUCED');
   return;`+edited.slice(pairAt+paidPair.length);
const mobileEdited=edited.slice(0,targetStart)+edited.slice(targetStart).replaceAll("method:'MANUAL_BANK'","method:'MANUAL_MOBILE'");
const cashBody="const body={...draft,confirmed:true,reason:'One intact and one damaged complete box, cancel reserved box',expectedCreditBeforeMinor:0,expectedCreditMinor:600,returnLocationId:location,...(paidMixed?{method:'MANUAL_BANK',branchId:branch}:{})};";
const cashReplacement=`const opened=await post('/cash-shifts/open',{openingFloatMinor:'1000',branchId:branch});
   assert.equal(opened.statusCode,201,opened.body);
   const shift=opened.json().shiftId;
   assert.ok(shift,'real owner OPEN cash shift required');
   const body={...draft,confirmed:true,reason:'One intact and one damaged complete box, cancel reserved box',expectedCreditBeforeMinor:0,expectedCreditMinor:600,returnLocationId:location,...(paidMixed?{method:'CASH',branchId:branch,cashShiftId:shift}:{})};`;
const cashEdited=edited.slice(0,targetStart)+replaceOnce(edited.slice(targetStart),cashBody,cashReplacement);
let adapted=replaceOnce(harness,"  if(business){",`   if(business){
    const beforeAccess=await dbQuery("SELECT has_function_privilege('ozzyl_app','public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)','EXECUTE') AS allowed");
    const originalDef=await dbQuery("SELECT pg_get_functiondef('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure) AS body");
    assert.equal(originalDef.length,1);
    assert.match(originalDef[0].body,/partial_return_id=p_return AND method='EXCHANGE_CREDIT'/);
    const patch=readFileSync(join(root,'sql/candidates/agent3_g16_partial_refund_method_repair_UNNUMBERED.sql'),'utf8');
    await dbQuery(patch);
    const defs=await dbQuery("SELECT pg_get_functiondef('public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)'::regprocedure) AS body");
    assert.equal(defs.length,1);
    assert.match(defs[0].body,/method IN\\('CASH','MANUAL_BANK','MANUAL_MOBILE'\\)/);
    assert.match(defs[0].body,/f.amount_minor=r.refund_minor/);
    assert.doesNotMatch(defs[0].body,/partial_return_id=p_return AND method='EXCHANGE_CREDIT';/);
    const appAccess=await dbQuery("SELECT has_function_privilege('ozzyl_app','public.g16_apply_original_partial_return(uuid,uuid,uuid,uuid,text,bigint,uuid,jsonb)','EXECUTE') AS allowed");
    assert.deepEqual(appAccess,beforeAccess,'additive overlay must preserve exact original EXECUTE ACL');
    const forbidden=await dbQuery("SELECT pg_has_role('ozzyl_app','ozzyl_cash_refund_executor','USAGE') AS cash, pg_has_role('ozzyl_app','ozzyl_g16_bill_poster','USAGE') AS poster");
    assert.deepEqual(forbidden,[{cash:false,poster:false}],'app must not inherit restricted cash/poster privileges');
    console.log('AGENT3_EFFECTIVE_221_REFUND_METHOD_AND_RESTRICTED_EXECUTE_PASS');`);
const after="console.log('A00_NUMBERED_221_FULL_WARRANTY_6_OF_6_AND_LEDGER_PASS');";
adapted=replaceOnce(adapted,after,`${after}
    // Restore the exact pg_get_functiondef of the disposable 221 schema for a
    // fresh authenticated pre-fix negative; keep its ledger/checksums untouched.
    await dbQuery(originalDef[0].body);
    const rejectedOutput=run(process.execPath,['--import','tsx','scripts/${originalFixture.split('/').at(-1)}'],{
      cwd:root,timeout:108000,
      env:{...env,AGENT_A_TRACKED_MIXED_PACK_QA:'YES',AGENT_A_TRACKED_MIXED_PAID_QA:'YES'}
    });
    assert.match(rejectedOutput,/AGENT3_ORIGINAL_221_AUTHENTICATED_MIXED_REFUND_INVALID_REPRODUCED/);
    console.log('AGENT3_ORIGINAL_221_AUTHENTICATED_MIXED_REFUND_INVALID_REPRODUCED');
    // Apply only the reviewed add-on after the exact original has reproduced.
    await dbQuery(patch);
    const sealedOutput=run(process.execPath,['--import','tsx','scripts/${fixture.split('/').at(-1)}'],{
      cwd:root,timeout:108000,
      env:{...env,AGENT_A_TRACKED_MIXED_PACK_QA:'YES',
        AGENT_A_TRACKED_MIXED_PAID_QA:'YES',
        AGENT_A_TRACKED_NONSTOCK_RESTORE_QA:'YES',
        AGENT_A_NONSTOCK_SALVAGE_QA:'YES',
        AGENT_A_NONSTOCK_PACK_OPEN_QA:'YES',
        AGENT_A_TRACKED_NONSTOCK_UNKNOWN_COST_QA:'NO'}
    });
    assert.match(sealedOutput,/AGENT3_ACTUAL_RETURNED_TO_NONSTOCK_SALVAGED_VERIFIED_COGS_PASS/);
    console.log('AGENT3_221_AUTHENTICATED_MIXED_PARTIAL_SALVAGE_AND_COGS_PASS');
    console.log(sealedOutput.split('\\n').filter(x=>/AGENT_A_SEALED_SUMMARY|AGENT_A_TRACKED_NONSTOCK_RESTORE_PASS|AGENT3_ACTUAL_/.test(x)).join('\\n'));
    const mobileOutput=run(process.execPath,['--import','tsx','scripts/${mobileFixture.split('/').at(-1)}'],{
      cwd:root,timeout:108000,
      env:{...env,AGENT_A_TRACKED_MIXED_PACK_QA:'YES',AGENT_A_TRACKED_MIXED_PAID_QA:'YES',
        AGENT_A_TRACKED_NONSTOCK_RESTORE_QA:'YES',AGENT_A_NONSTOCK_PACK_OPEN_QA:'YES',AGENT_A_NONSTOCK_SALVAGE_QA:'YES'}
    });
    assert.match(mobileOutput,/AGENT3_ACTUAL_RETURNED_TO_NONSTOCK_SALVAGED_VERIFIED_COGS_PASS/);
    console.log('AGENT3_221_MANUAL_MOBILE_PAID_MIXED_PARTIAL_AND_SALVAGE_PASS');
    const cashOutput=run(process.execPath,['--import','tsx','scripts/${cashFixture.split('/').at(-1)}'],{
      cwd:root,timeout:108000,
      env:{...env,AGENT_A_TRACKED_MIXED_PACK_QA:'YES',AGENT_A_TRACKED_MIXED_PAID_QA:'YES',
        AGENT_A_TRACKED_NONSTOCK_RESTORE_QA:'YES',AGENT_A_NONSTOCK_PACK_OPEN_QA:'YES',AGENT_A_NONSTOCK_SALVAGE_QA:'YES'}
    });
    assert.match(cashOutput,/AGENT3_ACTUAL_RETURNED_TO_NONSTOCK_SALVAGED_VERIFIED_COGS_PASS/);
    console.log('AGENT3_221_ORDINARY_CASH_OPEN_SHIFT_PARTIAL_AND_SALVAGE_PASS');`);
if(process.env.AGENT3_FOCUSED_221_QA==='YES'){
  // Prior exact 221 warranty/cash checks already completed against the same
  // additive overlay; target-only replay avoids duplicate expensive Chromium.
  const first=adapted.indexOf('   const cash=run(');
  const last=adapted.indexOf('    // Restore the exact pg_get_functiondef',first);
  assert.ok(first>0&&last>first,'upstream auth harness changed; no skip allowed');
  assert.ok(adapted.slice(first,last).includes('A00_NUMBERED_221_AUTHENTICATED_CASH_AND_ZERO_BACKED_PASS'));
  assert.ok(adapted.slice(first,last).includes('A00_NUMBERED_221_FULL_WARRANTY_6_OF_6_AND_LEDGER_PASS'));
  adapted=adapted.slice(0,first)+
    `    console.log('AGENT3_FOCUSED_RUN_USES_PREVIOUS_AUTHENTICATED_FINANCE_EVIDENCE');
`+
    adapted.slice(last);
}
try{
 writeFileSync(fixture,edited);
 writeFileSync(originalFixture,originalEdited);
 writeFileSync(mobileFixture,mobileEdited);
 writeFileSync(cashFixture,cashEdited);
 writeFileSync(runner,adapted);
 const r=spawnSync(process.execPath,[runner,'business72'],{cwd:root,
  env:{...process.env,AGENT6_MIGRATOR_DISPOSABLE_QA:'YES'},encoding:'utf8',
  maxBuffer:8*1024*1024,timeout:300000});
 process.stdout.write(r.stdout||'');
 if(r.status!==0||r.error)throw Error('AGENT3_221_QA_FAILED exit='+r.status+' '+(r.stderr||r.error||'').toString().slice(-9000));
 console.log('AGENT3_FINAL_QA_SUCCEEDED');
}finally{
 rmSync(fixture,{force:true});
 rmSync(originalFixture,{force:true});
 rmSync(mobileFixture,{force:true});
 rmSync(cashFixture,{force:true});
 rmSync(runner,{force:true});
}
