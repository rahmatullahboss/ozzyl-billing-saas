/** OPS04 local-only canonical migration + real platform HTTP security QA. */
import './require-local-qa-host.mjs';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import pg from 'pg';
if(process.env.NODE_ENV!=='test')throw Error('ISOLATED_LOCAL_QA_ONLY');
for(const k of ['DATABASE_URL','DATABASE_OWNER_URL','AUTH_CONTROL_DATABASE_URL','PGHOST','PGPORT','PGDATABASE','DEALER_DATABASE_URL'])if(process.env[k])throw Error('EXTERNAL_DB_TARGET_FORBIDDEN_'+k);
const name='ozzyl-price-canonical-'+randomUUID().slice(0,12);
const pw=()=>randomBytes(24).toString('hex');
const rootPass=pw(),appPass=pw(),controlPass=pw();
const run=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000}).trim();
let started=false,db,server,database,controlDb,passed=0;
const pass=s=>{console.log('PASS '+s);passed++;};
const header='source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor';
const csv=(...rows)=>header+'\n'+rows.join('\n')+'\n';
const row=(id,price,pack='10 tablets')=>'HMS,'+id+',Example,Generic,500 mg,Tablet,Company,'+pack+','+price;
try{
 run('run','-d','--pull=never','--name',name,'-e','POSTGRES_PASSWORD='+rootPass,'-e','POSTGRES_DB=price_qa','-p','127.0.0.1::5432','postgres:18');started=true;
 const port=Number(run('port',name,'5432/tcp').match(/^127\.0\.0\.1:(\d+)$/)?.[1]);assert.ok(port);
 const url=(user,password)=>'postgres://'+user+':'+password+'@127.0.0.1:'+port+'/price_qa';
 for(let i=0;i<120;i++){
  const c=new pg.Client({connectionString:url('postgres',rootPass),connectionTimeoutMillis:1000});
  try{await c.connect();db=c;break;}catch{await c.end().catch(()=>{});await new Promise(r=>setTimeout(r,400));}
 }
 assert.ok(db);
 assert.match((await db.query('SHOW server_version_num')).rows[0].server_version_num,/^18/);
 await db.query('CREATE ROLE ozzyl_owner LOGIN NOSUPERUSER NOBYPASSRLS');
 Object.assign(process.env,{DATABASE_OWNER_URL:url('postgres',rootPass),DATABASE_URL:url('ozzyl_app',appPass),DATABASE_APP_PASSWORD:appPass,AUTH_CONTROL_DATABASE_URL:url('price_control_qa',controlPass),AUTH062_LOCAL_ONLY:'YES'});
 const {migrate}=await import('../src/migrate.ts');
 const {MIGRATION_FILES}=await import('../src/migration-manifest.ts');
 assert.ok(MIGRATION_FILES.includes('301_pharmacy_reference_price_publication.sql'));
 await migrate();
 const history=(await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows;
 await migrate();
 assert.equal(history.length,MIGRATION_FILES.length);
 assert.deepEqual((await db.query('SELECT filename,checksum FROM schema_migrations ORDER BY filename')).rows,history);
 pass('canonical migration and exact replay '+history.length+'/'+history.length);
 await db.query("CREATE ROLE price_control_qa LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '"+controlPass+"'");
 await db.query('GRANT ozzyl_auth_control_writer TO price_control_qa');
 const admin=randomUUID(),merchant=randomUUID(),adminToken=randomUUID()+randomUUID(),merchantToken=randomUUID()+randomUUID();
 for(const [id,token] of [[admin,adminToken],[merchant,merchantToken]]){
  await db.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Synthetic QA','qa-only',now())",[id,id+'@example.invalid']);
  await db.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[createHash('sha256').update(token).digest('hex'),id]);
 }
 await db.query('INSERT INTO platform_admins(user_id,enabled) VALUES($1,true)',[admin]);
 await db.query(`INSERT INTO medicine_reference_catalog(source,source_key,brand_name,generic_name,strength,dosage_form,manufacturer,pack_size,mrp_minor,source_verified)
 VALUES ('HMS','101','Example','Generic','500 mg','Tablet','Company','10 tablets',1000,true),('HMS','102','Example','Generic','500 mg','Tablet','Company','10 tablets',NULL,false)`);
 const {buildApp}=await import('../src/app.ts');database=await import('../src/db.ts');controlDb=await import('../src/auth-control-db.ts');
 server=await buildApp();await server.ready();
 let seq=0;
 const send=(action,body,token=adminToken)=>server.inject({method:'POST',url:'/api/platform/medicine-prices/'+action,remoteAddress:'10.17.2.'+(++seq),
 headers:{...(token?{cookie:'ozzyl_session='+token}:{}),'x-ozzyl-client':'1'},payload:body});
 const ok=r=>{assert.equal(r.statusCode,200,r.body);return r.json();};
 const file=csv(row('101','1200'),row('102','800'));
 assert.equal((await send('preview',{csv:file},null)).statusCode,401);
 assert.equal((await send('preview',{csv:file},merchantToken)).statusCode,403);
 pass('anonymous and ordinary account denied');
 const preview=ok(await send('preview',{csv:file}));
 assert.equal(preview.publishable,true);assert.equal(preview.counts.PRICE_CHANGED,1);
 const make=(p,file)=>({csv:file,publicationId:randomUUID(),inputSha:p.input_sha256,previewSha:p.preview_digest,evidenceReference:'Synthetic authorized company list',expected:p.results.map(r=>({source:r.source,source_key:r.source_key,previous_mrp_minor:r.previous_mrp_minor}))});
 const approval=make(preview,file);
 assert.equal((await send('publish',{...approval,previewSha:'0'.repeat(64)})).statusCode,422);
 const receipt=ok(await send('publish',approval));assert.equal(receipt.changedCount,2);assert.equal(receipt.replayed,false);
 assert.equal(ok(await send('publish',approval)).replayed,true);
 assert.equal((await send('publish',{...approval,evidenceReference:'Different approved company list'})).statusCode,409);
 const prices=(await db.query('SELECT source_key,mrp_minor::text price,source_verified FROM medicine_reference_catalog ORDER BY source_key')).rows;
 assert.deepEqual(prices,[{source_key:'101',price:'1200',source_verified:true},{source_key:'102',price:'800',source_verified:false}]);
 assert.equal((await db.query('SELECT count(*)::int n FROM medicine_reference_price_revisions')).rows[0].n,2);
 pass('approved exact CSV, history, replay and source verification preserved');
 const staleFile=csv(row('101','1300'),row('102','900'));
 const stale=make(ok(await send('preview',{csv:staleFile})),staleFile);
 const newerFile=csv(row('101','1400'));
 ok(await send('publish',make(ok(await send('preview',{csv:newerFile})),newerFile)));
 assert.equal((await send('publish',stale)).statusCode,409);
 assert.equal((await db.query("SELECT mrp_minor::text p FROM medicine_reference_catalog WHERE source_key='102'")).rows[0].p,'800');
 pass('stale multi-row request rejected atomically');
 const invalid=ok(await send('preview',{csv:csv(row('101','1300','20 tablets'),row('999','800'))}));
 assert.equal(invalid.publishable,false);assert.equal(invalid.counts.IDENTITY_CHANGED,1);assert.equal(invalid.counts.UNKNOWN_REFERENCE,1);
 pass('identity drift and unknown reference blocked');
 const read=await db.query(`SELECT has_table_privilege('ozzyl_app','medicine_reference_catalog','SELECT') app_read,
 has_table_privilege('ozzyl_app','medicine_reference_catalog','UPDATE') app_write,
 has_table_privilege('price_control_qa','medicine_reference_catalog','UPDATE') control_write,
 has_function_privilege('ozzyl_app','platform_publish_medicine_prices(uuid,text,uuid,text,text,text,jsonb)','EXECUTE') app_exec,
 has_function_privilege('price_control_qa','platform_publish_medicine_prices(uuid,text,uuid,text,text,text,jsonb)','EXECUTE') control_exec`);
 assert.deepEqual(read.rows[0],{app_read:true,app_write:false,control_write:false,app_exec:false,control_exec:true});
 for(const table of ['medicine_reference_catalog','medicine_reference_price_publications','medicine_reference_price_revisions']){
  assert.equal((await db.query('SELECT relforcerowsecurity f FROM pg_class WHERE oid=$1::regclass',[table])).rows[0].f,true);
 }
 pass('least privilege and FORCE RLS');
 const getHistory=(query='',token=adminToken)=>server.inject({method:'GET',url:'/api/platform/medicine-prices/history'+query,remoteAddress:'10.17.3.'+(++seq),
 headers:{...(token?{cookie:'ozzyl_session='+token}:{}),'x-ozzyl-client':'1'}});
 assert.equal((await getHistory('',merchantToken)).statusCode,403);
 const audit=ok(await getHistory());assert.equal(audit.total,2);
 assert.ok(audit.items.some(p=>p.id===approval.publicationId&&p.changed_count===2));
 const revisions=ok(await getHistory('?publicationId='+approval.publicationId));
 assert.equal(revisions.total,2);
 assert.deepEqual(revisions.items.map(r=>[r.source_key,r.previous_mrp_minor,r.new_mrp_minor]).sort(),[['101','1000','1200'],['102',null,'800']]);
 assert.equal((await getHistory('?limit=101')).statusCode,422);
 pass('admin-only publication history and exact immutable old/new price readback');

 await db.query('UPDATE platform_admins SET enabled=false WHERE user_id=$1',[admin]);
 assert.equal((await send('publish',approval)).statusCode,403);
 const direct=new pg.Client({connectionString:url('price_control_qa',controlPass)});await direct.connect();
 try{await assert.rejects(direct.query('SELECT * FROM platform_medicine_price_preview_rows($1,$2,$3)',[admin,createHash('sha256').update(adminToken).digest('hex'),JSON.stringify([{source:'HMS',source_key:'101'}])]),e=>e.code==='42501');}finally{await direct.end();}
 pass('revoked admin rejected at HTTP and SQL boundary');
 console.log('CANONICAL_PRICE_HTTP_QA '+passed+'/8 PASS');
}finally{
 await server?.close().catch(()=>{});await database?.pool.end().catch(()=>{});await controlDb?.closeAuthControlPoolForLocalQa().catch(()=>{});
 await db?.end().catch(()=>{});if(started)run('rm','-f',name);
}
