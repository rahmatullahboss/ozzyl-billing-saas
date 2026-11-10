/** CP81 isolated Fastify/PG18 runtime contract.
 * Executed only by a disposable loopback parent PostgreSQL runner.
 * No external provider, production DB, live customer, payout or secrets.
 */
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import pg from 'pg';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';

if(process.env.CP81_RUNTIME_QA_LOCAL_ONLY!=='YES'||
   process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS)
 throw Error('CP81 runtime check must be explicitly isolated');
for(const key of ['DATABASE_URL','DATABASE_OWNER_URL']){
 const url=new URL(process.env[key]??'');
 if(url.hostname!=='127.0.0.1'||url.protocol!=='postgres:'||
    url.pathname!=='/posnext_restore_cp81')throw Error('unsafe CP81 QA database target');
}
const {buildApp}=await import('../src/app.js');
const {registerDealerRoutes}=await import('../src/dealer/dealer-routes.js');
const {pool}=await import('../src/db.js');
const owner=new pg.Client({connectionString:process.env.DATABASE_OWNER_URL});
await owner.connect();
let checks=0;
const pass=s=>{checks++;console.log('[CP81 HTTP] PASS '+s);};
const u=()=>randomUUID();
const users=[u(),u(),u(),u()];
const dealerIds=[u(),u()];
const leadIds=[u(),u()];
const tokens=users.map(()=>randomBytes(32).toString('base64url'));
const hashes=tokens.map(t=>createHash('sha256').update(t).digest('hex'));
let app,reviewApp;
try{
  for(let i=0;i<users.length;i++){
    await owner.query(`INSERT INTO users(id,email,display_name,password_hash,email_verified_at)
      VALUES($1,$2,$3,'SYNTHETIC-NO-LOGIN',now())`,
      [users[i],`cp81-qa-${users[i]}@example.invalid`,`CP81 Synthetic ${i}`]);
    await owner.query(`INSERT INTO sessions(token_hash,user_id,expires_at)
      VALUES($1,$2,now()+interval '2 hours')`,[hashes[i],users[i]]);
  }
  await owner.query('INSERT INTO platform_admins(user_id,enabled) VALUES($1,true)',[users[0]]);
  for(let i=0;i<2;i++){
    await owner.query(`INSERT INTO dealers(id,display_name,legal_name,phone,status,created_by,approved_by,approved_at)
      VALUES($1,$2,$3,$4,'ACTIVE',$5,$5,now())`,
      [dealerIds[i],'Synthetic Dealer '+i,'QA-ONLY-ENTITY-'+i,
        '019'+String(i).padStart(8,'0'),users[0]]);
    await owner.query(`INSERT INTO dealer_memberships(
      dealer_id,user_id,status,approved_by)
      VALUES($1,$2,'ACTIVE',$3)`,[dealerIds[i],users[i+1],users[0]]);
    await owner.query(`INSERT INTO dealer_leads(
      id,dealer_id,created_by,prospect_name,prospect_phone,
      preferred_area,consent_reference,contact_fingerprint,
      request_key_hash,request_hash)
      VALUES($1,$2,$3,$4,$5,'QA-ZONE','QA-SYNTHETIC-CONSENT',
       $6,$7,$8)`,
      [leadIds[i],dealerIds[i],users[i+1],
        'SYNTHETIC-PROSPECT-'+i,
        '010'+String(i).padStart(8,'0'),
        String(i).repeat(64),String(i+2).repeat(64),String(i+4).repeat(64)]);
  }
  const header=i=>({cookie:'ozzyl_session='+tokens[i],'x-ozzyl-client':'1'});
  app=await buildApp();
  const publicInfo=await app.inject({method:'GET',url:'/api/public/dealer-program'});
  assert.equal(publicInfo.statusCode,200,publicInfo.body);
  assert.equal(publicInfo.json().available,false);
  const noCookie=await app.inject({method:'GET',url:'/api/platform/dealer-capabilities'});
  assert.equal(noCookie.statusCode,401,noCookie.body);
  const ordinary=await app.inject({method:'GET',url:'/api/platform/dealer-capabilities',
    headers:header(1)});
  assert.equal(ordinary.statusCode,403,ordinary.body);
  const admin=await app.inject({method:'GET',url:'/api/platform/dealer-capabilities',
    headers:header(0)});
  assert.equal(admin.statusCode,200,admin.body);
  assert.deepEqual(admin.json(),{
    adminReady:false,writesReady:false,privateContractsReady:false});
  pass('real production app: no anonymous/private capability leaks; Admin receives default-OFF truth');

  for(const [method,url,body] of [
    ['GET','/api/platform/dealers'],
    ['GET','/api/dealer/me'],
    ['POST','/api/platform/dealers',{}],
    ['POST','/api/public/dealer-applications',{}],
    ['POST','/api/platform/saas-settlement-evidence-submissions',{}],
    ['POST','/api/platform/saas-evidence-independent-reviews',{}]
  ]){
    const result=await app.inject({method,url,headers:header(0),payload:body});
    assert.equal(result.statusCode,503,method+' '+url+' '+result.body);
    assert.equal(result.json().code,'DEALER_NOT_AVAILABLE');
  }
  pass('mounted Dealer finance/applicant/admin writes are independently disabled in real app');

  // Explicit QA-only Fastify adapter: unlike production buildApp(), it enables
  // Dealer *reads* in this disposable DB to verify session + global-authority
  // guard and strict two-Dealer isolation. Mutations still never sent.
  reviewApp=Fastify({logger:false});
  await reviewApp.register(cookie);
  registerDealerRoutes(reviewApp,{adminEnabled:true,portalEnabled:true});
  await reviewApp.ready();
  const unauthRead=await reviewApp.inject({
    method:'GET',url:'/api/platform/dealers'});
  assert.equal(unauthRead.statusCode,401,unauthRead.body);
  const userRead=await reviewApp.inject({
    method:'GET',url:'/api/platform/dealers',headers:header(1)});
  assert.equal(userRead.statusCode,403,userRead.body);
  const adminRead=await reviewApp.inject({
    method:'GET',url:'/api/platform/dealers',headers:header(0)});
  assert.equal(adminRead.statusCode,200,adminRead.body);
  assert.equal(adminRead.json().dealers.length,2);
  pass('real app-role PG18 admin read requires authenticated Platform Admin');

  const qaDealerRead=async(i,url,extra={})=>reviewApp.inject({
    method:'GET',url,headers:{...header(i),...extra}
  });
  const oneMe=await qaDealerRead(1,'/api/dealer/me');
  const twoMe=await qaDealerRead(2,'/api/dealer/me');
  assert.equal(oneMe.statusCode,200,oneMe.body);
  assert.equal(twoMe.statusCode,200,twoMe.body);
  assert.equal(oneMe.json().dealerId,dealerIds[0]);
  assert.equal(twoMe.json().dealerId,dealerIds[1]);
  const oneLeads=await qaDealerRead(1,'/api/dealer/leads?limit=20');
  const twoLeads=await qaDealerRead(2,'/api/dealer/leads?limit=20');
  assert.equal(oneLeads.statusCode,200,oneLeads.body);
  assert.equal(twoLeads.statusCode,200,twoLeads.body);
  assert.equal(oneLeads.json().leads.length,1);
  assert.equal(twoLeads.json().leads.length,1);
  assert.equal(oneLeads.json().leads[0].id,leadIds[0]);
  assert.equal(twoLeads.json().leads[0].id,leadIds[1]);
  assert.equal(oneLeads.body.includes('SYNTHETIC-PROSPECT-1'),false);
  assert.equal(twoLeads.body.includes('SYNTHETIC-PROSPECT-0'),false);
  pass('two real authenticated Dealer sessions cannot read each other’s synthetic lead IDs');

  const wrongDealer=await qaDealerRead(1,'/api/dealer/me',{'x-dealer-id':dealerIds[1]});
  assert.equal(wrongDealer.statusCode,403,wrongDealer.body);
  const unrelated=await qaDealerRead(3,'/api/dealer/me');
  assert.equal(unrelated.statusCode,403,unrelated.body);
  pass('client-supplied foreign Dealer selector and unrelated user are denied');

  await owner.query(`UPDATE dealer_memberships SET status='REVOKED',revoked_at=now()
    WHERE user_id=$1`,[users[1]]);
  const revoked=await qaDealerRead(1,'/api/dealer/me');
  assert.equal(revoked.statusCode,403,revoked.body);
  await owner.query('UPDATE platform_admins SET enabled=false WHERE user_id=$1',[users[0]]);
  const adminRevoked=await reviewApp.inject({
    method:'GET',url:'/api/platform/dealers',headers:header(0)});
  assert.equal(adminRevoked.statusCode,403,adminRevoked.body);
  await owner.query('DELETE FROM sessions WHERE token_hash=$1',[hashes[2]]);
  const expired=await qaDealerRead(2,'/api/dealer/me');
  assert.equal(expired.statusCode,401,expired.body);
  pass('live Dealer membership, Platform Admin grant and cookie session revocation enforced');

  const receipts=await owner.query('SELECT count(*)::int AS n FROM saas_manual_collection_receipts');
  const commissions=await owner.query('SELECT count(*)::int AS n FROM dealer_command_requests');
  assert.equal(receipts.rows[0].n,0);
  assert.equal(commissions.rows[0].n,0);
  pass('no subscription money, evidence, commission or audit write performed in runtime QA');
  console.log(JSON.stringify({status:'CP81_ISOLATED_RUNTIME_QA_PASS',
    checks,defaultFlagsOff:true,realFastifyAuth:true,
    crossDealerIsolation:true,sessionRevocation:true,
    externalProviderAuthenticated:false,earnedCommissionPosted:false,
    realFundsMoved:false,productionGo:false}));
}finally{
  if(reviewApp)await reviewApp.close().catch(()=>{});
  if(app)await app.close().catch(()=>{});
  await pool.end().catch(()=>{});
  await owner.end().catch(()=>{});
}
