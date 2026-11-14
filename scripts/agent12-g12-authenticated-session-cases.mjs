/** G12 security acceptance using the real Fastify auth handlers, restricted
 * PG18 login, immutable bearer sessions and provisional 070-only schema.
 * No fake x-actor header, no privileged SQL credential in the HTTP handler.
 */
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';

export async function certifyG12Sessions({server,app,writer,control,db,positive,tag,smtp}){
  const {shopA,shopB,ownerA,cashierA,ownerEmail,resetPassword,
    staffEmail,staffPassword,otherEmail,originalPassword}=positive;
  let checks=0,positiveChecks=0,negativeChecks=0;
  // Explicitly classify enforced denial/revocation tests; do not count them
  // as positive user journeys when reporting PASS/HOLD to A00.
  const negativeLabels=new Set([
    'cashier cannot read other user draft',
    'different shop Owner cannot list Shop A',
    'Shop A Owner cannot list Shop B',
    'forged bearer denied at actual HTTP middleware',
    'missing bearer denied',
    'G12 mutation must enforce CSRF header',
    'G12 mutation denies foreign Origin',
    'Shop B user cannot create in Shop A',
    'fake role headers do not affect actual authenticated cashier',
    'forged request role headers cannot see Owner cart',
    'cashier bearer defeats forged owner role/user SQL GUC',
    'arbitrary bearer + forged OWNER GUC cannot SQL-select any draft',
    'real Shop A Owner bearer + forged Shop B GUC cannot SQL-select Shop B',
    'actual LOGIN cannot SET privileged roles or inherit Consent',
    'revoked bearer blocked on real G12 HTTP route',
    'revoked bearer cannot bypass G12 SQL RLS with stale cookie or fake role',
    'expired real PostgreSQL session rejected over G12 HTTP',
    'expired bearer rejected by G12 SQL proof',
    'active cookie with revoked cashier membership denied at HTTP',
    'revoked cashier membership denied by SQL even if bearer has not expired',
    'account switch cookie cannot access former shop SQL drafts'
  ]);
  const verify=(yes,label)=>{
    assert.ok(yes,label);checks++;
    if(negativeLabels.has(label))negativeChecks++;
    else positiveChecks++;
  };
  const headers=(bearer='',mutation=true)=>({
    ...(mutation?{'x-ozzyl-client':'1'}:{}),
    ...(bearer?{cookie:'ozzyl_session='+bearer}:{})
  });
  const request=async(method,url,bearer,body,overrideHeaders)=>server.inject({
    method,url,headers:overrideHeaders??headers(bearer,method!=='GET'),
    ...(body===undefined?{}:{payload:body})
  });
  const cookie=r=>r.cookies.find(c=>c.name==='ozzyl_session')?.value;
  const login=async(email,password)=>{
    const r=await request('POST','/api/auth/login','',{email,password});
    assert.equal(r.statusCode,200,'login '+email+': '+r.body.slice(0,150));
    const bearer=cookie(r);assert.ok(bearer);
    return bearer;
  };
  const editor=(desc)=>({
    rows:[{id:randomUUID(),description:desc,quantity:'1',
      price:'10.00',productId:randomUUID()}],
    customer:{name:'QA Buyer',phone:'01712345678',address:''},
    discountMode:'NONE',discountValue:'',method:'CASH'
  });
  // Use real HTTP-minted sessions from signup/invitation/reset workflow,
  // rather than extra test logins that would exceed production rate limits.
  const a=positive.currentOwnerCookie;
  const b=positive.currentOtherCookie;
  const c=positive.currentCashierCookie;
  for(const bearer of [a,b,c]){
    assert.ok(bearer);
    const me=await request('GET','/api/me',bearer);
    verify(me.statusCode===200,'real authenticated session survives handoff');
  }
  const root='/api/shops/'+shopA+'/held-carts';
  const ownerId=randomUUID(),cashierId=randomUUID();
  let response=await request('POST',root,a,{id:ownerId,editor:editor('Owner 12')});
  assert.equal(response.statusCode,201,'owner G12 create: '+response.body.slice(0,190));checks++;positiveChecks++;
  response=await request('POST',root,c,{id:cashierId,editor:editor('Cashier 12')});
  assert.equal(response.statusCode,201,'cashier G12 create: '+response.body.slice(0,190));checks++;positiveChecks++;
  response=await request('GET',root+'/'+ownerId,a);
  verify(response.statusCode===200,'owner can read owner draft');
  response=await request('GET',root+'/'+cashierId,c);
  verify(response.statusCode===200,'cashier can read own draft');
  response=await request('GET',root+'/'+ownerId,c);
  verify(response.statusCode===404,'cashier cannot read other user draft');
  response=await request('GET',root,a);
  verify(response.statusCode===200&&response.json().drafts.length===2,
    'shop Owner can list two drafts');
  response=await request('GET',root,c);
  verify(response.statusCode===200&&response.json().drafts.length===1,
    'shop Cashier can list only own draft');
  response=await request('GET',root,b);
  verify(response.statusCode===403,'different shop Owner cannot list Shop A');
  response=await request('GET','/api/shops/'+shopB+'/held-carts',a);
  verify(response.statusCode===403,'Shop A Owner cannot list Shop B');
  response=await request('GET',root+'/'+ownerId,randomBytes(32).toString('base64url'));
  verify(response.statusCode===401,'forged bearer denied at actual HTTP middleware');
  response=await request('GET',root+'/'+ownerId,'');
  verify(response.statusCode===401,'missing bearer denied');
  response=await request('POST',root,a,{id:randomUUID(),editor:editor('No CSRF')},
    headers(a,false));
  verify(response.statusCode===403,'G12 mutation must enforce CSRF header');
  response=await request('POST',root,a,{id:randomUUID(),editor:editor('Origin forge')},
    {...headers(a),origin:'https://external.example.invalid'});
  verify(response.statusCode===403,'G12 mutation denies foreign Origin');
  response=await request('POST',root,b,{id:randomUUID(),editor:editor('Cross-tenant forged')});
  verify(response.statusCode===403,'Shop B user cannot create in Shop A');
  response=await request('POST',root,c,{id:randomUUID(),editor:editor('Cashier fake admin')},
    {...headers(c),'x-ozzyl-role':'OWNER','x-ozzyl-actor':ownerA});
  verify(response.statusCode===201,'fake role headers do not affect actual authenticated cashier');
  const otherActorHeaders={...headers(c),'x-ozzyl-role':'OWNER','x-ozzyl-actor':ownerA};
  response=await request('GET',root+'/'+ownerId,c,undefined,otherActorHeaders);
  verify(response.statusCode===404,'forged request role headers cannot see Owner cart');

  // Test the actual database policy with real bearer values and ONLY the
  // ordinary application login. All configurable actor GUCs are caller input.
  const observe=async(cookieValue,shopId)=>{
    return db.scopedTx(shopId,async tx=>{
      await tx.query("SELECT set_config('app.g12_bearer_token',$1,true)",[cookieValue]);
      await tx.query("SELECT set_config('app.actor_user_id',$1,true)",[ownerA]);
      await tx.query("SELECT set_config('app.actor_role','OWNER',true)");
      const z=await tx.query(
        'SELECT id FROM commerce_held_carts WHERE shop_id=$1 ORDER BY id',[shopId]);
      return z.rows.map(x=>x.id);
    });
  };
  verify((await observe(a,shopA)).includes(ownerId),'Owner genuine bearer unlocks only same-shop data');
  const cashierSql=await observe(c,shopA);
  verify(cashierSql.includes(cashierId)&&!cashierSql.includes(ownerId),
    'cashier bearer defeats forged owner role/user SQL GUC');
  verify((await observe(randomBytes(32).toString('base64url'),shopA)).length===0,
    'arbitrary bearer + forged OWNER GUC cannot SQL-select any draft');
  verify((await observe(a,shopB)).length===0,
    'real Shop A Owner bearer + forged Shop B GUC cannot SQL-select Shop B');
  const appRole=(await app.query('SELECT session_user,current_user')).rows[0];
  verify(appRole.session_user==='ozzyl_app'&&appRole.current_user==='ozzyl_app',
    'actual generic PostgreSQL LOGIN authority, not owner');
  const sessionRole=(await writer.query('SELECT session_user,current_user')).rows[0];
  verify(sessionRole.session_user===sessionRole.current_user&&
    sessionRole.session_user.startsWith('ozzyl_session_qa_'),
    'actual restricted session-writer LOGIN authority');
  const ctrlRole=(await control.query('SELECT session_user,current_user')).rows[0];
  verify(ctrlRole.session_user===ctrlRole.current_user&&
    ctrlRole.session_user.startsWith('ozzyl_control_qa_'),
    'actual restricted auth-control LOGIN authority');

  // Verify EFFECTIVE privileges of authenticated PostgreSQL login sessions,
  // including inheritance and SET/ADMIN capabilities, not only source ACL.
  const effectiveRole=async client=>(await client.query(`
    SELECT session_user,current_user,
      r.rolcanlogin,r.rolsuper,r.rolbypassrls,r.rolcreaterole,
      r.rolcreatedb,r.rolreplication,
      has_table_privilege(current_user,'public.sessions','SELECT') AS can_read,
      has_table_privilege(current_user,'public.sessions','DELETE') AS can_delete,
      has_any_column_privilege(current_user,'public.sessions','INSERT') AS can_insert,
      pg_has_role(session_user,'ozzyl_auth_control_writer','USAGE') AS control_usage,
      pg_has_role(session_user,'ozzyl_auth_control_writer','SET') AS control_set,
      pg_has_role(session_user,'ozzyl_auth_session_writer','USAGE') AS session_usage,
      pg_has_role(session_user,'ozzyl_auth_session_writer','SET') AS session_set,
      pg_has_role(session_user,'ozzyl_consent_writer','MEMBER') AS consent_member
    FROM pg_roles r WHERE r.rolname=session_user
  `)).rows[0];
  const eApp=await effectiveRole(app),eSession=await effectiveRole(writer),
    eControl=await effectiveRole(control);
  for(const e of [eApp,eSession,eControl]){
    verify(e.current_user===e.session_user&&e.rolcanlogin===true&&
      e.rolsuper===false&&e.rolbypassrls===false&&e.rolcreaterole===false&&
      e.rolcreatedb===false&&e.rolreplication===false,
      'actual LOGIN not owner/superuser/BYPASSRLS/CREATEROLE');
    verify(e.control_set===false&&e.session_set===false&&e.consent_member===false,
      'actual LOGIN cannot SET privileged roles or inherit Consent');
  }
  verify(eApp.can_read===true&&eApp.can_delete===false&&eApp.can_insert===false&&
    eApp.control_usage===false&&eApp.session_usage===false,
    'effective ordinary login session read-only, no protected group inheritance');
  verify(eSession.can_read===false&&eSession.can_delete===false&&
    eSession.can_insert===true&&eSession.control_usage===false&&
    eSession.session_usage===true,
    'effective limited Session Writer INSERT, no read/delete or control');
  verify(eControl.can_read===true&&eControl.can_delete===true&&
    eControl.can_insert===false&&eControl.session_usage===false&&
    eControl.control_usage===true,
    'effective Auth Control DELETE, no session mint or issuer inheritance');

  const cookieDigest=v=>createHash('sha256').update(v).digest('hex');
  const logout=await request('POST','/api/auth/logout',a,{});
  verify(logout.statusCode===200,'real logout through trusted Auth Control');
  verify((await request('GET',root+'/'+ownerId,a)).statusCode===401,
    'revoked bearer blocked on real G12 HTTP route');
  verify((await observe(a,shopA)).length===0,
    'revoked bearer cannot bypass G12 SQL RLS with stale cookie or fake role');
  let denied=0;
  for(const role of ['ozzyl_auth_control_writer','ozzyl_auth_session_writer',
    'ozzyl_consent_writer','ozzyl_dealer_platform']){
    let code='';
    try{await app.query('SET ROLE '+role);}catch(e){code=e.code??'';}
    assert.equal(code,'42501','cannot SET ROLE '+role);denied++;checks++;negativeChecks++;
  }
  for(const command of [
    'SET SESSION AUTHORIZATION ozzyl_owner',
    'GRANT ozzyl_auth_control_writer TO ozzyl_app',
    "DELETE FROM sessions WHERE token_hash='unknown'",
    "UPDATE memberships SET role='OWNER' WHERE shop_id='00000000-0000-0000-0000-000000000000'",
    "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES('bad','00000000-0000-0000-0000-000000000000',now())"
  ]){
    let code='';
    try{await app.query(command);}catch(e){code=e.code??'';}
    assert.equal(code,'42501','generic SQL privilege impersonation: '+command);
    denied++;checks++;negativeChecks++;
  }
  const expiredToken=randomBytes(32).toString('base64url');
  await writer.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()-interval '1 minute')",
    [cookieDigest(expiredToken),ownerA]);
  verify((await request('GET',root,expiredToken)).statusCode===401,
    'expired real PostgreSQL session rejected over G12 HTTP');
  verify((await observe(expiredToken,shopA)).length===0,
    'expired bearer rejected by G12 SQL proof');

  // The second Cashier can still authenticate; revoking membership is not
  // merely cookie deletion. An unexpired session must lose G12 access.
  await control.query('UPDATE memberships SET active=false WHERE shop_id=$1 AND user_id=$2',
    [shopA,cashierA]);
  verify((await request('GET',root,c)).statusCode===403,
    'active cookie with revoked cashier membership denied at HTTP');
  verify((await observe(c,shopA)).length===0,
    'revoked cashier membership denied by SQL even if bearer has not expired');

  const integrity=(await db.scopedTx(shopA,async tx=>{
    await tx.query("SELECT set_config('app.g12_bearer_token',$1,true)",[b]);
    const result=await tx.query(
      'SELECT count(*)::int AS n FROM commerce_held_carts WHERE shop_id=$1',[shopA]);
    return result.rows[0].n;
  }));
  verify(integrity===0,'account switch cookie cannot access former shop SQL drafts');
  assert.equal(positiveChecks+negativeChecks,checks,'reported security check counts must be exact');
  return {checks,positiveChecks,negativeChecks,privilegeEscalationsDenied:denied,
    ownerDraftId:ownerId,cashierDraftId:cashierId,
    results:{g12OwnerCashierRealHttp:true,g12CrossShopRealHttp:true,
      g12CsrfAndOriginDenied:true,g12FakeRoleHeadersDenied:true,
      g12ForgedGucSqlDenied:true,g12RevokedSessionHttpAndRlsDenied:true,
      g12RevokedMembershipHttpAndRlsDenied:true,g12ExpiredSessionHttpAndRlsDenied:true,
      g12AccountSwitchDenied:true,actualRestrictedLoginProof:true,
      genericRoleEscalationAttemptsDenied:true}};
}
