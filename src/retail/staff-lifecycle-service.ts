import {createHash} from 'node:crypto';
import type {PoolClient} from 'pg';
import nodemailer from 'nodemailer';
import {Resend} from 'resend';
import {pool,scopedTx} from '../db.js';
import {scopedAuthControlTx} from '../auth-control-db.js';
import {config} from '../config.js';
import {hashIdentityToken,issueIdentityToken,useIdentityToken} from '../identity.js';
import {sendIdentityMail} from '../mail.js';
import type {LifecycleTransition,StaffLifecycleRow,StaffLifecycleStatus} from './staff-lifecycle-schema.js';

export class StaffLifecycleError extends Error {
  constructor(public readonly statusCode:number,public readonly code:string,message:string){super(message);}
}
const fail=(status:number,code:string,message:string):never=>{
  throw new StaffLifecycleError(status,code,message);
};

type TargetRow={
  id:string; email:string;display_name:string; role:'OWNER'|'CASHIER';
  active:boolean; invite_revoked_at:Date|null; email_verified_at:Date|null;
  password_hash:string;
};
const actionName='STAFF_REACTIVATION_REQUESTED';

async function assertOwner(tx:PoolClient,shopId:string,actorId:string,mutation=false){
  const result=await tx.query(
    "SELECT m.active,m.role,s.name,s.active_until,s.subscription_mode,s.subscription_disabled_at FROM memberships m JOIN shops s ON s.id=m.shop_id WHERE m.shop_id=$1 AND m.user_id=$2 FOR SHARE OF m",
    [shopId,actorId]);
  const row=result.rows[0];
  if(!row||row.active!==true||row.role!=='OWNER')fail(403,'FORBIDDEN','শুধু এই দোকানের Owner কাজটি করতে পারবেন');
  if(mutation && (row.subscription_disabled_at ||
    (row.subscription_mode!=='ONGOING'&&new Date(row.active_until).getTime()<=Date.now())))
    fail(403,'SUBSCRIPTION_EXPIRED','দোকানের সাবস্ক্রিপশন সক্রিয় নয়');
  return String(row.name);
}
async function lockTarget(tx:PoolClient,shopId:string,userId:string):Promise<TargetRow>{
  const result=await tx.query(
    "SELECT u.id,u.email,u.display_name,u.email_verified_at,u.password_hash,m.role,m.active,m.invite_revoked_at FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.shop_id=$1 AND m.user_id=$2 FOR UPDATE OF m",
    [shopId,userId]);
  if(!result.rowCount)fail(404,'STAFF_NOT_FOUND','এই দোকানে কর্মী পাওয়া যায়নি');
  if(result.rows[0].role!=='CASHIER')fail(409,'OWNER_PROTECTED','Owner-এর membership পরিবর্তন করা যাবে না');
  return result.rows[0] as TargetRow;
}
async function lockUserAndRevokeSessions(tx:PoolClient,userId:string){
  // FOR UPDATE on users serializes session FK KEY SHARE checks while the
  // transaction deletes sessions. Login created before commit is invalidated;
  // login created afterwards is a genuinely fresh authentication.
  const locked=await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[userId]);
  if(!locked.rowCount)fail(404,'STAFF_NOT_FOUND','কর্মী পাওয়া যায়নি');
  await tx.query('DELETE FROM sessions WHERE user_id=$1',[userId]);
}
async function revokeInvites(tx:PoolClient,shopId:string,userId:string){
  await tx.query(
    "UPDATE identity_tokens SET used_at=now() WHERE shop_id=$1 AND user_id=$2 AND purpose='STAFF_INVITE' AND used_at IS NULL",
    [shopId,userId]);
}
async function audit(tx:PoolClient,shopId:string,actorId:string,action:string,targetId:string,
  detail:Record<string,unknown>){
  await tx.query(
    'INSERT INTO audit_events(shop_id,user_id,action,target_id,detail) VALUES($1,$2,$3,$4,$5::jsonb)',
    [shopId,actorId,action,targetId,JSON.stringify(detail)]);
}
function statusFor(item:TargetRow):StaffLifecycleStatus{
  if(item.active&&!item.invite_revoked_at)return 'ACTIVE';
  if(!item.email_verified_at && item.password_hash==='!INVITED!')
    return item.invite_revoked_at?'INVITATION_REVOKED':'PENDING_INVITATION';
  return 'DISABLED';
}
async function outstandingReactivation(tx:PoolClient,shopId:string,userId:string){
  const result=await tx.query(
    "SELECT t.token_hash,t.created_at FROM identity_tokens t JOIN audit_events a ON a.shop_id=t.shop_id AND a.target_id=t.user_id AND a.action=$3 AND a.detail->>'tokenHash'=t.token_hash WHERE t.shop_id=$1 AND t.user_id=$2 AND t.purpose='STAFF_INVITE' AND t.used_at IS NULL AND t.expires_at>now() ORDER BY t.created_at DESC LIMIT 1",
    [shopId,userId,actionName]);
  return result.rows[0] as {token_hash:string;created_at:Date}|undefined;
}
export async function listStaffLifecycle(shopId:string,ownerId:string):Promise<{staff:StaffLifecycleRow[]}>{
  return scopedTx(shopId,async tx=>{
    await assertOwner(tx,shopId,ownerId);
    const result=await tx.query(
      "SELECT u.id,u.display_name,u.email,u.email_verified_at,u.password_hash,m.role,m.active,m.invite_revoked_at,EXISTS(SELECT 1 FROM google_identities g WHERE g.user_id=u.id) AS google_connected, EXISTS(SELECT 1 FROM identity_tokens t JOIN audit_events a ON a.shop_id=t.shop_id AND a.target_id=t.user_id AND a.action=$2 AND a.detail->>'tokenHash'=t.token_hash WHERE t.shop_id=m.shop_id AND t.user_id=m.user_id AND t.purpose='STAFF_INVITE' AND t.used_at IS NULL AND t.expires_at>now()) AS pending_restore FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.shop_id=$1 ORDER BY u.display_name,u.id",
      [shopId,actionName]);
    return {staff:result.rows.map(row=>{
      const basic=statusFor(row as TargetRow);
      return {id:row.id,displayName:row.display_name,email:row.email,
        role:row.role,status:basic==='DISABLED'&&row.pending_restore?'PENDING_REACTIVATION':basic,
        googleConnected:row.google_connected} as StaffLifecycleRow;
    })};
  });
}
export async function disableCashier(shopId:string,ownerId:string,userId:string,reason:string):Promise<LifecycleTransition>{
  return scopedAuthControlTx(shopId,async tx=>{
    await assertOwner(tx,shopId,ownerId,true);
    const target=await lockTarget(tx,shopId,userId);
    const before=statusFor(target);
    if(before==='DISABLED'||before==='INVITATION_REVOKED'){
      // A second disable also cancels an outstanding reactivation request.
      const pending=await outstandingReactivation(tx,shopId,userId);
      await lockUserAndRevokeSessions(tx,userId);
      await revokeInvites(tx,shopId,userId);
      if(pending)await audit(tx,shopId,ownerId,'STAFF_REACTIVATION_CANCELLED',userId,{
        reason,previousState:'PENDING_REACTIVATION',newState:before,sessionsRevoked:true
      });
      return {userId,status:before,replayed:!pending,requiresFreshLogin:true};
    }
    await lockUserAndRevokeSessions(tx,userId);
    await tx.query(
      "UPDATE memberships SET active=false,invite_revoked_at=now() WHERE shop_id=$1 AND user_id=$2 AND role='CASHIER'",
      [shopId,userId]);
    await revokeInvites(tx,shopId,userId);
    const after=target.email_verified_at?'DISABLED':'INVITATION_REVOKED';
    await audit(tx,shopId,ownerId,'STAFF_DISABLED',userId,{reason,previousState:before,newState:after,
      sessionsRevoked:true});
    return {userId,status:after,replayed:false,requiresFreshLogin:true};
  });
}

