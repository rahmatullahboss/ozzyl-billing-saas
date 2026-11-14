/** Full synthetic identity-flow positive and adversarial HTTP acceptance.
 * Uses an actual restricted PostgreSQL 18 LOGIN, real Fastify routes and
 * loopback SMTP transport, NEVER a live mailbox/provider/customer.
 */
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';

export async function certifyIdentityFlows({server,control,app,writer,smtp,tag,googleState}){
  const post=(url,payload,cookies='')=>server.inject({
    method:'POST',url,headers:{'x-ozzyl-client':'1',...(cookies?{cookie:cookies}:{})},payload
  });
  const get=(url,cookies='')=>server.inject({
    method:'GET',url,headers:{...(cookies?{cookie:cookies}:{})}
  });
  const cookieOf=(r,name='ozzyl_session')=>r.cookies.find(c=>c.name===name)?.value;
  const now=()=>smtp.received.length;
  const password='P0-'+randomBytes(15).toString('hex');
  const resetPassword='Reset-'+randomBytes(15).toString('hex');
  const cashierPassword='Cashier-'+randomBytes(15).toString('hex');
  const ownerEmail='owner-'+tag+'@example.invalid';
  const otherEmail='other-'+tag+'@example.invalid';
  const staffEmail='staff-'+tag+'@example.invalid';
  let before=now();
  const a=await post('/api/auth/register',{email:ownerEmail,password,displayName:'QA Owner A',shopName:'QA Shop A'});
  assert.equal(a.statusCode,201,'real signup A must write through restricted control login: '+a.body.slice(0,150));
  const {shopId:shopA,userId:ownerA}=a.json();
  assert.ok(shopA&&ownerA);
  const verifyA=smtp.token('verify',before);
  assert.ok(verifyA,'SMTP verify email must contain real one-time token');
  assert.equal((await post('/api/auth/login',{email:ownerEmail,password})).statusCode,401,'email unverified login denied');
  const verify=await post('/api/auth/verify-email',{token:verifyA});
  assert.equal(verify.statusCode,200,'real email verify consumes token');
  const verificationCookie=cookieOf(verify);
  assert.ok(verificationCookie);
  assert.equal((await post('/api/auth/verify-email',{token:verifyA})).statusCode,422,'email verification replay denied');
  const login=await post('/api/auth/login',{email:ownerEmail,password});
  assert.equal(login.statusCode,200);
  const ownerCookie=cookieOf(login); assert.ok(ownerCookie);
  const ownerMe=await get('/api/me','ozzyl_session='+ownerCookie);
  assert.equal(ownerMe.statusCode,200);
  assert.equal(ownerMe.json().user.id,ownerA);
  assert.ok(ownerMe.json().shops.some(s=>s.id===shopA&&s.role==='OWNER'));

  before=now();
  const b=await post('/api/auth/register',{email:otherEmail,password,displayName:'QA Owner B',shopName:'QA Shop B'});
  assert.equal(b.statusCode,201,'second shop signup');
  const shopB=b.json().shopId;
  const verifyB=smtp.token('verify',before);assert.ok(verifyB);
  assert.equal((await post('/api/auth/verify-email',{token:verifyB})).statusCode,200);
  const otherLogin=await post('/api/auth/login',{email:otherEmail,password});
  assert.equal(otherLogin.statusCode,200);
  const otherCookie=cookieOf(otherLogin);assert.ok(otherCookie);
  assert.equal((await get('/api/shops/'+shopB+'/staff','ozzyl_session='+ownerCookie)).statusCode,403,
    'Shop A Owner cannot read Shop B staff');
  assert.equal((await get('/api/shops/'+shopA+'/staff','ozzyl_session='+otherCookie)).statusCode,403,
    'Shop B Owner cannot read Shop A staff');
  const unauthorized=await post('/api/shops/'+shopB+'/staff',
    {email:'bad-'+tag+'@example.invalid',displayName:'Forged Staff'},'ozzyl_session='+ownerCookie);
  assert.equal(unauthorized.statusCode,403,'cross-shop Owner staff forge denied');
  assert.equal((await post('/api/shops/'+shopA+'/staff',
    {email:'cashier-bad-'+tag+'@example.invalid',displayName:'Cashier Bad'},'ozzyl_session='+otherCookie)).statusCode,403);

  before=now();
  const invite=await post('/api/shops/'+shopA+'/staff',
    {email:staffEmail,displayName:'QA Cashier A'},'ozzyl_session='+ownerCookie);
  assert.equal(invite.statusCode,201,'real Owner invitation: '+invite.body.slice(0,150));
  const invitedToken=smtp.token('invite',before);assert.ok(invitedToken,'real invite SMTP token');
  const cashierPending=await get('/api/shops/'+shopA+'/staff','ozzyl_session='+ownerCookie);
  assert.equal(cashierPending.statusCode,200);
  assert.ok(cashierPending.json().staff.some(s=>s.email===staffEmail&&s.active===false));
  const accepted=await post('/api/auth/invitation/accept',{token:invitedToken,password:cashierPassword});
  assert.equal(accepted.statusCode,200,'cashier acceptance through trusted writer');
  const cashierCookie=cookieOf(accepted);assert.ok(cashierCookie);
  assert.equal((await post('/api/auth/invitation/accept',
    {token:invitedToken,password:cashierPassword})).statusCode,422,'invitation replay');
  const cashierMe=await get('/api/me','ozzyl_session='+cashierCookie);
  assert.equal(cashierMe.statusCode,200);
  assert.ok(cashierMe.json().shops.some(s=>s.id===shopA&&s.role==='CASHIER'));
  assert.equal((await get('/api/shops/'+shopB+'/staff','ozzyl_session='+cashierCookie)).statusCode,403);
  assert.equal((await post('/api/shops/'+shopA+'/staff',{email:'bad2-'+tag+'@example.invalid',
    displayName:'Bad Cashier'},'ozzyl_session='+cashierCookie)).statusCode,403,'Cashier cannot invite');

  assert.equal((await get('/api/me','ozzyl_session='+randomBytes(32).toString('base64url'))).statusCode,401);

  // A verified account can link a Google subject only through an authenticated
  // session and a one-use nonce. The verifier is an injected deterministic stub,
  // never a claim of a genuine signed Google ID token.
  const clientId='1234567890-agent12p0.apps.googleusercontent.com';
  await control.query('UPDATE platform_settings SET google_client_id=$1 WHERE singleton_id=1',[clientId]);
  googleState.sub='agent12-google-'+tag;googleState.email=ownerEmail;
  googleState.emailVerified=true;googleState.nonceOverride=null;
  const getNonce=async()=>{
    const r=await get('/api/auth/google/nonce');
    assert.equal(r.statusCode,200,'nonce issue');
    const nonce=r.json().nonce,nonceCookie=cookieOf(r,'ozzyl_google_nonce');
    assert.ok(nonce&&nonceCookie);
    return {nonce,nonceCookie};
  };
  const googleCredential='synthetic-Google-credential-'+('g'.repeat(115));
  let g=await getNonce();googleState.nonce=g.nonce;
  const link=await post('/api/auth/google/link',{credential:googleCredential},
    'ozzyl_session='+ownerCookie+'; ozzyl_google_nonce='+g.nonceCookie);
  assert.equal(link.statusCode,200,'authenticated Google subject link: '+link.body.slice(0,160));
  const nonceReplay=await post('/api/auth/google/link',{credential:googleCredential},
    'ozzyl_session='+ownerCookie+'; ozzyl_google_nonce='+g.nonceCookie);
  assert.equal(nonceReplay.statusCode,403,'one-time Google nonce replay blocked');
  g=await getNonce();googleState.nonce=g.nonce;
  const googleLogin=await post('/api/auth/google',{credential:googleCredential},
    'ozzyl_google_nonce='+g.nonceCookie);
  assert.equal(googleLogin.statusCode,200,'linked Google synthetic verifier login');
  const googleCookie=cookieOf(googleLogin);assert.ok(googleCookie);
  const googleMe=await get('/api/me','ozzyl_session='+googleCookie);
  assert.equal(googleMe.json().user.id,ownerA,'Google cannot switch Owner identity');

  g=await getNonce();googleState.nonce='wrong';
  const badNonce=await post('/api/auth/google',{credential:googleCredential},
    'ozzyl_google_nonce='+g.nonceCookie);
  assert.equal(badNonce.statusCode,403,'Google assertion nonce mismatch blocked');
  g=await getNonce();googleState.nonce=g.nonce;googleState.emailVerified=false;
  const unverifiedGoogle=await post('/api/auth/google',{credential:googleCredential},
    'ozzyl_google_nonce='+g.nonceCookie);
  assert.equal(unverifiedGoogle.statusCode,403,'unverified Google account denied');
  googleState.emailVerified=true;
  g=await getNonce();googleState.nonce=g.nonce;googleState.sub='not-linked-'+tag;
  const unlinked=await post('/api/auth/google',{credential:googleCredential},
    'ozzyl_google_nonce='+g.nonceCookie);
  assert.equal(unlinked.statusCode,409,'unlinked Google subject must not claim existing email/Owner');
  googleState.sub='agent12-google-'+tag;

  before=now();
  const request=await post('/api/auth/password-reset/request',{email:ownerEmail});
  assert.equal(request.statusCode,200);
  const resetToken=smtp.token('reset',before);assert.ok(resetToken,'real reset SMTP token');
  const reset=await post('/api/auth/password-reset/confirm',{token:resetToken,password:resetPassword});
  assert.equal(reset.statusCode,200,'reset through auth-control writer');
  assert.equal((await post('/api/auth/password-reset/confirm',
    {token:resetToken,password:resetPassword})).statusCode,422,'reset token replay denied');
  assert.equal((await get('/api/me','ozzyl_session='+ownerCookie)).statusCode,401,
    'reset invalidates previous password login session');
  assert.equal((await get('/api/me','ozzyl_session='+googleCookie)).statusCode,401,
    'reset invalidates linked Google login session');
  assert.equal((await post('/api/auth/login',{email:ownerEmail,password})).statusCode,401,
    'previous password must fail after reset');
  const newLogin=await post('/api/auth/login',{email:ownerEmail,password:resetPassword});
  assert.equal(newLogin.statusCode,200);
  const freshCookie=cookieOf(newLogin);assert.ok(freshCookie);
  // Preserve one authenticated Owner session for the later G12 integration
  // suite. G12 proves logout + replay on that real session without issuing
  // an extra login or weakening the production rate limit.
  const issuer=(await writer.query('SELECT session_user,current_user')).rows[0];
  const authority=(await control.query('SELECT session_user,current_user')).rows[0];
  assert.ok(issuer.session_user.startsWith('ozzyl_session_qa_')&&issuer.session_user===issuer.current_user);
  assert.ok(authority.session_user.startsWith('ozzyl_control_qa_')&&authority.session_user===authority.current_user);
  return {
    ownerEmail,otherEmail,staffEmail,staffPassword:cashierPassword,
    originalPassword:password,resetPassword,shopA,shopB,ownerA,
    cashierA:cashierMe.json().user.id,
    currentOwnerCookie:freshCookie,currentOtherCookie:otherCookie,
    currentCashierCookie:cashierCookie,
    results:{signupEmailSmtpVerify:true,unverifiedLoginDenied:true,verificationReplayDenied:true,
      twoShopOwnerIsolation:true,ownerStaffInviteSmtp:true,staffInviteReplayDenied:true,
      cashierRoleIsolation:true,googleLinkedSyntheticLogin:true,googleNonceReplayDenied:true,
      googleNonceMismatchDenied:true,googleUnverifiedEmailDenied:true,googleUnlinkedSubjectDenied:true,
      passwordResetSmtp:true,resetReplayDenied:true,resetRevokesPasswordAndGoogleSessions:true,
      oldPasswordDenied:true,restrictedSessionIssuerLogin:true,
      restrictedAuthControlLogin:true}
  };
}
