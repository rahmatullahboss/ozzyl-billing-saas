/**
 * A00: Original authenticated supplier return, AP/cash and verified GRN
 * carrying cost on the exact 232-file PostgreSQL 18 staging catalog.
 * No production, cloud CI, external database or SQL sidecar modifications.
 */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';

assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 assert.ok(!process.env[key],'Refusing external database target '+key);
const root=resolve(new URL('..',import.meta.url).pathname);
let original=readFileSync(join(root,'scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs'),'utf8');
function once(source,from,to){
 assert.equal(source.split(from).length,2,'Original source fixture anchor drift '+from);
 return source.replace(from,to);
}
original=once(original,'scripts/agent6-entire-v1-migration-package.mjs','scripts/a00-g11-owner-232-review-package.mjs');
original=once(original,'assert.equal(manifest.forward.length,143);','assert.equal(manifest.forward.length,145);');
const begin=original.indexOf(" const original=readFileSync(join(root,'scripts/agent-a-sealed-sales-pg18-qa.ts'),'utf8');");
const end=original.indexOf('\n}catch(e){',begin);
assert.ok(begin>0&&end>begin,'Original PG18 staging source moved');
const injection=String.raw`
 const name='.a00-232-supplier-finance-'+token+'.ts';
 const file=join(root,'scripts',name);
 const base=readFileSync(join(root,'scripts/agent-c-g16-supplier-cash-http-qa.ts'),'utf8');
 assert.ok(!base.includes('TEST-SIDECAR-SQL'));
 const originalText='assert.equal(proof.ledger,87);';
 assert.equal(base.split(originalText).length,2,'Original supplier HTTP fixture ledger changed');
 try{
  writeFileSync(file,base.replace(originalText,'assert.equal(proof.ledger,232);'),{flag:'wx'});
  const supplier=spawnSync(process.execPath,['--import','tsx','scripts/'+name],{
   cwd:root,encoding:'utf8',maxBuffer:18*1024*1024,timeout:110000,
   env:{...process.env,NODE_ENV:'test',G16_QA_PORT:String(dbPort),
    A00_COMBINED_DISPOSABLE_QA:'YES',A00_FINAL_COMBINED_QA:'YES',
    AGENT_C_SUPPLIER_RETURN_WAC_QA:'YES',
    A00_SUPPLIER_IMPORTED_PO_PROVENANCE_QA:'YES'}
  });
  const output=String(supplier.stdout??'')+'\\n'+String(supplier.stderr??'');
  for(const line of output.split('\\n').filter(x=>/PASS|FAIL|Error|AssertionError/.test(x)).slice(-35))
   console.log(line.slice(0,1800));
  assert.equal(supplier.status,0,'Original supplier cash HTTP or GRN import cost proof failed: '+output.slice(-18000));
  assert.ok(output.includes('AGENT_C_SUPPLIER_SETTLEMENT_HTTP 5/5 PASS'));
  assert.match(output,/A00_SUPPLIER_RETURN_CORRUPT_ORIGINAL_PO_FINANCE_UNKNOWN_PASS/);
   if(process.env.A00_SUPPLIER_COGS_SIDECAR_QA==='YES'){
    assert.match(output,/A00_ORIGINAL_SUPPLIER_FINANCE_IMPORTED_COGS_SIDECAR_UNKNOWN_PASS/);
    assert.match(output,/A00_ORIGINAL_SUPPLIER_IMPORTED_PURCHASE_COST_CLASS_UNKNOWN_PASS/);
    assert.match(output,/A00_ORIGINAL_SUPPLIER_IMPORTED_PURCHASE_ASSET_DELTA_UNKNOWN_PASS/);
    console.log('A00_232_SUPPLIER_IMPORTED_PURCHASE_COGS_EVENT_FINANCE_PARITY_PASS');
   }
  console.log('A00_232_ORIGINAL_SUPPLIER_GRN_PO_PROVENANCE_AUTHENTICATED_PASS');
 }finally{
  try{unlinkSync(file)}catch{}
 }
`;
const adapted=original.slice(0,begin)+injection+original.slice(end);
const temp=join(root,'scripts','.a00-232-supplier-wrapper-'+randomBytes(6).toString('hex')+'.mjs');
try{
 writeFileSync(temp,adapted,{flag:'wx'});
 const result=spawnSync(process.execPath,[temp],{
  cwd:root,encoding:'utf8',maxBuffer:18*1024*1024,timeout:110000,
  env:{...process.env,NODE_ENV:'test',AGENT6_G16_232_FULL_RETURN_QA:'YES'}
 });
 const output=String(result.stdout??'')+'\n'+String(result.stderr??'');
 for(const line of output.split('\n').filter(x=>/PASS|FAIL|Error|AssertionError/.test(x)).slice(-40))
  console.log(line.slice(0,1800));
 assert.equal(result.status,0,'Original supplier package failed '+output.slice(-20000));
 assert.match(output,/A00_232_ORIGINAL_SUPPLIER_GRN_PO_PROVENANCE_AUTHENTICATED_PASS/);
 assert.match(output,/AGENT6_G16_232_DISPOSABLE_CLEANUP PASS/);
 console.log('A00_232_SUPPLIER_COST_ORIGINAL_PG18_PASS');
}catch(e){console.error('A00_232_SUPPLIER_COST_ORIGINAL_PG18_FAIL '+String(e).slice(0,22000));process.exitCode=1}
finally{try{unlinkSync(temp)}catch{}}