// The existing STAFF_INVITE token table is deliberately reused. A reactivation
// token cannot be accepted by the legacy invitation endpoint: revoked_at stays
// non-NULL, and the existing user's verified password/Google identity is intact.
export async function requestReactivation(shopId:string,ownerId:string,userId:string,reason:string):Promise<LifecycleTransition>{
  const value=await scopedAuthControlTx(shopId,async tx=>{
    const shopName=await assertOwner(tx,shopId,ownerId,true);
    const target=await lockTarget(tx,shopId,userId);
    if(target.active)fail(409,'ALREADY_ACTIVE','কর্মী ইতিমধ্যে সক্রিয় আছেন');
    if(!target.email_verified_at || target.password_hash==='!INVITED!')
      fail(409,'INVITE_REQUIRED','প্রথমে কর্মীর প্রাথমিক আমন্ত্রণ সম্পন্ন করতে হবে');
    const prior=await outstandingReactivation(tx,shopId,userId);
    if(prior&&Date.now()-new Date(prior.created_at).getTime()<60_000)
      return {replayed:true,email:target.email,shopName,token:''};
    // An older directly-disabled row may have no revocation marker; repair it
    // while it is still inactive without ever authorizing a session.
    if(!target.invite_revoked_at)await tx.query(
      "UPDATE memberships SET invite_revoked_at=now() WHERE shop_id=$1 AND user_id=$2 AND active=false",
      [shopId,userId]);
    await lockUserAndRevokeSessions(tx,userId);
    await revokeInvites(tx,shopId,userId);
    const token=await issueIdentityToken(tx,userId,'STAFF_INVITE',shopId);
    await audit(tx,shopId,ownerId,actionName,userId,{
      reason,previousState:'DISABLED',newState:'PENDING_REACTIVATION',
      tokenHash:hashIdentityToken(token),sessionsRevoked:true
    });
    return {replayed:false,email:target.email,shopName,token};
  });
  if(!value.replayed){
    try{await sendReactivationMail(value.email,value.token,value.shopName);}
    catch{
      // A failed mail send must not leave an apparently deliverable challenge.
      await scopedAuthControlTx(shopId,tx=>tx.query(
        "UPDATE identity_tokens SET used_at=now() WHERE token_hash=$1 AND used_at IS NULL",
        [hashIdentityToken(value.token)]));
      fail(503,'MAIL_UNAVAILABLE','পুনরায় সক্রিয়করণের ইমেইল পাঠানো যায়নি; আবার চেষ্টা করুন');
    }
  }
  return {userId,status:'PENDING_REACTIVATION',replayed:value.replayed,
    emailSent:!value.replayed,requiresFreshLogin:true};
}
export async function reissueCashierInvitation(shopId:string,ownerId:string,userId:string,reason:string):Promise<LifecycleTransition>{
  const value=await scopedAuthControlTx(shopId,async tx=>{
    const shopName=await assertOwner(tx,shopId,ownerId,true);
    const target=await lockTarget(tx,shopId,userId);
    if(target.active||target.email_verified_at||target.password_hash!=='!INVITED!')
      fail(409,'NOT_PENDING_INVITATION','এটি নতুন Cashier-এর Pending Invitation নয়');
    const recent=await tx.query(
      "SELECT 1 FROM identity_tokens WHERE shop_id=$1 AND user_id=$2 AND purpose='STAFF_INVITE' AND used_at IS NULL AND expires_at>now() AND created_at>now()-interval '60 seconds' LIMIT 1",
      [shopId,userId]);
    if(recent.rowCount)fail(429,'RETRY_TOO_SOON','এক মিনিট পরে আবার আমন্ত্রণ পাঠান');
    const before=statusFor(target);
    await revokeInvites(tx,shopId,userId);
    await tx.query(
      "UPDATE memberships SET invite_revoked_at=NULL WHERE shop_id=$1 AND user_id=$2 AND active=false",
      [shopId,userId]);
    const token=await issueIdentityToken(tx,userId,'STAFF_INVITE',shopId);
    await audit(tx,shopId,ownerId,'STAFF_INVITATION_REISSUED',userId,{
      reason,previousState:before,newState:'PENDING_INVITATION'});
    return {email:target.email,shopName,token};
  });
  try{await sendIdentityMail(value.email,value.token,'invite',value.shopName);}
  catch{
    await scopedAuthControlTx(shopId,tx=>tx.query(
      "UPDATE identity_tokens SET used_at=now() WHERE token_hash=$1 AND used_at IS NULL",
      [hashIdentityToken(value.token)]));
    fail(503,'MAIL_UNAVAILABLE','ইমেইল পাঠানো যায়নি; আবার চেষ্টা করুন');
  }
  return {userId,status:'PENDING_INVITATION',replayed:false,emailSent:true};
}
export async function acceptCashierReactivation(token:string){
  const tokenHash=hashIdentityToken(token);
  const preview=await pool.query(
    "SELECT user_id,shop_id FROM identity_tokens WHERE token_hash=$1 AND purpose='STAFF_INVITE'",
    [tokenHash]);
  const row=preview.rows[0];
  if(!row?.shop_id)fail(422,'INVALID_TOKEN','এই লিংকটি অবৈধ বা মেয়াদ শেষ');
  const shopId=row.shop_id as string,userId=row.user_id as string;
  return scopedAuthControlTx(shopId,async tx=>{
    const member=await lockTarget(tx,shopId,userId);
    if(member.active||!member.invite_revoked_at||!member.email_verified_at||member.password_hash==='!INVITED!')
      fail(422,'INVALID_TOKEN','এই আমন্ত্রণটি আর কার্যকর নেই');
    const proof=await tx.query(
      "SELECT a.user_id,a.detail FROM audit_events a WHERE a.shop_id=$1 AND a.target_id=$2 AND a.action=$3 AND a.detail->>'tokenHash'=$4 ORDER BY a.created_at DESC LIMIT 1",
      [shopId,userId,actionName,tokenHash]);
    if(!proof.rowCount)fail(422,'INVALID_TOKEN','এটি পুনরায় সক্রিয়করণের লিংক নয়');
    const requested=proof.rows[0];
    const consumed=await useIdentityToken(tx,token,'STAFF_INVITE');
    if(!consumed||consumed.shopId!==shopId||consumed.userId!==userId)
      fail(422,'INVALID_TOKEN','লিংকটি ব্যবহৃত হয়েছে বা মেয়াদ শেষ');
    // Locking the user row before session deletion fences concurrent new
    // sessions even for users sharing the same identity in multiple shops.
    await lockUserAndRevokeSessions(tx,userId);
    await revokeInvites(tx,shopId,userId);
    const changed=await tx.query(
      "UPDATE memberships SET active=true,invite_revoked_at=NULL WHERE shop_id=$1 AND user_id=$2 AND role='CASHIER' AND active=false RETURNING user_id",
      [shopId,userId]);
    if(!changed.rowCount)fail(409,'STALE_STATE','অ্যাকাউন্টের অবস্থা পরিবর্তিত হয়েছে');
    await audit(tx,shopId,userId,'STAFF_REACTIVATION_ACCEPTED',userId,{
      reason:requested.detail.reason,previousState:'PENDING_REACTIVATION',newState:'ACTIVE',
      requestedBy:requested.user_id,sessionsRevoked:true
    });
    return {ok:true,shopId,status:'ACTIVE' as const,requiresFreshLogin:true};
  });
}
async function sendReactivationMail(email:string,token:string,shopName:string){
  // The existing mail helper only supports initial invite/password-reset.
  // Reactivation must use a distinct fragment to avoid the legacy password
  // setup handler, which intentionally rejects previously verified accounts.
  const url=config.appOrigin+'/#reactivate='+encodeURIComponent(token);
  const message='Your cashier access to '+shopName+' can be restored. Open this single-use link within 24 hours to accept. You must sign in again afterwards.\n\n'+url+'\n\nIf you did not expect this, ignore the message.';
  if(config.emailProvider==='resend'){
    if(!config.resendApiKey?.startsWith('re_')||!config.resendFrom)
      throw new Error('Reactivation mail provider is not configured');
    const key=createHash('sha256').update('ozzyl-reactivation-v1\0'+email+'\0'+token).digest('hex');
    const result=await new Resend(config.resendApiKey).emails.send({
      from:config.resendFrom,to:[email],subject:'Ozzyl Billing: Restore cashier access',text:message
    },{idempotencyKey:key});
    if(result.error)throw new Error('Reactivation mail rejected');
    return;
  }
  const target=new URL(config.smtpUrl);
  const secure=target.protocol==='smtps:';
  const transport=nodemailer.createTransport({
    host:target.hostname,port:Number(target.port||(secure?465:587)),secure,
    requireTLS:config.production&&!secure,
    auth:target.username?{user:decodeURIComponent(target.username),pass:decodeURIComponent(target.password)}:undefined,
    connectionTimeout:5000,greetingTimeout:5000,socketTimeout:10000
  });
  try{
    await transport.sendMail({from:config.smtpFrom,to:email,subject:'Ozzyl Billing: Restore cashier access',
      text:message,headers:{'X-Auto-Response-Suppress':'All'}});
  }finally{transport.close();}
}
