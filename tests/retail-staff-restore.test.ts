import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import pg from 'pg';
import type {FastifyInstance} from 'fastify';
import {mailLink} from './mailpit.js';

const qaName='ozzyl_r07_qa_'+process.pid+'_'+randomBytes(3).toString('hex');
function changeDb(value:string,database:string){const u=new URL(value);u.pathname='/'+database;return u.toString();}
async function reactivateToken(email:string){
  assert.ok(email.endsWith('@example.invalid'));
  for(let i=0;i<35;i++){
    const res=await fetch('http://127.0.0.1:55493/api/v1/search?query='+encodeURIComponent('to:'+email));
    if(res.ok){
      const items=await res.json() as {messages?:Array<{ID:string}>};
      for(const item of items.messages??[]){
        const response=await fetch('http://127.0.0.1:55493/api/v1/message/'+item.ID);
        if(!response.ok)continue;
        const record=await response.json() as {Text?:string};
        const token=record.Text?.match(/#reactivate=([A-Za-z0-9_-]{43})/)?.[1];
        if(token)return token;
      }
    }
    await new Promise(resolve=>setTimeout(resolve,200));
  }
  throw Error('Synthetic reactivation email missing from Mailpit');
}
test('R07: isolated PostgreSQL state transitions, session fencing, owner scoping and invitation replay',async()=>{
  const {config}=await import('../src/config.js');
  if(config.production)throw Error('Local QA only');
  const ownerBase=config.ownerUrl,appBase=config.databaseUrl;
  const originalAuth={
    session:config.authSessionDatabaseUrl,
    control:config.authControlDatabaseUrl,
    consent:config.consentWriterDatabaseUrl
  };
  const ownerOrigin=new URL(ownerBase),appOrigin=new URL(appBase);
  assert.equal(ownerOrigin.hostname,'127.0.0.1');
  assert.equal(appOrigin.hostname,'127.0.0.1');
  const isolated=process.env.AUTH063_FULL_REGRESSION==='YES'&&
    process.env.CONSENT063_LOCAL_ONLY==='YES'&&
    ownerOrigin.port!==''&&ownerOrigin.port!=='55492'&&
    ownerOrigin.port===appOrigin.port&&ownerOrigin.username==='ozzyl_owner';
  assert.ok((ownerOrigin.port==='55492'&&appOrigin.port==='55492')||isolated,
    'R07 requires approved loopback QA or explicit disposable PG18');
  assert.equal(config.emailProvider,'smtp');
  config.ownerUrl=changeDb(ownerBase,qaName);
  config.databaseUrl=changeDb(appBase,qaName);
  // Keep each trusted server-side writer scoped to this temporary database,
  // never to an unrelated QA/production shop or another agent's database.
  if(config.authSessionDatabaseUrl)
    config.authSessionDatabaseUrl=changeDb(config.authSessionDatabaseUrl,qaName);
  if(config.authControlDatabaseUrl)
    config.authControlDatabaseUrl=changeDb(config.authControlDatabaseUrl,qaName);
  if(config.consentWriterDatabaseUrl)
    config.consentWriterDatabaseUrl=changeDb(config.consentWriterDatabaseUrl,qaName);
  config.smtpUrl='smtp://127.0.0.1:55494';
  config.appOrigin='http://127.0.0.1:5175';
  const admin=new pg.Client({connectionString:changeDb(ownerBase,'postgres')});
  let connected=false,created=false,app:FastifyInstance|undefined;
  let ownerDb:pg.Client|undefined;
  let pool:typeof import('../src/db.js')['pool']|undefined;
  try{
    await admin.connect();connected=true;
    assert.equal((await admin.query("SELECT 1 FROM pg_roles WHERE rolname='ozzyl_app'")).rowCount,1);
    await admin.query('CREATE DATABASE "'+qaName+'"');created=true;
    await (await import('../src/migrate.js')).migrate();
    ({pool}=await import('../src/db.js'));
    app=await (await import('../src/app.js')).buildApp();
    ownerDb=new pg.Client({connectionString:config.ownerUrl});await ownerDb.connect();
    const tag=randomBytes(5).toString('hex'),pass='synthetic-only-qa-passphrase';
    const headers={'x-ozzyl-client':'1','content-type':'application/json'};
    const send=(method:'GET'|'POST',url:string,payload?:unknown,cookie?:string)=>
      app!.inject({method,url,payload:payload as object|undefined,headers:{...headers,...(cookie?{cookie}:{})}});
    const session=(r:{headers:Record<string,unknown>})=>String(r.headers['set-cookie']||'').split(';')[0];
    const owner=async(name:string)=>{
      const email=name+'-'+tag+'@example.invalid';
      const created=await send('POST','/api/auth/register',{email,password:pass,displayName:name,shopName:name+' shop'});
      assert.equal(created.statusCode,201,created.body);
      const token=(await mailLink(email,'verify')).split('verify=')[1];
      const valid=await send('POST','/api/auth/verify-email',{token});
      assert.equal(valid.statusCode,200,valid.body);
      return {id:created.json().userId,shop:created.json().shopId,email,cookie:session(valid)};
    };
    const A=await owner('owner-a'),B=await owner('owner-b');
    const cashEmail='cash-'+tag+'@example.invalid';
    const cashNew=await send('POST','/api/shops/'+A.shop+'/staff',
      {email:cashEmail,displayName:'Cashier'},A.cookie);
    assert.equal(cashNew.statusCode,201,cashNew.body);
    const cashierId=cashNew.json().id;
    const firstInvite=(await mailLink(cashEmail,'invite')).split('invite=')[1];
    const joined=await send('POST','/api/auth/invitation/accept',{token:firstInvite,password:pass});
    assert.equal(joined.statusCode,200,joined.body);
    const oldSession=session(joined);
    const endpoint='/api/shops/'+A.shop+'/staff/'+cashierId+'/lifecycle';
    const reason={reason:'Owner required roster security review'};
    assert.equal((await send('GET','/api/shops/'+A.shop+'/staff-lifecycle',undefined,B.cookie)).statusCode,403);
    assert.equal((await send('GET','/api/shops/'+A.shop+'/staff-lifecycle',undefined,oldSession)).statusCode,403);
    assert.equal((await send('POST',endpoint+'/disable',reason,B.cookie)).statusCode,403);
    assert.equal((await send('POST',endpoint+'/disable',reason,oldSession)).statusCode,403);
    assert.equal((await send('POST','/api/shops/'+A.shop+'/staff/'+A.id+'/lifecycle/disable',reason,A.cookie)).statusCode,409);
    assert.equal((await send('POST',endpoint+'/disable',{reason:'bad'},A.cookie)).statusCode,422);
    await ownerDb.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",
      [B.shop,cashierId]);
    const stopped=await send('POST',endpoint+'/disable',reason,A.cookie);
    assert.equal(stopped.statusCode,200,stopped.body);
    assert.equal(stopped.json().status,'DISABLED');
    assert.equal((await send('POST',endpoint+'/disable',reason,A.cookie)).json().replayed,true);
    assert.equal((await send('GET','/api/me',undefined,oldSession)).statusCode,401);
    const login=await send('POST','/api/auth/login',{email:cashEmail,password:pass});
    assert.equal(login.statusCode,200);
    const otherSession=session(login);
    assert.deepEqual((await send('GET','/api/me',undefined,otherSession)).json().shops.map((x:{id:string})=>x.id),[B.shop]);
    assert.equal((await send('GET','/api/shops/'+A.shop+'/my/today',undefined,otherSession)).statusCode,403);
    assert.equal((await send('POST',endpoint+'/reactivate',reason,B.cookie)).statusCode,403);
    const restoreBatch=await Promise.all(Array.from({length:5},()=>send('POST',endpoint+'/reactivate',reason,A.cookie)));
    assert.ok(restoreBatch.every(r=>r.statusCode===200),restoreBatch.map(r=>r.body).join(' '));
    assert.equal(restoreBatch.filter(r=>r.json().replayed===false).length,1);
    assert.equal(restoreBatch.filter(r=>r.json().replayed===true).length,4);
    assert.ok(restoreBatch.every(r=>r.json().status==='PENDING_REACTIVATION'));
    const token=await reactivateToken(cashEmail);
    assert.equal((await send('POST','/api/auth/invitation/accept',{token,password:pass})).statusCode,422);
    assert.equal((await send('GET','/api/shops/'+A.shop+'/my/today',undefined,otherSession)).statusCode,401,
      'restoration request also revokes sessions while access remains disabled');
    const accepted=await send('POST','/api/auth/staff-reactivation/accept',{token});
    assert.equal(accepted.statusCode,200,accepted.body);
    assert.equal(accepted.json().requiresFreshLogin,true);
    assert.equal((await send('POST','/api/auth/staff-reactivation/accept',{token})).statusCode,422);
    assert.equal((await send('GET','/api/me',undefined,otherSession)).statusCode,401);
    const fresh=await send('POST','/api/auth/login',{email:cashEmail,password:pass});
    assert.equal(fresh.statusCode,200);
    assert.deepEqual((await send('GET','/api/me',undefined,session(fresh))).json().shops.map((x:{id:string})=>x.id).sort(),[A.shop,B.shop].sort());
    const history=await ownerDb.query(
      "SELECT user_id,action,detail FROM audit_events WHERE shop_id=$1 AND target_id=$2 AND action LIKE 'STAFF_%' ORDER BY created_at",
      [A.shop,cashierId]);
    assert.deepEqual(history.rows.map(x=>x.action).sort(),
      ['STAFF_DISABLED','STAFF_REACTIVATION_REQUESTED','STAFF_REACTIVATION_ACCEPTED'].sort());
    assert.ok(history.rows.every(x=>x.detail.reason===reason.reason&&x.detail.previousState&&x.detail.newState));
    assert.equal((await ownerDb.query('SELECT active FROM memberships WHERE shop_id=$1 AND user_id=$2',[B.shop,cashierId])).rows[0].active,true);
    // Owner cancellation must consume the reactivation link without restoring access.
    assert.equal((await send('POST',endpoint+'/disable',reason,A.cookie)).statusCode,200);
    // Adversarial DB tampering: active=true must NEVER undo a revoked membership.
    await ownerDb.query('UPDATE memberships SET active=true WHERE shop_id=$1 AND user_id=$2',[A.shop,cashierId]);
    const tamperLogin=await send('POST','/api/auth/login',{email:cashEmail,password:pass});
    assert.equal(tamperLogin.statusCode,200,tamperLogin.body);
    const tamperSession=session(tamperLogin);
    const tamperMe=await send('GET','/api/me',undefined,tamperSession);
    assert.equal(tamperMe.statusCode,200,tamperMe.body);
    assert.deepEqual(tamperMe.json().shops.map((s:{id:string})=>s.id),[B.shop]);
    assert.equal((await send('GET','/api/shops/'+A.shop+'/products',undefined,tamperSession)).statusCode,403);
    await ownerDb.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',[A.shop,cashierId]);
    assert.equal((await send('POST',endpoint+'/reactivate',reason,A.cookie)).statusCode,200);
    const cancelledToken=await reactivateToken(cashEmail);
    const cancelled=await send('POST',endpoint+'/disable',{reason:'Owner withdrew staff restoration request'},A.cookie);
    assert.equal(cancelled.statusCode,200,cancelled.body);
    assert.equal(cancelled.json().replayed,false);
    assert.equal((await send('POST','/api/auth/staff-reactivation/accept',{token:cancelledToken})).statusCode,422);
    assert.equal((await send('POST',endpoint+'/disable',reason,A.cookie)).json().replayed,true);

    const pendingEmail='pending-'+tag+'@example.invalid';
    const pending=await send('POST','/api/shops/'+A.shop+'/staff',{email:pendingEmail,displayName:'Pending'},A.cookie);
    assert.equal(pending.statusCode,201);
    const stale=(await mailLink(pendingEmail,'invite')).split('invite=')[1];
    assert.equal((await send('POST','/api/auth/staff-reactivation/accept',{token:stale})).statusCode,422);
    const pendingEndpoint='/api/shops/'+A.shop+'/staff/'+pending.json().id+'/lifecycle';
    assert.equal((await send('POST',pendingEndpoint+'/disable',reason,A.cookie)).json().status,'INVITATION_REVOKED');
    assert.equal((await send('POST','/api/auth/invitation/accept',{token:stale,password:pass})).statusCode,422);
    await ownerDb.query("UPDATE identity_tokens SET created_at=now()-interval '2 minutes' WHERE user_id=$1 AND purpose='STAFF_INVITE'",[pending.json().id]);
    const reissued=await send('POST',pendingEndpoint+'/reissue-invitation',reason,A.cookie);
    assert.equal(reissued.statusCode,200,reissued.body);
    assert.equal((await send('POST',pendingEndpoint+'/reissue-invitation',reason,A.cookie)).statusCode,429);
    assert.equal((await send('POST','/api/auth/invitation/accept',{token:stale,password:pass})).statusCode,422);
    const newInvite=(await mailLink(pendingEmail,'invite')).split('invite=')[1];
    assert.notEqual(newInvite,stale);
    assert.equal((await send('POST','/api/auth/invitation/accept',{token:newInvite,password:pass})).statusCode,200);
    const googleEmail='google-'+tag+'@example.invalid',googleId=randomUUID();
    await ownerDb.query(
      "INSERT INTO users(id,email,display_name,password_hash,email_verified_at) VALUES($1,$2,'Google Cashier','!GOOGLE_ONLY!',now())",
      [googleId,googleEmail]);
    await ownerDb.query('INSERT INTO google_identities(google_sub,user_id,email_at_link) VALUES($1,$2,$3)',
      ['qa-r07-'+tag,googleId,googleEmail]);
    await ownerDb.query("INSERT INTO memberships(shop_id,user_id,role,active) VALUES($1,$2,'CASHIER',true)",
      [A.shop,googleId]);
    const googleEndpoint='/api/shops/'+A.shop+'/staff/'+googleId+'/lifecycle';
    assert.equal((await send('POST',googleEndpoint+'/disable',reason,A.cookie)).statusCode,200);
    assert.equal((await send('POST',googleEndpoint+'/reactivate',reason,A.cookie)).statusCode,200);
    const googleToken=await reactivateToken(googleEmail);
    assert.equal((await send('POST','/api/auth/staff-reactivation/accept',{token:googleToken})).statusCode,200);
    const still=await ownerDb.query(
      'SELECT g.google_sub,u.password_hash FROM google_identities g JOIN users u ON u.id=g.user_id WHERE u.id=$1',[googleId]);
    assert.equal(still.rows[0].google_sub,'qa-r07-'+tag);
    assert.equal(still.rows[0].password_hash,'!GOOGLE_ONLY!');
  }finally{
    if(app)await app.close().catch(()=>undefined);
    if(process.env.AUTH063_FULL_REGRESSION==='YES'&&
       process.env.CONSENT063_LOCAL_ONLY==='YES'){
      const {closeAuthSessionWriterForLocalQa}=await import('../src/auth-session-writer.js');
      const {closeAuthControlPoolForLocalQa}=await import('../src/auth-control-db.js');
      await closeAuthSessionWriterForLocalQa().catch(()=>undefined);
      await closeAuthControlPoolForLocalQa().catch(()=>undefined);
    }
    if(pool)await pool.end().catch(()=>undefined);
    if(ownerDb)await ownerDb.end().catch(()=>undefined);
    if(created)await admin.query('DROP DATABASE "'+qaName+'" WITH (FORCE)').catch(()=>undefined);
    if(connected)await admin.end().catch(()=>undefined);
    config.ownerUrl=ownerBase;
    config.databaseUrl=appBase;
    config.authSessionDatabaseUrl=originalAuth.session;
    config.authControlDatabaseUrl=originalAuth.control;
    config.consentWriterDatabaseUrl=originalAuth.consent;
  }
});
