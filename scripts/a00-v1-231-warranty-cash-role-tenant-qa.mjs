/** Source-owned original authenticated PG18 warranty-CASH role/tenant tests.
 * Strict disposable complete 231; no production SQL or live endpoints.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
assert.equal(process.env.A00_G16_231_CASH_ROLE_TENANT_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[key],'External SQL target refused: '+key);
const root=resolve(new URL('..',import.meta.url).pathname);
const tag=randomBytes(6).toString('hex');
const fixtureName='.a00-231-cashroles-'+tag+'.ts';
const wrapperName='.a00-231-cashroles-'+tag+'.mjs';
const files=[join(root,'scripts',fixtureName),join(root,'scripts',wrapperName)];
function once(s,a,b){assert.equal(s.split(a).length,2,'Original source drift: '+a.slice(0,100));return s.replace(a,b)}
const injection="    const beforeAuthDenied=await facts();\n    const wrongCashier=await send('/warranty/claims/'+claimId+'/exchange',\n      cashBody,cashierToken,randomUUID());\n    assert.equal(wrongCashier.statusCode,403,wrongCashier.body);\n    const foreignClaim=await app!.inject({method:'POST',\n      url:'/api/shops/'+foreignShop+'/warranty/claims/'+claimId+'/exchange',\n      remoteAddress:'10.209.1.20',headers:{\n        cookie:'ozzyl_session='+foreignToken,\n        'x-ozzyl-client':'1',\n        'idempotency-key':randomUUID()\n      },payload:cashBody});\n    assert.equal(foreignClaim.statusCode,404,foreignClaim.body);\n    assert.equal(foreignClaim.json().code,'G16_WARRANTY_CLAIM_NOT_FOUND');\n    assert.deepEqual(await facts(),beforeAuthDenied);\n    console.log('A00_231_WARRANTY_DOWNGRADE_CASHIER_403_FOREIGN_TENANT_DENIED_ZERO_EFFECT_PASS');\n";
const getInjection="    const preflightQuery=new URLSearchParams({\n      replacementSerialNumber:alternateReplacementGrns[1].serialNumber,\n      sourceLocationId:replacementLocation,coveragePolicy:'NEW_SALE_TERMS',\n      customerAgreedSubstituteOrUpgrade:'true'\n    }).toString();\n    const foreignPreview=await app!.inject({\n      method:'GET',url:'/api/shops/'+foreignShop+'/warranty/claims/'+claimId+\n        '/replacement-preflight?'+preflightQuery,\n      headers:{cookie:'ozzyl_session='+foreignToken,'x-ozzyl-client':'1'}\n    });\n    assert.equal(foreignPreview.statusCode,404,foreignPreview.body);\n    assert.equal(foreignPreview.json().code,'G16_WARRANTY_CLAIM_NOT_FOUND');\n    assert.deepEqual(await facts(),beforeAuthDenied);\n    console.log('A00_231_FOREIGN_TENANT_WARRANTY_PREFLIGHT_404_BEFORE_LOCATION_VALIDATION_PASS');\n";
const epochInjection="\n    // These calls use the unchanged ORIGINAL protected SQL command on a\n    // real paid-backed approved claim. Denial must precede any physical\n    // serial/COGS/Finance mutations, including the private original writer.\n    const beforeActorEpoch=await facts();\n    const originalPartialCommand='SELECT public.g16_apply_original_partial_return($1,$2,$3,$4,$5,$6,$7,$8::jsonb)';\n    await assert.rejects(scopedTx(shop,tx=>tx.query(originalPartialCommand,[\n      shop,serialInvoice,randomUUID(),owner,sessionHash,0,null,'[]'\n    ])),(e:any)=>e.code==='42501'&&e.message.includes('G16_PARTIAL_RETURN_EPOCH_CHANGED'));\n    await assert.rejects(scopedTx(shop,tx=>tx.query(originalPartialCommand,[\n      shop,serialInvoice,randomUUID(),cashier,sessionHash,1,null,'[]'\n    ])),(e:any)=>e.code==='42501');\n    assert.deepEqual(await facts(),beforeActorEpoch);\n    console.log('A00_231_ORIGINAL_PARTIAL_WRITER_STALE_EPOCH_AND_WRONG_ACTOR_42501_NO_EFFECT_PASS');\n";
const invalidShiftInjection="\n      const beforeWrongShift=await facts();\n      await assert.rejects(scopedTx(shop,tx=>composeG16FundedWarrantyNoCashTx(\n        tx,actor as any,sessionHash,{\n          ...cashInput,\n          requestKey:'A00-INVALID-ORIGINAL-038-SHIFT-'+randomUUID(),\n          cashPayout:{...cashInput.cashPayout,cashShiftId:randomUUID()}\n        })),(e:any)=>e.code==='23514'&&\n          e.message.includes('G16_FUNDED_CASH_SHIFT_OWNER_INVALID'));\n      assert.deepEqual(await facts(),beforeWrongShift);\n      console.log('A00_231_FUNDED_CASH_UNKNOWN_SHIFT_23514_ORIGINAL_ROLLBACK_PASS');\n";
const wrongBranchInjection="\n      // A QA-only foreign-branch OPEN shift with a real active CASHIER user.\n      // It passes shape, tenant, status and membership; only source-branch\n      // ownership must disallow taking an original payout from this drawer.\n      const wrongBranch=randomUUID();\n      await ownerDb.query(\n        \"INSERT INTO branches(shop_id,id,code,name,created_by) VALUES($1,$2,'ALTQA','Alternative QA branch',$3)\",\n        [shop,wrongBranch,owner]);\n      await ownerDb.query(\n        \"INSERT INTO branch_memberships(shop_id,branch_id,user_id,granted_by) VALUES($1,$2,$3,$4)\",\n        [shop,wrongBranch,cashier,owner]);\n      const secondDrawer=await send('/cash-shifts/open',{\n        openingFloatMinor:'1000',branchId:wrongBranch\n      },cashierToken,randomUUID());\n      assert.equal(secondDrawer.statusCode,201,secondDrawer.body);\n      const wrongBranchShift=secondDrawer.json().shiftId as string;\n      const verifiedWrongShift=(await ownerDb.query(\n        \"SELECT s.status,s.branch_id::text AS branch_id,m.role,m.active FROM cash_shifts s JOIN memberships m \"+\n        \"ON m.shop_id=s.shop_id AND m.user_id=s.cashier_user_id WHERE s.shop_id=$1 AND s.id=$2\",\n        [shop,wrongBranchShift])).rows[0];\n      assert.deepEqual(verifiedWrongShift,{status:'OPEN',branch_id:wrongBranch,role:'CASHIER',active:true});\n      const beforeWrongBranch=await facts();\n      await assert.rejects(scopedTx(shop,tx=>composeG16FundedWarrantyNoCashTx(\n        tx,actor as any,sessionHash,{\n          ...cashInput,requestKey:'A00-WRONG-BRANCH-DRAWER-'+randomUUID(),\n          cashPayout:{...cashInput.cashPayout,cashShiftId:wrongBranchShift}\n        })),(e:any)=>e.code==='23514'&&\n          e.message.includes('G16_FUNDED_CASH_SHIFT_OWNER_INVALID'));\n      assert.deepEqual(await facts(),beforeWrongBranch);\n      console.log('A00_231_FUNDED_CASH_OPEN_OTHER_BRANCH_SHIFT_23514_NO_EFFECT_PASS');\n";
const boundaryInjection="\n    // Genuine original SQL and caller session: corrupt scope or bearer hash,\n    // with an approved source invoice. Neither case may reach a refund writer.\n    const beforePrincipal=await facts();\n    await assert.rejects(scopedTx(shop,tx=>tx.query(originalPartialCommand,[\n      foreignShop,serialInvoice,randomUUID(),owner,sessionHash,1,null,'[]'\n    ])),(e:any)=>e.code==='42501'&&e.message.includes('G16_PARTIAL_RETURN_PRINCIPAL_DENIED'));\n    await assert.rejects(scopedTx(shop,tx=>tx.query(originalPartialCommand,[\n      shop,serialInvoice,randomUUID(),owner,'0'.repeat(64),1,null,'[]'\n    ])),(e:any)=>e.code==='42501');\n    assert.deepEqual(await facts(),beforePrincipal);\n    console.log('A00_231_ORIGINAL_PARTIAL_WRITER_FOREIGN_SCOPE_AND_FORGED_SESSION_42501_PASS');\n";
try{
 let source=readFileSync(join(root,'scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts'),'utf8');
 const marker="    const rejectedCashPost=await send('/warranty/claims/'+claimId+'/exchange',";
 source=once(source,marker,injection+getInjection+epochInjection+boundaryInjection+marker);
 source=once(source,'      const beforeCash=await facts();','      const beforeCash=await facts();'+invalidShiftInjection+wrongBranchInjection);
 writeFileSync(files[0],source);
 let wrapper=readFileSync(join(root,'scripts/a00-v1-230-finance-original-qa.mjs'),'utf8');
 const from="const source=readFileSync(join(root,'scripts/agent2-active-g16-exchange-boundary-pg18-qa.ts'),'utf8');";
 const to="const source=readFileSync(join(root,'scripts/"+fixtureName+"'),'utf8');";
 wrapper=once(wrapper," const warrantyPath=create('warranty',warranty);",
  " warranty=substitute(warranty,"+JSON.stringify(from)+","+JSON.stringify(to)+");\n const warrantyPath=create('warranty',warranty);");
 const markerCheck="assert.match(cash,/AUTHENTICATED_CHROMIUM_REAL_PG18_FUNDED_CASH_DOWNGRADE_COMMIT_PASS/);";
 const additional="assert.match(cash,/A00_231_WARRANTY_DOWNGRADE_CASHIER_403_FOREIGN_TENANT_DENIED_ZERO_EFFECT_PASS/); assert.match(cash,/A00_231_FOREIGN_TENANT_WARRANTY_PREFLIGHT_404_BEFORE_LOCATION_VALIDATION_PASS/); assert.match(cash,/A00_231_ORIGINAL_PARTIAL_WRITER_STALE_EPOCH_AND_WRONG_ACTOR_42501_NO_EFFECT_PASS/); assert.match(cash,/A00_231_ORIGINAL_PARTIAL_WRITER_FOREIGN_SCOPE_AND_FORGED_SESSION_42501_PASS/); assert.match(cash,/A00_231_FUNDED_CASH_UNKNOWN_SHIFT_23514_ORIGINAL_ROLLBACK_PASS/); assert.match(cash,/A00_231_FUNDED_CASH_OPEN_OTHER_BRANCH_SHIFT_23514_NO_EFFECT_PASS/);";
 wrapper=once(wrapper," const runnerPath=create('finance-runner',runner);",
  " runner=substitute(runner,"+JSON.stringify(markerCheck)+","+
  JSON.stringify(markerCheck+additional)+");\n const runnerPath=create('finance-runner',runner);");
 writeFileSync(files[1],wrapper);
 const res=spawnSync(process.execPath,['scripts/'+wrapperName],{
  cwd:root,encoding:'utf8',timeout:118000,maxBuffer:18*1024*1024,
  env:{...process.env,NODE_ENV:'test',A00_V1_230_FINANCE_BUSINESS_QA:'YES',
    A00_V1_G11_NUMBERED_231_QA:'YES',A00_FINANCE_236_REAL_NEGATIVE_QA:'YES'}});
 const output=(res.stdout||'')+'\n'+(res.stderr||'');
 for(const line of output.split('\n').filter(x=>/A00_|AGENT6_CANONICAL|Error|FAIL/.test(x)).slice(-30))
  console.log(line.slice(0,1700));
 assert.equal(res.status,0,'Original authorized 231 downgrade role QA failed: '+output.slice(-15000));
 assert.match(output,/A00_V1_231_FULL_AUTHENTICATED_FINANCE_SALVAGE_PASS/);
 assert.match(output,/AGENT6_CANONICAL_DISPOSABLE_DESTROYED/);
 console.log('A00_231_FUNDED_WARRANTY_CASH_ROLE_TENANT_BOUNDARY_PASS');
}catch(e){process.exitCode=1;console.error('A00_231_CASH_ROLE_TENANT_QA_FAIL '+String(e).slice(0,16000))}
finally{for(const file of files)try{unlinkSync(file)}catch{}}
