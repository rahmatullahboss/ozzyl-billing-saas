/**
 * A3 source-owned actual authenticated order/collection and cash-shift flows
 * on isolated numbered 232 PostgreSQL 18, without extra sidecar SQL.
 * It adapts QA-only manifest/ledger expectations, not application behavior.
 */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';

assert.equal(process.env.NODE_ENV,'test');
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL','G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT','PGDATABASE'])
 assert.ok(!process.env[key],'Refusing external database: '+key);
const root=resolve(new URL('..',import.meta.url).pathname);
const original=readFileSync(join(root,'scripts/agent6-v1-230-auth-g16-full-returns-qa.mjs'),'utf8');
const once=(source,from,to)=>{
 assert.equal(source.split(from).length,2,'Original QA contract moved: '+from);
 return source.replace(from,to);
};
let adapted=original;
adapted=once(adapted,'scripts/agent6-entire-v1-migration-package.mjs','scripts/a00-g11-owner-232-review-package.mjs');
adapted=once(adapted,'assert.equal(manifest.forward.length,143);','assert.equal(manifest.forward.length,145);');
const begin=adapted.indexOf(" const original=readFileSync(join(root,'scripts/agent-a-sealed-sales-pg18-qa.ts'),'utf8');");
const end=adapted.indexOf('\n}catch(e){',begin);
assert.ok(begin>0&&end>begin,'Original disposable database fixture boundary changed');
const inject=String.raw`
  const probes=[
   {name:'order',file:'a00-g16-order-evidence-http-qa.ts',
    before:'assert.equal(proof.ledger,87);',
    after:'assert.equal(proof.ledger,232);',
    receipt:'A00_ORDER_EVIDENCE_5/5 PASS'},
   {name:'cash',file:'a00-g16-cash-http-qa.ts',
    before:'assert.equal(r.rows[0].ledger,87);',
    after:'assert.equal(r.rows[0].ledger,232);',
    receipt:'A00_CASH_HTTP_SUMMARY 6/6 PASS'}
  ];
  for(const probe of probes){
   const file=join(root,'scripts','.a3-232-'+probe.name+'-'+token+'.ts');
   const base=readFileSync(join(root,'scripts',probe.file),'utf8');
   assert.equal(base.split(probe.before).length,2,'Source-owned '+probe.name+' contract drift');
   assert.ok(!base.includes('sql/candidates/'),'A3 prohibits sidecar SQL in source-owned acceptance fixture');
   try{
    writeFileSync(file,base.replace(probe.before,probe.after),{flag:'wx'});
    const result=spawnSync(process.execPath,['--import','tsx','scripts/'+file.split('/').at(-1)],{
     cwd:root,
     env:{...process.env,NODE_ENV:'test',G16_QA_PORT:String(dbPort),A00_COMBINED_DISPOSABLE_QA:'YES'},
     encoding:'utf8',timeout:110000,maxBuffer:18*1024*1024
    });
    const output=String(result.stdout??'')+'\\n'+String(result.stderr??'');
    for(const line of output.split('\\n').filter(x=>/PASS|FAIL|Error|AssertionError/.test(x)).slice(-22)){
      console.log(line.slice(0,2000));
    }
    assert.equal(result.status,0,'A3 authentic '+probe.name+' HTTP failed: '+output.slice(-16000));
    assert.ok(output.includes(probe.receipt),'A3 authentic '+probe.name+' receipt missing: '+output.slice(-8000));
    console.log('A3_232_AUTHENTICATED_'+probe.name.toUpperCase()+'_SOURCE_PASS');
   }finally{
    try{unlinkSync(file)}catch{}
   }
  }
`.replaceAll('\\n','\\n');
adapted=adapted.slice(0,begin)+inject+adapted.slice(end);
const temp=join(root,'scripts','.a3-232-order-cash-runner-'+randomBytes(6).toString('hex')+'.mjs');
try{
 writeFileSync(temp,adapted,{flag:'wx'});
 const result=spawnSync(process.execPath,[temp],{
  cwd:root,env:{...process.env,NODE_ENV:'test',AGENT6_G16_232_FULL_RETURN_QA:'YES',AGENT6_G16_230_FULL_RETURN_QA:'YES'},
  encoding:'utf8',timeout:110000,maxBuffer:18*1024*1024
 });
 const output=String(result.stdout??'')+'\n'+String(result.stderr??'');
 for(const line of output.split('\n').filter(x=>/PASS|FAIL|Error|AssertionError/.test(x)).slice(-40)){
  console.log(line.slice(0,2200));
 }
 assert.equal(result.status,0,'A3 232 order/cash failed: '+output.slice(-22000));
 for(const marker of ['A3_232_AUTHENTICATED_ORDER_SOURCE_PASS','A3_232_AUTHENTICATED_CASH_SOURCE_PASS','AGENT6_G16_232_DISPOSABLE_CLEANUP PASS'])
  assert.ok(output.includes(marker),'A3 expected receipt missing: '+marker);
 console.log('A3_232_AUTHENTICATED_ORDER_AND_CASH_PASS');
}catch(e){process.exitCode=1;console.error('A3_232_ORDER_CASH_FAIL '+String(e).slice(0,24000))}
finally{try{unlinkSync(temp)}catch{}}
