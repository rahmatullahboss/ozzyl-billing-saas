import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import pg from 'pg';

// These optional R10 suites launch further disposable databases. The native
// The 6/6 runner always points tests at a random ozzyl_r08_qa_* DB, never the
// Docker container's default ozzyl_billing DB. Verify the labeled source
// container before any nested database is created; do not weaken this to an
// arbitrary localhost endpoint or accept a production-looking DB name.
async function requireR10NativeQaSource(){
  const {config}=await import('../src/config.js');
  const owner=new URL(config.ownerUrl),app=new URL(config.databaseUrl);
  const {hostname}=await import('node:os');
  const localHost=process.env.OZZYL_LOCAL_CI==='1'&&process.env.OZZYL_LOCAL_CI_HOST==='pcare'&&
    process.env.OZZYL_LOCAL_R10_FOCUS==='YES'&&process.platform==='linux'&&hostname()==='pcare'&&
    /^\d{4}-\d{2}-\d{2}T[0-9-]+Z-\d+$/.test(process.env.OZZYL_LOCAL_CI_RUN_ID??'');
  const container=localHost?'ozzyl-billing-local-postgres-1':process.env.OZZYL_QA_PG_SOURCE_CONTAINER??'';
  const source=/^\/ozzyl_r08_qa_[a-f0-9]{16}$/.test(owner.pathname)&&
    owner.pathname===app.pathname&&
    owner.hostname==='127.0.0.1'&&app.hostname==='127.0.0.1'&&
    owner.port==='55492'&&app.port==='55492'&&
    owner.username==='ozzyl_owner'&&app.username==='ozzyl_app'&&
    (localHost||(/^ozzyl-elec-pg18-[a-f0-9]{10}$/.test(container)&&
    process.env.OZZYL_ELECTRONICS_DISPOSABLE_QA==='YES'))&&
    process.env.OZZYL_RETAIL_NATIVE_QA_SHARD==='6/6'&&
    process.env.OZZYL_INTEGRATION_QA==='1'&&
    process.env.NODE_ENV!=='production'&&!process.env.GITHUB_ACTIONS&&
    !config.production;
  if(!source)throw Error('R10_REQUIRES_LABELED_NATIVE_SHARD_DISPOSABLE_DB');
  const {spawnSync}=await import('node:child_process');
  const result=spawnSync('docker',['inspect',container],{encoding:'utf8',timeout:5000});
  if(result.status!==0)throw Error('R10_QA_SOURCE_CONTAINER_NOT_LABELED');
  const info=JSON.parse(result.stdout)[0];
  const labels=info.Config.Labels??{};
  const binding=info.NetworkSettings.Ports['5432/tcp'];
  assert.equal(info.State.Running,true);
  assert.deepEqual(binding,[{HostIp:'127.0.0.1',HostPort:'55492'}]);
  if(localHost){
    assert.equal(info.Config.Image,'postgres:18');
    assert.equal(labels['com.docker.compose.project'],'ozzyl-billing-local');
    assert.equal(process.env.NODE_ENV,'test');
  }else{
    assert.equal(info.Config.Image,'postgres:18-alpine');
    assert.equal(labels['ozzyl.qa'],'electronics-disposable');
  }
  return {config,owner,app};
}

