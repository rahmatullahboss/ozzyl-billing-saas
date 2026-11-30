/** Original authenticated G16 protected partial transaction, fault-injected pre-commit.
 * Pure disposable PostgreSQL18 231-schema; original SQL/source untouched.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
const schema232=process.env.A00_G16_DEFERRED_ORIGINAL_232_QA==='YES';
assert.ok(schema232?process.env.A00_G16_DEFERRED_ORIGINAL_231_QA!=='YES':process.env.A00_G16_DEFERRED_ORIGINAL_231_QA==='YES','Exactly one original deferred-finance QA mode required');
const target=schema232?232:231;
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[key],'Existing PG target is prohibited: '+key);
const root=resolve(new URL('..',import.meta.url).pathname);
const tag=randomBytes(6).toString('hex');
const fixtureName='.a00-'+target+'-warranty-deferred-'+tag+'.ts';
const wrapperName='.a00-'+target+'-finance-deferred-'+tag+'.mjs';
const files=[join(root,'scripts',fixtureName),join(root,'scripts',wrapperName)];
function replaceOnce(s,a,b){assert.equal(s.split(a).length,2,'Source moved: '+a.slice(0,120));return s.replace(a,b)}
const injection="\n      let originalStaged=false;\n      let reachedRefundGuard=false;\n      const noMoneyBefore=await facts();\n      for(const forbiddenMethod of ['CASH','MANUAL_BANK','MANUAL_MOBILE','EXCHANGE_CREDIT']){\n        await assert.rejects(scopedTx(shop,tx=>tx.query(\n          \"INSERT INTO refund_records(shop_id,invoice_id,actor_user_id,\"+\n          \"original_cashier_user_id,amount_minor,method,reason,refund_branch_id) \"+\n          \"VALUES($1,$2,$3,$4,500,$5,$6,$7)\",\n          [shop,serialInvoice,owner,owner,forbiddenMethod,\n           'Malicious direct app refund method without original protected writer',branch]\n        )),(e:any)=>e.code==='42501'||(e.code==='23514'&&\n        /G16_TRACKED_REFUND_ALLOCATION_REQUIRED|G16_WARRANTY_REFUND_FULL_SOURCE_PROOF_REQUIRED|G16_TRACKED_REFUND_ALLOCATION_METHOD_INVALID/.test(e.message)));\n      }\n      assert.deepEqual(await facts(),noMoneyBefore);\n      console.log('A00_231_G16_UNAUTHORIZED_DIRECT_REFUND_FOUR_METHODS_42501_OR_23514_PASS');\n\n      await assert.rejects(scopedTx(shop,async tx=>{\n        const observed=await lockG16WarrantyExchangeEvidenceTx(tx,actor as any,sessionHash,{\n          claimId,replacementSerialNumber:alternateReplacementGrns[1].serialNumber,\n          sourceLocationId:replacementLocation,coveragePolicy:'NEW_SALE_TERMS',\n          customerAgreedSubstituteOrUpgrade:true,expectedOriginalEmiRevision:1\n        });\n        const locked=await lockG16WarrantyProtectedSourcesTx(tx,actor as any,sessionHash,observed);\n        const original=await writeOriginalApprovedWarrantyNonstockTx(tx,actor as any,\n          sessionHash,locked,\n          'Adversarial protected original return before G10 cash allocation and payout');\n        assert.ok(original.returnId&&original.originalRefundId&&original.cashRefundId);\n        originalStaged=true;\n        const f=await tx.query(\"SELECT method,amount_minor::text AS amount FROM refund_records WHERE shop_id=$1 AND partial_return_id=$2\",\n          [shop,original.returnId]);\n        assert.ok(f.rows.some(x=>x.method==='CASH'&&x.amount==='500'));\n        assert.ok(f.rows.some(x=>x.method==='EXCHANGE_CREDIT'&&x.amount==='1500'));\n        reachedRefundGuard=true;\n        await tx.query('SET CONSTRAINTS g16_tracked_refund_allocation_complete_guard IMMEDIATE');\n        throw Error('A00_MISSING_OR_BYPASSED_DEFERRED_REFUND_GUARD');\n      }),(e:any)=>reachedRefundGuard&&e.code==='23514'&&\n        /G16_TRACKED_REFUND_ALLOCATION_REQUIRED|G16_WARRANTY_REFUND_FULL_SOURCE_PROOF_REQUIRED|G16_WARRANTY_REFUND_G10_ORIGINAL_PAIR_REQUIRED|G16_WARRANTY_REFUND_PHYSICAL_CASH_REQUIRED/.test(e.message));\n      assert.ok(originalStaged&&reachedRefundGuard);\n      assert.deepEqual(await facts(),noMoneyBefore);\n      console.log('A00_231_PROTECTED_ORIGINAL_REFUND_WITHOUT_G10_AND_CASH_DEFERRED_DENIED_PASS');\n";
try{
 let qa=readFileSync(join(root,'scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts'),'utf8');
 qa=replaceOnce(qa,'      const beforeCash=await facts();','      const beforeCash=await facts();'+injection.replaceAll('A00_231_','A00_'+target+'_'));
 writeFileSync(files[0],qa);
 let wrapper=readFileSync(join(root,'scripts/a00-v1-230-finance-original-qa.mjs'),'utf8');
 const anchor=" const warrantyPath=create('warranty',warranty);";
 const from="const source=readFileSync(join(root,'scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts'),'utf8');";
 const to="const source=readFileSync(join(root,'scripts/"+fixtureName+"'),'utf8');";
 wrapper=replaceOnce(wrapper,anchor,
  " warranty=substitute(warranty,"+JSON.stringify(from)+","+JSON.stringify(to)+");\n"+anchor);
 const check="assert.match(cash,/AUTHENTICATED_CHROMIUM_REAL_PG18_FUNDED_CASH_DOWNGRADE_COMMIT_PASS/);";
 wrapper=replaceOnce(wrapper," const runnerPath=create('finance-runner',runner);",
  " runner=substitute(runner,"+JSON.stringify(check)+","+
  JSON.stringify((check+" assert.match(cash,/A00_231_G16_UNAUTHORIZED_DIRECT_REFUND_FOUR_METHODS_42501_OR_23514_PASS/); assert.match(cash,/A00_231_PROTECTED_ORIGINAL_REFUND_WITHOUT_G10_AND_CASH_DEFERRED_DENIED_PASS/); console.log('A00_231_ORIGINAL_REFUND_DEFERRED_TX_DENIAL_PASS');").replaceAll('A00_231_','A00_'+target+'_'))+
  ");\n const runnerPath=create('finance-runner',runner);");
 writeFileSync(files[1],wrapper);
 const res=spawnSync(process.execPath,['scripts/'+wrapperName],{cwd:root,
  encoding:'utf8',timeout:118000,maxBuffer:18*1024*1024,
  env:{...process.env,NODE_ENV:'test',A00_V1_230_FINANCE_BUSINESS_QA:schema232?'NO':'YES',A00_V1_232_FINANCE_BUSINESS_QA:schema232?'YES':'NO',
    A00_V1_G11_NUMBERED_231_QA:schema232?'NO':'YES',A00_FINANCE_236_REAL_NEGATIVE_QA:'YES'}});
 const out=(res.stdout||'')+'\n'+(res.stderr||'');
 for(const line of out.split('\n').filter(x=>/_PASS|DEFERRED|Error|FAIL/.test(x)).slice(-30))
  console.log(line.slice(0,1900));
 assert.equal(res.status,0,'Full '+target+' original negative suite failed: '+out.slice(-14500));
 assert.ok(out.includes('A00_'+target+'_ORIGINAL_REFUND_DEFERRED_TX_DENIAL_PASS'));
 assert.ok(out.includes('A00_V1_'+target+'_FULL_AUTHENTICATED_FINANCE_SALVAGE_PASS'));
 assert.match(out,/AGENT6_CANONICAL_DISPOSABLE_DESTROYED/);
 console.log('A00_'+target+'_G16_PROTECTED_REFUND_COMMIT_FENCE_ACTUAL_PASS');
}catch(e){process.exitCode=1;console.error('A00_'+target+'_G16_DEFERRED_NEGATIVE_FAIL '+String(e).slice(0,15000))}
finally{for(const file of files)try{unlinkSync(file)}catch{}}
