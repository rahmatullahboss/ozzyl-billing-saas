/**
 * Full 230-schema real Finance/stock/COGS acceptance reusing canonical 222
 * authenticated original test scenarios, never editing them or a live DB.
 *
 * The only adaptations are a disposable 230 migration stage and existing
 * fixture's expected migration ledger count. No writer/guard/assertion skipped.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';

const numbered232=process.env.A00_V1_232_FINANCE_BUSINESS_QA==='YES';
assert.ok(numbered232?process.env.A00_V1_230_FINANCE_BUSINESS_QA!=='YES':process.env.A00_V1_230_FINANCE_BUSINESS_QA==='YES',
 'Exactly one finance acceptance mode required');
const targetLedger=numbered232?232:process.env.A00_V1_G11_NUMBERED_231_QA==='YES'?231:230;
assert.ok(!(targetLedger>=231&&process.env.A00_V1_G11_READ_GRANT_QA==='YES'),
 '231 migration already contains the read boundary; no second ad-hoc GRANT');
assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL'])
 assert.ok(!process.env[key],'External database prohibited: '+key);
const root=resolve(new URL('..',import.meta.url).pathname);
const tag=randomBytes(7).toString('hex');
const files=[];
const original=(path)=>readFileSync(join(root,path),'utf8');
function substitute(source,needle,swap){
  assert.equal(source.split(needle).length,2,'Original fixture changed; review source: '+needle.slice(0,100));
  return source.replace(needle,swap);
}
function create(name,source){
 const path=join(root,'scripts','.a00-'+targetLedger+'-'+name+'-'+tag+'.mjs');
 writeFileSync(path,source);files.push(path);return 'scripts/'+path.split('/').at(-1);
}
try{
 let warranty=original('scripts/agent6-warranty-222-adapter.mjs');
 warranty=substitute(warranty, "process.env.A00_FINAL_NUMBERED_BUSINESS_QA==='YES'?222:87",
  "process.env.A00_FINAL_NUMBERED_BUSINESS_QA==='YES'?"+targetLedger+":87");
 const warrantyPath=create('warranty',warranty);
 let salvage=original('scripts/agent6-positive-salvage-222-qa.mjs');
 salvage=substitute(salvage,"assert.equal(proof.rows[0].ledger,222);",
  "assert.equal(proof.rows[0].ledger,"+targetLedger+");");
 const salvagePath=create('salvage',salvage);
 let runner=original('scripts/agent6-final-migrator-pg18-qa.mjs');
 runner=substitute(runner,"const financeSuccessor=mode==='business222'||mode==='rollback222';",
  "const financeSuccessor=mode==='business222'||mode==='rollback222'||mode==='business232';");
 const needle="const totalMigrationFiles=business232?232:populated232?232:populated231?231:financeSuccessor?222:221;";
 const alt="const totalMigrationFiles=populated232?232:populated231?231:financeSuccessor?222:221;";
 if(runner.includes(needle))
  runner=substitute(runner,needle,"const totalMigrationFiles=business232?232:populated232?232:populated231?231:financeSuccessor?"+targetLedger+":221;");
 else
  runner=substitute(runner,alt,"const totalMigrationFiles=populated232?232:populated231?231:financeSuccessor?"+targetLedger+":221;");
 runner=substitute(runner,
 "financeSuccessor?'scripts/agent6-finance-successor-222-package.mjs'",
 "financeSuccessor?'scripts/"+(targetLedger===232?'a00-g11-owner-232-review-package.mjs':targetLedger===231?'a00-g11-g16-231-review-package.mjs':'agent6-entire-v1-migration-package.mjs')+"'");
 runner=substitute(runner,
 "financeSuccessor?['scripts/agent6-warranty-222-adapter.mjs', 'cash']",
 "financeSuccessor?['"+warrantyPath+"', 'cash']");
 runner=substitute(runner,
 "financeSuccessor?['scripts/agent6-warranty-222-adapter.mjs', 'funded']",
 "financeSuccessor?['"+warrantyPath+"', 'funded']");
 runner=substitute(runner,"['scripts/agent6-positive-salvage-222-qa.mjs']",
 "['"+salvagePath+"']");
 if(process.env.A00_FINANCE_236_REAL_NEGATIVE_QA==='YES'){
  // The ORIGINAL authenticated Agent2 suite already creates a real approved
  // paid warranty claim, then attempts an unauthorized payout-less downgrade
  // via HTTP and a forged G10 refund via scoped app SQL before positive payout.
  // Require those genuine original receipts, not text-only guard inspection.
  runner=substitute(runner,
   "assert.match(cash,/AUTHENTICATED_CHROMIUM_REAL_PG18_FUNDED_CASH_DOWNGRADE_COMMIT_PASS/);",
   `assert.match(cash,/AUTHENTICATED_CHROMIUM_REAL_PG18_FUNDED_CASH_DOWNGRADE_COMMIT_PASS/);
    assert.match(cash,/AUTHENTICATED_PG18_CASH_DOWNGRADE_HTTP_422_NO_PAYOUT_PASS/);
    assert.match(cash,/PASS funded DOWNGRADE CASH payout 500 rejected BEFORE write; generic app denied forged G10 refund/);
    assert.match(cash,/AGENT3_CASH_DOWNGRADE_FORCE_ROLLBACK_PASS/);
    console.log('A00_V1_REAL_CLAIM_APPROVED_PAYOUTLESS_AND_APP_G10_FORGERY_DENIED_PASS');`);
 }
 if(process.env.A00_V1_G11_READ_GRANT_QA==='YES'){
  // Review-only candidate executes inside the self-owned disposable DB, never
  // against any user/production database; no registered SQL edited.
  runner=substitute(runner,
   "   const before=await dbQuery('SELECT filename,checksum FROM schema_migrations ORDER BY filename');",
   `   await dbQuery(readFileSync(join(root,'sql/review/a00_g11_g16_loyalty_trigger_read_boundary_UNNUMBERED.sql'),'utf8'));
   console.log('A00_QA_ONLY_G11_G16_COLUMN_READ_BOUNDARY_CANDIDATE_PASS');
   const before=await dbQuery('SELECT filename,checksum FROM schema_migrations ORDER BY filename');`);
 }
 const runnerPath=create('finance-runner',runner);
 const test=spawnSync(process.execPath,[runnerPath,numbered232?'business232':'business222'],{
  cwd:root,env:{...process.env,NODE_ENV:'test',AGENT6_MIGRATOR_DISPOSABLE_QA:'YES'},
  encoding:'utf8',timeout:110000,maxBuffer:15*1024*1024
 });
 const output=(test.stdout||'')+'\n'+(test.stderr||'');
 for(const line of output.split('\n').filter(x=>
  /_PASS|CANONICAL_DISPOSABLE_DESTROYED|FAIL|AssertionError|Error:/.test(x)).slice(-40))
  console.log(line.slice(0,1500));
 if(test.error||test.status!==0)throw Error('Full 230 finance business test failed: '+output.slice(-14000));
 for(const token of ['A00_NUMBERED_'+targetLedger+'_AUTHENTICATED_CASH_AND_ZERO_BACKED_PASS',
  'A00_NUMBERED_'+targetLedger+'_FULL_WARRANTY_6_OF_6_AND_LEDGER_PASS',
  'AGENT6_222_POSITIVE_PERSISTED_SALVAGE_PG18_PASS',
  'AGENT6_NUMBERED_'+targetLedger+'_COGS_RESTRICTED_APP_AND_MIGRATION_DENIAL_PASS',
  'AGENT6_CANONICAL_DISPOSABLE_DESTROYED']) assert.ok(output.includes(token),'Missing: '+token);
 assert.ok(output.includes('"ledgerEntries":'+targetLedger),'Missing migration ledger '+targetLedger);
 console.log('A00_V1_'+targetLedger+'_FULL_AUTHENTICATED_FINANCE_SALVAGE_PASS '+JSON.stringify({
  ledger:targetLedger,originalCashAndWarrantySuite:true,positivePersistedSalvage:true,
  restrictedRoles:true,first87Unchanged:true,fullNumberedNoReplay:true,
  fixtures:'exact source assertions, ledger-count adaptation only',
  productionSqlAuthorized:false,smsActivated:false}));
}catch(error){
 console.error('A00_V1_'+targetLedger+'_FINANCE_QA_FAILURE '+String(error).slice(0,15000));
 process.exitCode=1;
}finally{
 for(const path of files)try{unlinkSync(path)}catch{}
}