test('R10 independent: concurrent stock, retries, recorded refund, tax default OFF and invoice snapshot',
  {timeout:50_000},async t=>{
    const {config}=await import('../src/config.js');
    const url=new URL(config.databaseUrl);
    if(process.env.OZZYL_INTEGRATION_QA!=='1'||config.production||
      !/^ozzyl_r08_qa_[0-9a-f]{16}$/.test(url.pathname.slice(1))||
      url.hostname!=='127.0.0.1'||new URL(config.ownerUrl).hostname!=='127.0.0.1'){
      t.skip('R10 strictly requires temporary local PostgreSQL from verify-retail-qa.ts');return;
    }
    const {buildApp}=await import('../src/app.js');
    const {pool,scopedTx}=await import('../src/db.js');
    const app=await buildApp();
    const admin=new pg.Client({connectionString:config.ownerUrl});
    await admin.connect();
    t.after(async()=>{await app.close();await pool.end();await admin.end();});
    const tag=randomUUID().replaceAll('-','').slice(0,10);
    async function fixture(name:string){
      const uid=randomUUID(),sid=randomUUID(),token=randomUUID()+randomUUID();
      await admin.query("INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,$3,'!QA_ONLY!',now())",
        [uid,'r10-reg-'+name+'-'+tag+'@example.invalid',name]);
      await admin.query("INSERT INTO shops(id,slug,name,owner_user_id,active_until) VALUES($1,$2,$3,$4,now()+interval '7 days')",
        [sid,'r10-reg-'+name+tag,name,uid]);
      await admin.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'OWNER',true)",[sid,uid]);
      await admin.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
        [createHash('sha256').update(token).digest('hex'),uid]);
      return {sid,cookie:'ozzyl_session='+token};
    }
    const a=await fixture('a'),b=await fixture('b');
    const send=(method:'GET'|'POST'|'PATCH',path:string,cookie=a.cookie,payload?:object,key?:string)=>
      app.inject({method,url:'/api/shops/'+a.sid+path,payload,headers:{
        cookie,'x-ozzyl-client':'1','content-type':'application/json',...(key?{'idempotency-key':key}:{})
      }});
    const prod=await send('POST','/products',a.cookie,
      {name:'R10 Limited Stock',sku:'R10-LIMIT-'+tag,unitPriceMinor:1234,active:true,trackStock:true,initialStockPieces:3});
    assert.equal(prod.statusCode,201,prod.body);
    const pid=prod.json().id as string;
    const payload={customer:{name:'R10 QA Customer',phone:'01712345678'},lines:[{description:'R10 Limited Stock',quantity:'2',unitPriceMinor:1234,productId:pid}],
      payments:[{method:'CASH',amountMinor:2468}]};
    const [first,second]=await Promise.all([
      send('POST','/bills',a.cookie,payload,randomUUID()),
      send('POST','/bills',a.cookie,payload,randomUUID())
    ]);
    assert.deepEqual([first.statusCode,second.statusCode].sort(),[201,409],'Only one competitor may take 2 of 3 pieces');
    const bill=[first,second].find(x=>x.statusCode===201)!;
    const bid=bill.json().id as string;
    const current=(await send('GET','/products')).json().products.find((p:{id:string})=>p.id===pid);
    assert.equal(current.stockOnHand,1);
    const retryKey=randomUUID();
    const free={customer:payload.customer,lines:[{description:'R10 small service',quantity:'1',unitPriceMinor:7}],payments:[{method:'CASH',amountMinor:7}]};
    const once=await send('POST','/bills',a.cookie,free,retryKey);
    assert.equal(once.statusCode,201,once.body);
    const repeat=await send('POST','/bills',a.cookie,free,retryKey);
    assert.equal(repeat.statusCode,200,repeat.body);
    assert.equal(repeat.json().id,once.json().id);
    const altered=await send('POST','/bills',a.cookie,
      {customer:payload.customer,lines:[{description:'Altered',quantity:'1',unitPriceMinor:7}],payments:[{method:'CASH',amountMinor:7}]},retryKey);
    assert.equal(altered.statusCode,409);
    assert.equal((await send('GET','/products')).json().products.find((p:{id:string})=>p.id===pid).stockOnHand,1);

    const taxDisabled=await send('POST','/tax/preview',a.cookie,
      {lines:[{description:'R10 Limited Stock',quantity:'1',unitPriceMinor:1234}]});
    assert.ok([200,404].includes(taxDisabled.statusCode),'Tax preview endpoint may be separately mounted');
    if(taxDisabled.statusCode===200){
      assert.equal(taxDisabled.json().taxMinor,0,'Tax MUST be off without an explicit QA activation');
    }
    const receiptBefore=await send('GET','/bills/'+bid+'/receipt');
    assert.equal(receiptBefore.statusCode,200,receiptBefore.body);
    assert.equal(receiptBefore.json().lines[0].unitPriceMinor,1234);
    assert.equal(receiptBefore.json().totalMinor,2468);
    const changed=await send('PATCH','/products/'+pid,a.cookie,
      {name:'R10 Renamed',sku:'R10-LIMIT-'+tag,unitPriceMinor:5000,active:true,trackStock:true});
    assert.equal(changed.statusCode,200,changed.body);
    const receiptAfter=await send('GET','/bills/'+bid+'/receipt');
    assert.equal(receiptAfter.json().lines[0].unitPriceMinor,1234,'Historical unit price immutable');
    assert.equal(receiptAfter.json().lines[0].description,'R10 Limited Stock');

    const full={confirmed:true,reason:'R10 independent full refund',method:'CASH',expectedAmountMinor:2468};
    assert.equal((await send('POST','/bills/'+bid+'/refund',b.cookie,full,randomUUID())).statusCode,403);
    const k=randomUUID();
    const refund=await send('POST','/bills/'+bid+'/refund',a.cookie,full,k);
    assert.equal(refund.statusCode,201,refund.body);
    assert.equal(refund.json().recordedOnly,true);
    assert.equal(refund.json().externalReversalExecuted,false);
    assert.equal((await send('POST','/bills/'+bid+'/refund',a.cookie,full,k)).json().replayed,true);
    assert.equal((await send('POST','/bills/'+bid+'/refund',a.cookie,full,randomUUID())).statusCode,409);
    assert.equal((await send('POST','/bills/'+bid+'/void',a.cookie,{reason:'Double correction attempt'})).statusCode,409);
    const reportReceipt=await send('GET','/bills/'+bid+'/receipt');
    assert.equal(reportReceipt.json().status,'REFUNDED');
    assert.equal(reportReceipt.json().totalMinor,2468);
    const stock=(await send('GET','/products')).json().products.find((p:{id:string})=>p.id===pid);
    assert.equal(stock.stockOnHand,3);
    const kinds=await admin.query("SELECT kind FROM stock_movements WHERE shop_id=$1 AND product_id=$2 AND kind IN ('SALE','REFUND')",[a.sid,pid]);
    assert.deepEqual(kinds.rows.map(x=>x.kind).sort(),['REFUND','SALE']);
    assert.equal((await scopedTx(b.sid,tx=>tx.query('SELECT id FROM stock_movements WHERE product_id=$1',[pid]))).rowCount,0);
  });


