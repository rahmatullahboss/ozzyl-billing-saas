/**
 * Actual persisted salvage + COGS proof on numbered 222 disposable PostgreSQL18.
 * Reuses existing authenticated sealed-sale/return fixture WITHOUT modifying it.
 */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
assert.equal(process.env.AGENT6_POSITIVE_SALVAGE_QA,'YES');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
assert.match(process.env.G16_QA_PORT??'',/^55[0-9]{3}$/);
for(const name of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE']){
 assert.ok(!process.env[name],'External DB credential not allowed: '+name);
}
const original=readFileSync(join(root,'scripts/agent-a-sealed-sales-pg18-qa.ts'),'utf8');
const expectation="assert.equal(proof.rows[0].ledger,87);";
assert.equal(original.split(expectation).length,2,'Existing QA ledger anchor drift');
const sourceAnchor="   const ready=await get(nonstock+'?serialNumber='+encodeURIComponent(unit.serial_number));";
assert.equal(original.split(sourceAnchor).length,2,'Existing positive physical salvage anchor drift');
const inserted=[
"   // Genuine original return+serial movement only, never direct fabricated COGS.",
"   const {loadPhysicalCogsEvidence}=await import('../src/retail/cogs-physical-evidence-audit.js');",
"   const finalCogs=await scope(app,tx=>loadPhysicalCogsEvidence(tx,shop,product,100));",
"   const winningMovementId=restoredReply.json().stockMovementId;",
"   assert.ok(winningMovementId,'Original successful salvage response must identify its stock movement');",
"   const salvage=finalCogs.events.find((e:any)=>e.movementId===winningMovementId);",
"   assert.equal(salvage?.status,'INSPECTED_RETURN_COST_VERIFIED',JSON.stringify(salvage));",
"   assert.equal(salvage?.verifiedPhysicalCostMinor,'100');",
"   assert.equal(salvage?.inventoryAssetDeltaVerified,true);",
"   assert.equal(salvage?.providerSettlementIncluded,false);",
"   assert.equal(salvage?.netProfitMinor,null);",
"   console.log('AGENT6_222_ACTUAL_SALVAGE_COGS_PROVENANCE_PASS');",
].join('\n')+'\n';
const passAnchor="const pass=async(label:string,fn:()=>Promise<void>)=>{await fn();console.log('AGENT_A_SEALED_PASS',++passed,label);};";
const passOnly="const pass=async(label:string,fn:()=>Promise<void>)=>{"+
 "if(!['new group metadata FORCE RLS, app no DML, definer restricted',"+
 "'authentic sealed carton, four boxes, and loose GRN',"+
 "'tracked same-line mixed whole packs and remaining reservation cancellation'].includes(label))return;"+
 "await fn();console.log('AGENT_A_SEALED_PASS',++passed,label);};";
assert.equal(original.split(passAnchor).length,2,'Existing named pass runner drift');
const program=original.replace(expectation,"assert.equal(proof.rows[0].ledger,222);")
 .replace(passAnchor,passOnly)
 .replace(sourceAnchor,inserted+sourceAnchor);
const dest=join(root,'scripts/.agent6-positive-salvage-'+randomBytes(7).toString('hex')+'.ts');
try{
 writeFileSync(dest,program);
 const p=spawnSync(process.execPath,['--import','tsx',dest],{
  cwd:root,env:{...process.env,NODE_ENV:'test'},encoding:'utf8',timeout:108000,maxBuffer:12*1024*1024
 });
 const output=(p.stdout??'')+'\n'+(p.stderr??'');
 for(const line of output.split('\n').filter(x=>/AGENT6_|AGENT_A_.*PASS|not ok|AssertionError|Error:/.test(x)).slice(-55))
  console.log(line.slice(0,900));
 if(p.error||p.status!==0)throw Error('Positive persisted COGS fixture failed: '+output.slice(-8000));
 assert.match(output,/AGENT6_222_ACTUAL_SALVAGE_COGS_PROVENANCE_PASS/);
 assert.match(output,/AGENT_A_TRACKED_NONSTOCK_RESTORE_PASS/);
 console.log('AGENT6_222_POSITIVE_SALVAGE_WRAPPER_PASS');
}finally{
 try{unlinkSync(dest)}catch{}
}
