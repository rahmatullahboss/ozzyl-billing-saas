import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';

// Disposable PostgreSQL 18 only, no published ports or production DB access.
// Minimal fixture for the actual existing SQL040 authority function, not a
// complete canonical migration-chain rehearsal.
const name='pos-com02-policy-qa-'+process.pid;
const docker=(args,input)=>execFileSync('docker',args,{input,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
const psql=sql=>docker(['exec','-i',name,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres'],sql);
const actor='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
const partner='33333333-3333-4333-8333-333333333333';
const key='commission_request_0001';
const escape=s=>"'"+s.replaceAll("'","''")+"'";
const role=sql=>'SET ROLE ozzyl_dealer_platform;\n'+sql;
const publish=(v,t,k,r,who=actor,token='qa-token')=>`SELECT public.dealer_publish_commission_policy_set('${who}',${escape(token)},${v},${t},${escape(k)},'QA policy publication',${escape(JSON.stringify(r))}::jsonb);`;
const read=t=>`SELECT version FROM public.dealer_read_commission_policy_set('${actor}','qa-token',${t});`;
const percent=(policyId,rateBps,scope={})=>({policyId,...scope,terms:{mode:'PERCENT',rateBps},rounding:'HALF_UP'});
const deny=(sql,regex)=>assert.throws(()=>psql(sql),e=>regex.test(String(e.stderr)));
let pass=0;
const check=(label,fn)=>{fn();pass++;console.log('PASS '+label)};
let started=false;
try{
 docker(['run','--rm','-d','--network','none','--name',name,'-e','POSTGRES_PASSWORD=local_disposable_qa_only','postgres:18']);started=true;
 let ready=false;
 for(let i=0;i<60;i++){try{docker(['exec',name,'pg_isready','-U','postgres']);ready=true;break}catch{await sleep(500)}}
 assert.ok(ready,'disposable PG not ready');
 const version=psql('SHOW server_version_num;');assert.ok(Number(version)>=180000&&Number(version)<190000);
 const authority=readFileSync('sql/040_dealer_control_plane.sql','utf8').match(/CREATE FUNCTION public\.dealer_lock_admin_authority\([\s\S]*?END \$fn\$;/)?.[0];
 assert.ok(authority,'canonical authority source missing');
 psql(`CREATE ROLE ozzyl_app NOLOGIN;CREATE ROLE ozzyl_dealer_platform NOLOGIN;CREATE ROLE qa_policy_owner NOLOGIN;
 CREATE TABLE public.users(id uuid PRIMARY KEY,email_verified_at timestamptz);
 CREATE TABLE public.sessions(user_id uuid,token_hash text,expires_at timestamptz);
 CREATE TABLE public.platform_admins(user_id uuid,enabled boolean);
 CREATE TABLE public.dealers(id uuid PRIMARY KEY);
 INSERT INTO public.users VALUES('${actor}',now()),('${other}',now());
 INSERT INTO public.sessions VALUES('${actor}','qa-token',now()+interval '1 hour'),('${other}','other-token',now()+interval '1 hour');
 INSERT INTO public.platform_admins VALUES('${actor}',true),('${other}',false);
 INSERT INTO public.dealers VALUES('${partner}');
 ${authority}
 REVOKE ALL ON FUNCTION public.dealer_lock_admin_authority(uuid,text) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION public.dealer_lock_admin_authority(uuid,text) TO qa_policy_owner;
 GRANT USAGE,CREATE ON SCHEMA public TO qa_policy_owner;
 GRANT REFERENCES ON public.users TO qa_policy_owner;
 GRANT SELECT ON public.dealers TO qa_policy_owner;
 SET ROLE qa_policy_owner;`);
 // Install as a non-superuser migration owner to exercise FORCE RLS.
 psql('SET ROLE qa_policy_owner;\n'+readFileSync('ops/dealer-candidates/com02-commission-policy-sets.candidate.sql','utf8'));
 const t=Date.now()+3600000;
 const first=[percent('global',5000),percent('custom',1250,{partnerId:partner})];
 check('ordinary app and PUBLIC denied; platform cannot read/write tables directly',()=>{
  assert.equal(psql("SELECT has_function_privilege('ozzyl_app','public.dealer_publish_commission_policy_set(uuid,text,bigint,bigint,text,text,jsonb)','EXECUTE');"),'f');
  assert.equal(psql("SELECT has_table_privilege('ozzyl_dealer_platform','public.dealer_commission_policy_sets','SELECT,INSERT,UPDATE,DELETE');"),'f');
  deny(role('SELECT * FROM public.dealer_commission_policy_sets;'),/permission denied/);
  deny(role("DELETE FROM public.dealer_commission_policy_sets;"),/permission denied/);
 });
 check('invalid session and disabled platform admin rejected',()=>{
  deny(role(publish(0,t,key,first,actor,'bad-token')),/COMMISSION_ADMIN_REQUIRED/);
  deny(role(publish(0,t,key,first,other,'other-token')),/COMMISSION_ADMIN_REQUIRED/);
  deny(role(`SELECT * FROM public.dealer_read_commission_policy_set('${other}','other-token',${t});`),/COMMISSION_ADMIN_REQUIRED/);
 });
 check('publish first version and exact retry',()=>{
  assert.equal(psql(role(publish(0,t,key,first))),'1');
  assert.equal(psql(role(publish(0,t,key,first))),'1');
  assert.equal(psql(role(read(t-1))),'');
  assert.equal(psql(role(read(t))),'1');
 });
 check('changed retry and stale CAS rejected',()=>{
  deny(role(publish(0,t,key,[percent('global',0)])),/COMMISSION_REQUEST_CONFLICT/);
  deny(role(publish(0,t+1000,'commission_request_0002',first)),/COMMISSION_VERSION_CONFLICT/);
 });
 check('invalid or retroactive policy rejected',()=>{
  const k='commission_request_invalid';
  deny(role(publish(1,t-1,k,first)),/RETROACTIVE/);
  deny(role(publish(1,t+1000,k,[percent('bad',10001)])),/INVALID_COMMISSION_RATE/);
  deny(role(publish(1,t+1000,k,[percent('bad',12.5)])),/INVALID_COMMISSION_RATE/);
  deny(role(publish(1,t+1000,k,[percent('bad',0,{partnerId:other})])),/UNKNOWN_COMMISSION_PARTNER/);
  deny(role(publish(1,t+1000,k,[percent('a',100),percent('b',200)])),/DUPLICATE_COMMISSION_RULE/);
  deny(role(publish(1,t+1000,k,[percent('a',100,{groupId:'group'}),percent('b',200,{planId:'business'})])),/AMBIGUOUS_COMMISSION_POLICY/);
 });
 check('version two preserves prior version and exact rule history',()=>{
  const second=[percent('global',0),{policyId:'custom',partnerId:partner,terms:{mode:'FIXED',fixedMinor:'10000'},rounding:'FLOOR'}];
  assert.equal(psql(role(publish(1,t+1000,'commission_request_0002',second))),'2');
  assert.equal(psql(role(read(t+999))),'1');
  assert.equal(psql(role(read(t+1000))),'2');
  const history=psql(role(`SELECT rules->0->'terms'->>'rateBps' FROM public.dealer_read_commission_policy_set('${actor}','qa-token',${t});`));
  assert.equal(history,'5000');
 });
 check('empty explicit policy set preserves historical versions; no implicit default',()=>{
  assert.equal(psql(role(publish(2,t+2000,'commission_request_0003',[]))),'3');
  assert.equal(psql(role(`SELECT jsonb_array_length(rules) FROM public.dealer_read_commission_policy_set('${actor}','qa-token',${t+2000});`)),'0');
  assert.equal(psql(role(read(t))),'1');
  assert.equal(psql('SELECT count(*) FROM public.dealer_commission_policy_sets;'),'3');
 });
 console.log('COM02_CANDIDATE_PG18 '+pass+'/7 PASS (synthetic authority fixture only)');
}finally{if(started)docker(['rm','-f',name]);}
