/** PG234 engineering diagnostic for the four original G11 gated suites.
 * Separate from the immutable independent runner; never certifies admission.
 * Only the attested local CI child may launch a fresh owned PG18 container.
 */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,copyFileSync,symlinkSync,realpathSync,rmSync,lstatSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {hostname} from 'node:os';
import pg from 'pg';
import {loadCP88ReviewPlan} from './cp88-review232-plan.mjs';
const root=resolve(new URL('..',import.meta.url).pathname);
assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.OZZYL_LOCAL_CI,'1');
assert.equal(process.env.OZZYL_LOCAL_CI_HOST,'pcare');
assert.equal(hostname(),'pcare');assert.equal(process.platform,'linux');
assert.match(process.env.OZZYL_LOCAL_CI_RUN_ID??'',/^\d{4}-\d{2}-\d{2}T[0-9-]+Z-\d+$/);
assert.ok(!process.env.CI&&!process.env.CODESPACES&&!process.env.GITHUB_ACTIONS);
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','PGHOST','PGPORT','PGDATABASE','G16_DATABASE_URL','COMMERCE_CAPABILITY_DATABASE_URL'])
 assert.ok(!process.env[k],'External DB target prohibited: '+k);
function run(bin,args,{cwd=root,env=process.env,timeout=120000}={}){
 const r=spawnSync(bin,args,{cwd,env,encoding:'utf8',timeout,maxBuffer:20*1024*1024});
 if(r.status!==0||r.error)throw Error('QA_COMMAND_FAILURE '+bin+' '+args[0]+' exit='+r.status+' '+String(r.stdout??'').slice(-12000)+' '+String(r.stderr??r.error??'').slice(-4000));
 return r.stdout.trim();
}
const git=args=>run('git',args);
assert.equal(git(['rev-parse','--show-toplevel']),root);
assert.match(git(['remote','get-url','origin']).replace(/\.git$/i,''),/github\.com[:/]rahmatullahboss\/ozzyl-billing-saas$/i);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
// Hash the actual test/implementation inputs, including untracked source files;
// intentionally not a clean-SHA claim. No secret/config bytes are printed.
function fingerprint(){
 const files=[...new Set(git(['ls-files','-z','--cached','--others','--exclude-standard','--','src','shared','sql','tests','scripts','package.json','package-lock.json','tsconfig.json']).split('\0').filter(Boolean))].sort();
 const digest=createHash('sha256');
 for(const file of files){
   const path=join(root,file),stat=lstatSync(path);
   assert.ok(stat.isFile()&&!stat.isSymbolicLink(),'Unsupported test source: '+file);
   digest.update(file+'\0'+sha(readFileSync(path))+'\n');
 }
 return {sha256:digest.digest('hex'),files:files.length,head:git(['rev-parse','HEAD'])};
}
const before=fingerprint();
const plan=loadCP88ReviewPlan(234);
const temp=mkdtempSync('/tmp/ozzyl-agent6-g11-engineering-');
const stage=join(temp,'stage'),runtime=join(temp,'runtime');
const container='ozzyl-agent09l-pg18-engineering-'+randomBytes(6).toString('hex');
const label='a00-g11-pg234-engineering';
const primary='ozzyl_09l_realhttp_qa',ledger='ozzyl_agent09l_ledgerqa';
let started=false;
const docker=args=>run('docker',args,{timeout:30000});
function own(){
 const info=JSON.parse(docker(['inspect',container]))[0];
 assert.equal(info.Config.Labels['ozzyl.qa'],label);
 assert.equal(info.Config.Image,'postgres:18-alpine');
 return info;
}
async function connect(url){
 for(let i=0;i<80;i++){
   const c=new pg.Client({connectionString:url,connectionTimeoutMillis:900});
   try{
     await c.connect();
     const ver=Number((await c.query('SHOW server_version_num')).rows[0].server_version_num);
     assert.ok(ver>=180000&&ver<190000);
     return c;
   }catch(e){await c.end().catch(()=>{});if(i===79)throw e;await new Promise(ok=>setTimeout(ok,125));}
 }
 throw Error('Disposable PG18 unavailable');
}
const suites=[
 ['tests/g11-loyalty-pg18.test.ts',{},14],
 ['tests/g11-loyalty-pg18-finance.test.ts',{},6],
 ['tests/g11-coupon-eligibility-pg18.test.ts',{G11_SCOPE_PG18_QA:'YES'},9],
 ['tests/g11-loyalty-owner-dashboard-pg18.test.ts',{G11_DASHBOARD_PG18_QA:'YES'},3]
];
try{
 mkdirSync(stage);
 run(process.execPath,['scripts/a00-g11-owner-232-review-package.mjs','--stage='+stage]);
 assert.deepEqual(JSON.parse(readFileSync(join(stage,'ordered-manifest.json'),'utf8')),plan.packet);
 assert.equal(plan.packet.productionSqlAuthorized,false);
 assert.equal(plan.packet.decision,'ADMISSION_HOLD');
 const src=join(runtime,'src'),sql=join(runtime,'sql');
 mkdirSync(src,{recursive:true});mkdirSync(sql);
 writeFileSync(join(runtime,'package.json'),JSON.stringify({type:'module'}));
 symlinkSync(realpathSync(join(root,'node_modules')),join(runtime,'node_modules'),'dir');
 for(const name of ['migrate.ts','config.ts'])copyFileSync(join(root,'src',name),join(src,name));
 for(const [i,name] of plan.files.entries()){
   const addition=plan.additions.find(x=>x.filename===name);
   const file=addition?join(root,addition.source):join(stage,'sql',name);
   assert.equal(sha(readFileSync(file)),plan.checksums[i],name);
   copyFileSync(file,join(sql,name));
 }
 const re=/export const MIGRATION_FILES=\[[\s\S]*?\] as const;/;
 assert.equal((plan.sourceManifest.match(re)||[]).length,1);
 writeFileSync(join(src,'migration-manifest.ts'),plan.sourceManifest.replace(re,'export const MIGRATION_FILES='+JSON.stringify(plan.files,null,1)+' as const;'));
 docker(['run','-d','--rm','--pull=never','--name',container,'--label','ozzyl.qa='+label,
   '--publish','127.0.0.1::5432','--tmpfs','/var/lib/postgresql:rw,size=1536m',
   '-e','POSTGRES_USER=ozzyl_owner','-e','POSTGRES_DB='+primary,
   '-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:18-alpine']);
 started=true;
 const info=own(),binding=info.NetworkSettings.Ports['5432/tcp'];
 assert.equal(info.State.Running,true);assert.equal(binding.length,1);assert.equal(binding[0].HostIp,'127.0.0.1');
 const port=Number(binding[0].HostPort);assert.ok(port>0&&port!==55492);
 const dbUrl='postgresql://ozzyl_owner@127.0.0.1:'+port+'/'+primary,pgUrl='postgresql://ozzyl_owner@127.0.0.1:'+port+'/postgres';
 let c=await connect(dbUrl);await c.end();
 const env={...process.env,NODE_ENV:'test',DATABASE_URL:dbUrl,DATABASE_OWNER_URL:dbUrl};
 for(let i=0;i<2;i++){
   const output=run(process.execPath,['--import','tsx','src/migrate.ts'],{cwd:runtime,env});
   const result=output.split('\n').flatMap(x=>{try{return [JSON.parse(x)];}catch{return [];}}).find(x=>x.status==='MIGRATION_PASS');
   assert.equal(result?.ledgerEntries,234);assert.equal(result?.applied,i===0?234:0);
 }
 c=await connect(dbUrl);
 try{
   const rows=(await c.query('SELECT filename,checksum FROM schema_migrations')).rows;
   assert.equal(rows.length,234);
   const installed=new Map(rows.map(x=>[x.filename,x.checksum]));
   for(const [i,name] of plan.files.entries())assert.equal(installed.get(name),plan.checksums[i],name);
   await c.query(readFileSync(join(root,'tests/fixtures/g11-loyalty-pg18-qa.sql'),'utf8'));
   await c.query('INSERT INTO invoice_sequences(shop_id,last_number) SELECT shop_id,MAX(invoice_no) FROM invoices GROUP BY shop_id ON CONFLICT(shop_id) DO UPDATE SET last_number=GREATEST(invoice_sequences.last_number,EXCLUDED.last_number)');
   assert.equal((await c.query("SELECT count(*)::int AS n FROM memberships WHERE role='OWNER' AND active")).rows[0].n,2);
 }finally{await c.end();}
 c=await connect(pgUrl);
 try{await c.query('CREATE DATABASE "'+ledger+'" TEMPLATE "'+primary+'"');}finally{await c.end();}
 const results=[];
 for(const [file,flags,min] of suites){
   const out=run(process.execPath,['--import','tsx','--test',file],{env:{...process.env,NODE_ENV:'test',G11_LOYALTY_PG18_QA_CONTAINER:container,G11_LOYALTY_PG18_QA_DATABASE:ledger,AGENT5_G11_QA_PG_PORT:String(port),...flags}});
   const n=k=>Number((new RegExp('^# '+k+' (\\d+)$','m').exec(out)||[])[1]??-1);
   const result={file,pass:n('pass'),fail:n('fail'),skipped:n('skipped')};
   assert.ok(result.pass>=min&&result.fail===0&&result.skipped===0,JSON.stringify(result)+' '+out.slice(-6000));
   console.log('G11_PG234_ENGINEERING_TEST_PASS '+JSON.stringify(result));results.push(result);
 }
 assert.deepEqual(fingerprint(),before,'Test inputs changed during execution');
 console.log('G11_PG234_ENGINEERING_PASS '+JSON.stringify({source:before,schemaLedger:234,originalSuites:4,tests:results.reduce((n,x)=>n+x.pass,0),skipped:0,productionSqlAuthorized:false,independentCertification:false}));
}finally{
 try{if(started){own();docker(['rm','-f','-v',container]);console.log('G11_PG234_ENGINEERING_CLEANUP_PASS');}}
 finally{rmSync(temp,{recursive:true,force:true});}
}