test('R10 Chrome matrix on independently disposable PostgreSQL', {timeout:480_000},async t=>{
  if(process.env.R10_BROWSER_QA!=='1'){
    t.skip('Enable only with R10_BROWSER_QA=1 from localhost QA base');return;
  }
  const {config,owner:base,app:appBase}=await requireR10NativeQaSource();
  const {spawnSync}=await import('node:child_process');
  const {createServer}=await import('node:net');
  const unusedPort=()=>new Promise<number>((resolve,reject)=>{
    const server=createServer();
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      const address=server.address();
      if(!address||typeof address==='string'){server.close();reject(Error('No ephemeral port'));return;}
      server.close(()=>resolve(address.port));
    });
  });
  const name='ozzyl_r10_browser_'+randomUUID().replaceAll('-','').slice(0,18);
  const serverUrl=new URL(base);serverUrl.pathname='/postgres';
  const own=new URL(base);own.pathname='/'+name;
  const appUrl=new URL(appBase);appUrl.pathname='/'+name;
  const admin=new pg.Client({connectionString:serverUrl.toString()});
  await admin.connect();
  let created=false;
  try{
    await admin.query('CREATE DATABASE "'+name+'"');
    created=true;
    const apiPort=await unusedPort(),webPort=await unusedPort();
    assert.notEqual(apiPort,webPort);
    // Nested R10 browser database must keep its restricted Auth/Cash
    // connections on the *same* disposable database. Inheriting the parent
    // shard URL makes signup silently fail closed and hides the real cause
    // behind a Mailpit verification timeout.
    const onNestedQaDb=(key:string)=>{
      const raw=process.env[key];
      if(!raw)throw Error('R10_REQUIRES_RESTRICTED_QA_CONNECTION_'+key);
      const url=new URL(raw);
      if(url.hostname!=='127.0.0.1'||url.port!=='55492'||
         url.pathname!==base.pathname)
        throw Error('R10_RESTRICTED_QA_SOURCE_MISMATCH_'+key);
      url.pathname='/'+name;
      return url.toString();
    };
    const env={...process.env,NODE_ENV:'test',
      DATABASE_URL:appUrl.toString(),DATABASE_OWNER_URL:own.toString(),
      DATABASE_APP_PASSWORD:config.appPassword,
      AUTH_CONTROL_DATABASE_URL:onNestedQaDb('AUTH_CONTROL_DATABASE_URL'),
      AUTH_SESSION_DATABASE_URL:onNestedQaDb('AUTH_SESSION_DATABASE_URL'),
      CASH_REFUND_DATABASE_URL:onNestedQaDb('CASH_REFUND_DATABASE_URL'),
      API_PORT:String(apiPort),WEB_PORT:String(webPort),APP_ORIGIN:'http://127.0.0.1:'+webPort};
    const execute=(program:string,args:string[],maxTime:number)=>{
      const result=spawnSync(program,args,{cwd:process.cwd(),env,encoding:'utf8',
        timeout:maxTime,maxBuffer:5*1024*1024});
      if(result.stdout)process.stdout.write(result.stdout.slice(-4500));
      if(result.stderr)process.stderr.write(result.stderr.slice(-1500));
      assert.equal(result.status,0,program+' '+args.join(' ')+' failed: '+String(result.error||result.stderr).slice(-1000));
    };
    execute('npm',['run','db:migrate'],45_000);
    execute('npm',['run','db:migrate'],45_000);
    // Each invocation owns only its own output directory. Do not let a nested
    // Playwright process delete sibling test evidence or CI receipts.
    const output='test-results/'+name;
    execute('npx',['playwright','test','browser-tests/retail-integrated.spec.ts','--output',output+'/retail'],100_000);
    execute('npx',['playwright','test','browser-tests/bluetooth-printer.spec.ts','--grep','Android-style','--output',output+'/android-style'],100_000);
    execute('npx',['playwright','test','browser-tests/bluetooth-printer.spec.ts','--grep','mock Bluetooth packet failure','--output',output+'/bluetooth-failure'],100_000);
  } finally{
    if(created)await admin.query('DROP DATABASE "'+name+'" WITH (FORCE)');
    await admin.end();
  }
});


