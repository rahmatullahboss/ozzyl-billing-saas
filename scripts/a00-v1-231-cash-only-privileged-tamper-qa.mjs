/** Genuine 231 disposable PG18 test of claim-bound CASH-only tampering.
 * TEMPORARY QA security-definer owner function simulates a compromised
 * privileged writer; it is NEVER a production privilege or live migration.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
assert.equal(process.env.A00_G16_231_CASH_ONLY_TAMPER_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[key],'Existing SQL target refused: '+key);
const root=resolve(new URL('..',import.meta.url).pathname);
const tag=randomBytes(6).toString('hex');
const fixtureName='.a00-231-solecash-'+tag+'.ts';
const wrapperName='.a00-231-solecash-'+tag+'.mjs';
const files=[join(root,'scripts',fixtureName),join(root,'scripts',wrapperName)];
function replaceOnce(s,a,b){assert.equal(s.split(a).length,2,'Unexpected original source drift: '+a.slice(0,90));return s.replace(a,b)}
const injection="\n      // Owner-only fault-injection exists strictly inside disposable PG18.\n      // Real application roles cannot create this function or direct-delete funds.\n      await ownerDb.query(\"CREATE FUNCTION public.a00_qa_cash_only_tamper(p_shop uuid,p_return uuid,p_exchange_refund uuid)\\nRETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $qa$\\nDECLARE deleted integer;\\nBEGIN\\n IF current_database()<>'g16qa' OR session_user<>'ozzyl_app'\\n   OR p_shop IS DISTINCT FROM nullif(current_setting('app.shop_id',true),'')::uuid\\n THEN RAISE EXCEPTION 'A00_QA_DISPOSABLE_ONLY' USING ERRCODE='42501'; END IF;\\n DELETE FROM public.g16_refund_payment_allocations WHERE shop_id=p_shop AND refund_id=p_exchange_refund;\\n DELETE FROM public.refund_records WHERE shop_id=p_shop AND id=p_exchange_refund\\n   AND partial_return_id=p_return AND method='EXCHANGE_CREDIT';\\n GET DIAGNOSTICS deleted=ROW_COUNT;\\n IF deleted<>1 THEN RAISE EXCEPTION 'A00_QA_INTERNAL_ROW_MISSING'; END IF;\\n RETURN deleted;\\nEND $qa$;\\nREVOKE ALL ON FUNCTION public.a00_qa_cash_only_tamper(uuid,uuid,uuid) FROM PUBLIC;\\nGRANT EXECUTE ON FUNCTION public.a00_qa_cash_only_tamper(uuid,uuid,uuid) TO ozzyl_app;\");\n      let tampered=false;\n      const beforeTamper=await facts();\n      await assert.rejects(scopedTx(shop,async tx=>{\n        const evidence=await lockG16WarrantyExchangeEvidenceTx(tx,actor as any,sessionHash,{\n          claimId,replacementSerialNumber:alternateReplacementGrns[1].serialNumber,\n          sourceLocationId:replacementLocation,coveragePolicy:'NEW_SALE_TERMS',\n          customerAgreedSubstituteOrUpgrade:true,expectedOriginalEmiRevision:1\n        });\n        const source=await lockG16WarrantyProtectedSourcesTx(tx,actor as any,sessionHash,evidence);\n        const original=await writeOriginalApprovedWarrantyNonstockTx(\n          tx,actor as any,sessionHash,source,'Disposable claim-bound sole-cash tamper');\n        assert.ok(original.returnId&&original.originalRefundId&&original.cashRefundId);\n        const altered=await tx.query('SELECT public.a00_qa_cash_only_tamper($1,$2,$3) AS deleted',\n          [shop,original.returnId,original.originalRefundId]);\n        assert.equal(altered.rows[0].deleted,1);\n        const sole=await tx.query('SELECT method,amount_minor::text AS amount FROM refund_records WHERE shop_id=$1 AND partial_return_id=$2',\n          [shop,original.returnId]);\n        assert.deepEqual(sole.rows,[{method:'CASH',amount:'500'}]);\n        tampered=true;\n        await tx.query('SET CONSTRAINTS g16_tracked_refund_allocation_complete_guard IMMEDIATE');\n        throw Error('A00_MISSING_OR_BYPASSED_SOLE_CASH_DEFERRED_GUARD');\n      }),(e:any)=>tampered&&e.code==='23514'&&\n        /G16_WARRANTY_REFUND_FULL_SOURCE_PROOF_REQUIRED|G16_WARRANTY_REFUND_CONSERVATION_MISMATCH|G16_TRACKED_REFUND_ALLOCATION_REQUIRED|G16_WARRANTY_REFUND_PHYSICAL_CASH_REQUIRED/.test(e.message));\n      assert.equal(tampered,true);\n      assert.deepEqual(await facts(),beforeTamper);\n      console.log('A00_231_SOLE_CASH_PRIVILEGED_FAULT_DEFERRED_DENIED_ROLLBACK_PASS');\n";
try{
 let original=readFileSync(join(root,'scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts'),'utf8');
 original=replaceOnce(original,'      const beforeCash=await facts();',
   '      const beforeCash=await facts();'+injection);
 writeFileSync(files[0],original);
 let wrapper=readFileSync(join(root,'scripts/a00-v1-230-finance-original-qa.mjs'),'utf8');
 const from="const source=readFileSync(join(root,'scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts'),'utf8');";
 const to="const source=readFileSync(join(root,'scripts/"+fixtureName+"'),'utf8');";
 wrapper=replaceOnce(wrapper," const warrantyPath=create('warranty',warranty);",
  " warranty=substitute(warranty,"+JSON.stringify(from)+","+JSON.stringify(to)+");\n const warrantyPath=create('warranty',warranty);");
 const check="assert.match(cash,/AUTHENTICATED_CHROMIUM_REAL_PG18_FUNDED_CASH_DOWNGRADE_COMMIT_PASS/);";
 const receipt="assert.match(cash,/A00_231_SOLE_CASH_PRIVILEGED_FAULT_DEFERRED_DENIED_ROLLBACK_PASS/);";
 wrapper=replaceOnce(wrapper," const runnerPath=create('finance-runner',runner);",
  " runner=substitute(runner,"+JSON.stringify(check)+","+JSON.stringify(check+receipt)+");\n const runnerPath=create('finance-runner',runner);");
 writeFileSync(files[1],wrapper);
 const r=spawnSync(process.execPath,['scripts/'+wrapperName],{
  cwd:root,encoding:'utf8',timeout:118000,maxBuffer:18*1024*1024,
  env:{...process.env,NODE_ENV:'test',A00_V1_230_FINANCE_BUSINESS_QA:'YES',
  A00_V1_G11_NUMBERED_231_QA:'YES',A00_FINANCE_236_REAL_NEGATIVE_QA:'YES'}});
 const out=(r.stdout||'')+'\n'+(r.stderr||'');
 for(const line of out.split('\n').filter(x=>/_PASS|Error|FAIL|AssertionError/.test(x)).slice(-30))
  console.log(line.slice(0,1900));
 assert.equal(r.status,0,'Actual original protected CASH-only injection not passed '+out.slice(-15000));
 assert.match(out,/A00_V1_231_FULL_AUTHENTICATED_FINANCE_SALVAGE_PASS/);
 assert.match(out,/AGENT6_CANONICAL_DISPOSABLE_DESTROYED/);
 console.log('A00_231_CLAIM_BOUND_CASH_ONLY_PRIVILEGED_TAMPER_FENCE_PASS');
}catch(error){process.exitCode=1;console.error('A00_231_SOLE_CASH_QA_FAIL '+String(error).slice(0,16000))}
finally{for(const path of files)try{unlinkSync(path)}catch{}}
