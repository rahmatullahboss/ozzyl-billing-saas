/**
 * Disposable PostgreSQL-only Chromium audit for UI layout. This never migrates
 * the shared QA database, does not touch production, and drops its own database
 * on success or failure. SMTP verification uses the existing loopback Mailpit.
 */
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {Client} from 'pg';
import {config} from '../src/config.js';

function freePort():Promise<number>{
  return new Promise((resolve,reject)=>{
    const server=createServer();
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      const addr=server.address();
      if(!addr||typeof addr==='string'){server.close();reject(new Error('No QA port'));return;}
      server.close(error=>error?reject(error):resolve(addr.port));
    });
  });
}
function run(command:string,args:string[],env:NodeJS.ProcessEnv,timeout=240_000){
  const result=spawnSync(command,args,{cwd:process.cwd(),env,stdio:'inherit',timeout});
  if(result.error)throw result.error;
  if(result.status!==0)throw new Error(command+' '+args.join(' ')+' exited '+result.status);
}
async function main(){
  const app=new URL(config.databaseUrl);
  const owner=new URL(config.ownerUrl);
  if(config.production||process.env.NODE_ENV==='production'
    ||app.hostname!=='127.0.0.1'||owner.hostname!=='127.0.0.1'
    ||app.port!=='55492'||owner.port!=='55492'
    ||app.username!=='ozzyl_app'||owner.username!=='ozzyl_owner'
    ||app.pathname!=='/ozzyl_billing'||owner.pathname!=='/ozzyl_billing'){
    throw new Error('REFUSE: expected isolated localhost PostgreSQL QA credentials');
  }
  const name='ozzyl_ui_qa_'+randomBytes(8).toString('hex');
  const adminUrl=new URL(owner);adminUrl.pathname='/postgres';
  const appUrl=new URL(app);appUrl.pathname='/'+name;
  const ownerUrl=new URL(owner);ownerUrl.pathname='/'+name;
  const client=new Client({connectionString:adminUrl.toString()});
  await client.connect();
  let created=false;
  try{
    await client.query('CREATE DATABASE "'+name+'"');
    created=true;
    const apiPort=await freePort();
    const webPort=await freePort();
    if(apiPort===webPort)throw new Error('QA API and web ports collided');
    const env={...process.env,NODE_ENV:'test',
      DATABASE_URL:appUrl.toString(),DATABASE_OWNER_URL:ownerUrl.toString(),
      DATABASE_APP_PASSWORD:config.appPassword,
      OZZYL_INTEGRATION_QA:'1',
      API_PORT:String(apiPort),WEB_PORT:String(webPort),
      APP_ORIGIN:'http://127.0.0.1:'+webPort,
      OZZYL_QA_API_PORT:String(apiPort),OZZYL_QA_WEB_PORT:String(webPort),
      OZZYL_QA_APP_ORIGIN:'http://127.0.0.1:'+webPort};
    run('npm',['run','db:migrate'],env,120_000);
    const suites={
      responsive:['browser-tests/zzzz-ui-i18n-responsive.spec.ts'],
      i18n:['browser-tests/i18n.spec.ts'],
      spacing:['browser-tests/zzzz-ux-spacing-pass.spec.ts'],
      allpages:['browser-tests/zzz-dark-mode-all-pages.spec.ts'],
      modal:['browser-tests/zzzz-dark-modal-qa.spec.ts'],
      billing:['browser-tests/billing.spec.ts'],
      print:['browser-tests/pos-thermal-polish.spec.ts'],
      pos:['browser-tests/retail-pos-ux.spec.ts'],
      customers:['browser-tests/customers.spec.ts'],
      discount:['browser-tests/discount-print.spec.ts'],
      scanner:['browser-tests/scan-listener.spec.ts','browser-tests/barcode-roundtrip.spec.ts']
    } as const;
    const suite=process.env.OZZYL_UI_QA_SUITE??'responsive';
    if(!(suite in suites))throw new Error('Unknown UI QA suite '+suite);
    const specs=suites[suite as keyof typeof suites];
    run(process.execPath,['node_modules/@playwright/test/cli.js','test',
      ...specs,'--output','test-results/ui-'+suite+'-isolated'],env,300_000);
    console.log('UI_I18N_QA '+suite+' PASS (disposable DB)');
  }finally{
    if(created){
      await client.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()',[name]);
      await client.query('DROP DATABASE "'+name+'"');
      console.log('UI_RESPONSIVE_QA temporary database removed');
    }
    await client.end();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