test('R10 specialized R02/R06/R09 isolated database gates', {timeout:120_000},async t=>{
  if(process.env.R10_SPECIALIZED_QA!=='1'){
    t.skip('Explicit R10_SPECIALIZED_QA=1 required');return;
  }
  const {config,owner:ownBase,app:appBase}=await requireR10NativeQaSource();
  const {spawnSync}=await import('node:child_process');
  const adminUrl=new URL(ownBase);adminUrl.pathname='/postgres';
  const admin=new pg.Client({connectionString:adminUrl.toString()});
  await admin.connect();
  const safeRun=(args:string[],env:NodeJS.ProcessEnv)=>{
    const result=spawnSync('npx',args,{cwd:process.cwd(),env,encoding:'utf8',timeout:55_000,maxBuffer:8*1024*1024});
    const output=(result.stdout??'')+'\n'+(result.stderr??'');
    process.stdout.write(output.slice(-9000));
    assert.equal(result.status,0,'Specialized QA command failed: npx '+args.join(' ')+'; '+String(result.error||output).slice(-1000));
    if(args.includes('--test')){
      assert.match(result.stdout??'',/# fail 0/);
      assert.match(result.stdout??'',/# skipped 0/,
        'A nested gated test was skipped; cannot certify specialized QA');
    }
  };
  const envBase:NodeJS.ProcessEnv={...process.env,NODE_ENV:'test'};
  // A nested node:test process must not inherit the parent's test-runner context.
  for(const key of Object.keys(envBase))if(key.startsWith('NODE_TEST_'))delete envBase[key];
  try{
    // R06 internally creates and deletes its own unique QA database.
    safeRun(['tsx','--test','tests/retail-audit.test.ts'],{
      ...envBase,R06_REAL_DB:'1',R06_OWNER_URL:ownBase.toString(),R06_APP_URL:appBase.toString()
    });

    // R02 requires a pre-existing disposable database; this orchestrator owns cleanup.
    const mediaName='ozzyl_r02_qa_'+randomUUID().replaceAll('-','').slice(0,18);
    let mediaCreated=false;
    try{
      await admin.query('CREATE DATABASE "'+mediaName+'"');
      mediaCreated=true;
      const ownerUrl=new URL(ownBase);ownerUrl.pathname='/'+mediaName;
      const appUrl=new URL(appBase);appUrl.pathname='/'+mediaName;
      safeRun(['tsx','--test','tests/retail-media.test.ts'],{
        ...envBase,R02_QA_OWNER_URL:ownerUrl.toString(),R02_QA_APP_URL:appUrl.toString(),
        R02_QA_APP_PASSWORD:config.appPassword
      });
    }finally{
      if(mediaCreated)await admin.query('DROP DATABASE "'+mediaName+'" WITH (FORCE)');
    }

    // R09 must use an independently named disposable database. A previous
    // fixed-name DB can belong to another agent; never inspect, reuse or drop it.
    // R09's own guard requires the canonical R08 disposable-test naming
    // contract. Keep the per-run random name and strict isolated DB flag.
    const taxName='ozzyl_r08_qa_'+randomUUID().replaceAll('-','').slice(0,16);
    let taxCreated=false;
    try{
      await admin.query('CREATE DATABASE "'+taxName+'"');
      taxCreated=true;
      const ownerUrl=new URL(ownBase);ownerUrl.pathname='/'+taxName;
      const appUrl=new URL(appBase);appUrl.pathname='/'+taxName;
      const taxEnv={...envBase,DATABASE_OWNER_URL:ownerUrl.toString(),DATABASE_URL:appUrl.toString(),
        DATABASE_APP_PASSWORD:config.appPassword,OZZYL_INTEGRATION_QA:'1',
        OZZYL_R09_INTEGRATION:'1',OZZYL_TAX_QA_ENABLED:'true'};
      safeRun(['tsx','src/migrate.ts'],taxEnv);
      safeRun(['tsx','--test','tests/retail-tax.test.ts'],taxEnv);
    }finally{
      if(taxCreated)await admin.query('DROP DATABASE "'+taxName+'" WITH (FORCE)');
    }
  }finally{
    await admin.end();
  }
});
