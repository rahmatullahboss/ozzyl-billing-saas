/**
 * A00 final-SHA regression segments. Uses the independently reviewed Agent01
 * task-owned disposable PG18 runner; runs sequentially under a shared local
 * flock and writes to a distinct coordinator evidence directory.
 *
 * node scripts/verify-a00-039-final-matrix.mjs native 1 5
 * node scripts/verify-a00-039-final-matrix.mjs browser 1 3
 */
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {readdirSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const [kind,firstRaw,lastRaw]=process.argv.slice(2);
assert.ok(kind==='native'||kind==='browser','valid kind required');
const names=readdirSync(kind==='native'?'tests':'browser-tests')
 .filter(s=>s.endsWith(kind==='native'?'.test.ts':'.spec.ts')).sort();
const max=Math.ceil(names.length/2),first=Number(firstRaw),last=Number(lastRaw);
assert.ok(Number.isInteger(first)&&Number.isInteger(last)&&first>0&&last>=first&&last<=max&&last-first<=6,'bounded batch range required');
const sha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const branch=execFileSync('git',['branch','--show-current'],{encoding:'utf8'}).trim();
assert.equal(branch,'integration/pos-039-domain-parity-20261110','must run exact A00 parity branch');
const evidence='/data/pos/a00-039-final-qa-'+sha.slice(0,12);
mkdirSync(evidence,{recursive:true});
const entries=[];
let failed=0,passed=0,skipped=0,total=0;
for(let i=first;i<=last;i++){
 const env={...process.env,OZZYL_A01_KIND:kind,OZZYL_A01_START:String(i),OZZYL_A01_END:String(i),
   OZZYL_QA_EVIDENCE_DIR:evidence};
 const result=spawnSync('flock',['-w','40','/data/pos/.pos-next-pg18-heavy-qa.lock',
   'node','--import','tsx','scripts/verify-agent01-039-matrix.mjs'],{
   cwd:process.cwd(),env,encoding:'utf8',timeout:115000,maxBuffer:32*1024*1024
 });
 const body=(result.stdout??'')+'\n'+(result.stderr??'');
 const log=join(evidence,kind+'-batch-'+String(i).padStart(2,'0')+'.log');
 writeFileSync(log,body);
 const match=body.match(new RegExp('\\{[^\\n]*"gate":"'+(kind==='native'?'NATIVE':'BROWSER')+'"[^\\n]*\\}'));
 let data=null;try{if(match)data=JSON.parse(match[0]);}catch{}
 const item={batch:i,files:names.slice((i-1)*2,i*2),exitCode:result.status,
   error:result.error?.message??null,summary:data,log};
 if(data){
   passed+=kind==='native'?data.pass:data.casesPassed;
   skipped+=kind==='native'?data.skipped:data.casesSkipped;
   total+=kind==='native'?data.tests:data.casesPassed+data.casesSkipped;
 }
 if(result.error||result.status!==0||!data||data.status!=='PASS')failed++;
 entries.push(item);
 console.log(JSON.stringify({batch:i,status:failed&&item.exitCode!==0?'FAIL':'DONE',
   exitCode:result.status,summary:data,log}));
 if(failed)break;
}
const aggregate={sha,branch,kind,first,last,discovered:names.length,expectedBatches:max,
 testedBatches:entries.length,passed,failed,skipped,total,entries};
const file=join(evidence,'a00-'+kind+'-'+first+'-'+last+'.json');
writeFileSync(file,JSON.stringify(aggregate,null,2));
console.log(JSON.stringify({status:failed?'A00_SEGMENT_FAIL':'A00_SEGMENT_PASS',sha,kind,
 first,last,batches:entries.length,passed,failed,skipped,total,summaryFile:file}));
if(failed)process.exitCode=1;
