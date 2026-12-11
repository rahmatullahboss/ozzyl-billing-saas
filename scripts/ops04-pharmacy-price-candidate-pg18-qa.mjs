import './require-local-qa-host.mjs';
import {execFileSync} from 'node:child_process';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import pg from 'pg';
import {previewCsvAgainstCatalog,publishApprovedCsvCandidate} from '../src/pharmacy/price-refresh-publication.mjs';
const name='ozzyl-price-qa-'+randomUUID().slice(0,12);
const password=randomBytes(24).toString('hex');
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
const clients=[];
let started=false,passed=0;
const pass=label=>{passed++;console.log('PASS '+label)};
const header='source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor';
const csv=(...rows)=>Buffer.from(header+'\n'+rows.join('\n')+'\n');
const row=(id,price,pack='10 tablets')=>'HMS,'+id+',Example,Generic,500 mg,Tablet,Company,'+pack+','+price;
try{
 run('run','-d','--pull=never','--name',name,'-e','POSTGRES_PASSWORD='+password,'-e','POSTGRES_DB=price_qa','-p','127.0.0.1::5432','postgres:18');started=true;
 const portText=run('port',name,'5432/tcp');
 const port=Number(portText.match(/^127\.0\.0\.1:(\d+)$/)?.[1]);
 assert.ok(port);
 const config={host:'127.0.0.1',port,database:'price_qa',user:'postgres',password,connectionTimeoutMillis:2000};
 let db;
 for(let i=0;i<60;i++){
  const c=new pg.Client(config);try{await c.connect();db=c;clients.push(c);break;}catch{await c.end().catch(()=>{});await new Promise(r=>setTimeout(r,500));}
 }
 assert.ok(db,'disposable PG18 startup');
 const version=(await db.query('SHOW server_version_num')).rows[0].server_version_num;
 assert.ok(Number(version)>=180000&&Number(version)<190000);
 await db.query('CREATE ROLE ozzyl_app NOLOGIN');
 for(const file of ['UNNUMBERED-medicine-reference-catalog-candidate.sql','UNNUMBERED-medicine-price-history-candidate.sql']){
  await db.query(await readFile(new URL('../docs/pharmacy/sql/'+file,import.meta.url),'utf8'));
 }
 await db.query(`INSERT INTO medicine_reference_catalog(source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor,source_verified)
 VALUES ('HMS','101','Example','Generic','500 mg','Tablet','Company','10 tablets',1000,true),('HMS','102','Example','Generic','500 mg','Tablet','Company','10 tablets',NULL,false)`);
 const read=async()=> (await db.query('SELECT source_key,mrp_minor::text AS price,source_verified FROM medicine_reference_catalog ORDER BY source_key')).rows;
 const initial=await read();
 const bytes=csv(row('101','1200'),row('102','800'));
 const preview=await previewCsvAgainstCatalog(db,bytes);
 assert.equal(preview.counts.PRICE_CHANGED,1);assert.equal(preview.counts.NEW_REFERENCE_PRICE,1);
 assert.deepEqual(await read(),initial);pass('read-only preview / missing original MRP');
 const approval={publicationId:randomUUID(),inputSha:preview.input_sha256,previewSha:preview.preview_digest,expectedCount:2,evidenceReference:'QA source invoice 01',operatorReference:'QA operator'};
 const result=await publishApprovedCsvCandidate(db,bytes,approval);
 assert.equal(result.changedCount,2);assert.equal(result.replayed,false);
 assert.deepEqual(await read(),[{source_key:'101',price:'1200',source_verified:true},{source_key:'102',price:'800',source_verified:false}]);
 const history=await db.query('SELECT previous_mrp_minor::text AS old,new_mrp_minor::text AS new FROM medicine_reference_price_revisions ORDER BY new_mrp_minor');
 assert.deepEqual(history.rows,[{old:null,new:'800'},{old:'1000',new:'1200'}]);pass('atomic publication and original history / verification preserved');
 assert.equal((await publishApprovedCsvCandidate(db,bytes,approval)).replayed,true);
 await assert.rejects(publishApprovedCsvCandidate(db,bytes,{...approval,operatorReference:'QA other operator'}),/PUBLICATION_KEY_CONFLICT/);
 pass('idempotent replay and conflicting approval denied');
 const staleBytes=csv(row('101','1300'),row('102','900'));
 const stale=await previewCsvAgainstCatalog(db,staleBytes);
 const newerBytes=csv(row('101','1400'));
 const newer=await previewCsvAgainstCatalog(db,newerBytes);
 await publishApprovedCsvCandidate(db,newerBytes,{...approval,publicationId:randomUUID(),inputSha:newer.input_sha256,previewSha:newer.preview_digest,expectedCount:1});
 const baseline=await read();
 await assert.rejects(publishApprovedCsvCandidate(db,staleBytes,{...approval,publicationId:randomUUID(),inputSha:stale.input_sha256,previewSha:stale.preview_digest}),/STALE_OR_BLOCKED/);
 assert.deepEqual(await read(),baseline);pass('stale multi-row approval rolls back without partial writes');
 const drift=await previewCsvAgainstCatalog(db,csv(row('101','1500','20 tablets'),row('999','500')));
 assert.equal(drift.publishable,false);assert.equal(drift.counts.IDENTITY_CHANGED,1);assert.equal(drift.counts.UNKNOWN_REFERENCE,1);
 pass('pack/identity drift and unknown reference blocked');
 await db.query('SET ROLE ozzyl_app');
 try{
  for(const sql of ['UPDATE medicine_reference_catalog SET mrp_minor=1','SELECT * FROM medicine_reference_price_revisions','DELETE FROM medicine_reference_price_publications']){
   await assert.rejects(db.query(sql),e=>e.code==='42501');
  }
  assert.equal((await db.query('SELECT count(*)::int n FROM medicine_reference_catalog')).rows[0].n,2);
 }finally{await db.query('RESET ROLE')}
 pass('ordinary runtime reference read only; history and writes denied');
 for(const sql of ['UPDATE medicine_reference_price_revisions SET new_mrp_minor=1','DELETE FROM medicine_reference_price_publications','TRUNCATE medicine_reference_price_revisions']){
  await assert.rejects(db.query(sql),e=>e.code==='23514');
 }
 pass('immutable history triggers');
 const raceBytesA=csv(row('102','950')),raceBytesB=csv(row('102','975'));
 const a=await previewCsvAgainstCatalog(db,raceBytesA),b=await previewCsvAgainstCatalog(db,raceBytesB);
 const second=new pg.Client(config);await second.connect();clients.push(second);
 const outcomes=await Promise.allSettled([
  publishApprovedCsvCandidate(db,raceBytesA,{...approval,publicationId:randomUUID(),inputSha:a.input_sha256,previewSha:a.preview_digest,expectedCount:1}),
  publishApprovedCsvCandidate(second,raceBytesB,{...approval,publicationId:randomUUID(),inputSha:b.input_sha256,previewSha:b.preview_digest,expectedCount:1})
 ]);
 assert.equal(outcomes.filter(o=>o.status==='fulfilled').length,1);
 assert.equal((await db.query('SELECT count(*)::int n FROM medicine_reference_price_publications')).rows[0].n,3);
 pass('concurrent incompatible approvals allow only one publication');
 console.log('PG18 candidate acceptance '+passed+'/8 PASS');
}finally{
 for(const client of clients)await client.end().catch(()=>{});
 if(started)run('rm','-f',name);
}
