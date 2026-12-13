import type {FastifyInstance,FastifyRequest} from 'fastify';
import {randomBytes,timingSafeEqual,randomUUID,createHash} from 'node:crypto';
import {z} from 'zod';
import {businessFocusSchema} from '../shared/business-focus-contract.js';
import {pool} from './db.js';
import {authControlClient} from './auth-control-db.js';
import {config} from './config.js';
import {actorFromRequest,createSession} from './auth.js';
import {issueIdentityToken} from './identity.js';
import {sendIdentityMail} from './mail.js';
import {verifyGoogleIdToken,validGoogleClientId,type GoogleIdentity} from './google-identity.js';

export class GoogleAuthError extends Error {
  constructor(public statusCode:number,public code:string,message:string){super(message);}
}
const reject=(status:number,code:string,message:string):never=>{throw new GoogleAuthError(status,code,message);};
const cookieKey='ozzyl_google_nonce';
const cookiePath='/api/auth/google';
const tokenSchema=z.object({credential:z.string().min(100).max(8192),
  shopName:z.string().trim().min(2).max(100).optional(),businessFocus:businessFocusSchema.optional()});
const configSchema=z.object({clientId:z.string().trim().max(255).refine(validGoogleClientId),
  reason:z.string().trim().min(8).max(300)});
type Check=(assertion:string,audience:string)=>Promise<GoogleIdentity>;

export async function registerGoogleAuthRoutes(app:FastifyInstance,verify:Check=verifyGoogleIdToken){
  const hashNonce=(value:string)=>createHash('sha256').update(value).digest('hex');
  async function consumeNonce(request:FastifyRequest){
    const value=request.cookies[cookieKey];
    if(!value)throw new GoogleAuthError(403,'GOOGLE_NONCE_INVALID','Google সাইন-ইন সেশন শেষ');
    const record=await pool.query(
      'UPDATE google_auth_nonces SET consumed_at=now() WHERE nonce_hash=$1 AND consumed_at IS NULL AND expires_at>now() RETURNING nonce_hash',
      [hashNonce(value)]);
    if(!record.rowCount)reject(403,'GOOGLE_NONCE_REPLAY','Google সাইন-ইন আগেই ব্যবহার হয়েছে; পেজ রিফ্রেশ করে আবার চেষ্টা করুন');
  }
  async function configuredClient(){
    const r=await pool.query('SELECT google_client_id FROM platform_settings WHERE singleton_id=1');
    const id=String(r.rows[0]?.google_client_id??'');
    if(!id||!validGoogleClientId(id))reject(503,'GOOGLE_NOT_CONFIGURED','Google লগইন এখনো চালু হয়নি');
    return id;
  }
  async function proof(request:FastifyRequest,assertion:string){
    const clientId=await configuredClient();
    let identity:GoogleIdentity;
    try{identity=await verify(assertion,clientId);}
    catch{throw new GoogleAuthError(401,'GOOGLE_TOKEN_INVALID','Google যাচাই ব্যর্থ। আবার Google দিয়ে চেষ্টা করুন');}
    const nonce=request.cookies[cookieKey];
    if(!nonce)throw new GoogleAuthError(403,'GOOGLE_NONCE_INVALID','Google সাইন-ইন সেশন শেষ');
    if(typeof identity.nonce!=='string'||nonce.length!==identity.nonce.length||
      !timingSafeEqual(Buffer.from(nonce),Buffer.from(identity.nonce)))
      reject(403,'GOOGLE_NONCE_INVALID','Google সাইন-ইন সেশন শেষ। পেজ রিফ্রেশ করে আবার চেষ্টা করুন');
    if(!identity.emailVerified)reject(403,'GOOGLE_EMAIL_UNVERIFIED','Google ইমেইল যাচাই করা নেই');
    const pending=await pool.query('SELECT 1 FROM google_auth_nonces WHERE nonce_hash=$1 AND consumed_at IS NULL AND expires_at>now()',
      [hashNonce(nonce)]);
    if(!pending.rowCount)reject(403,'GOOGLE_NONCE_REPLAY','Google সাইন-ইন সেশন শেষ');
    return identity;
  }
  app.get('/api/auth/google/nonce',{config:{rateLimit:{max:15,timeWindow:'1 minute'}}},async(_req,reply)=>{
    await configuredClient();
    const nonce=randomBytes(32).toString('base64url');
    await pool.query("INSERT INTO google_auth_nonces(nonce_hash,expires_at) VALUES($1,now()+interval '10 minutes')",[hashNonce(nonce)]);
    if((randomBytes(1)[0]&31)===0){
      await pool.query("DELETE FROM google_auth_nonces WHERE expires_at<now()-interval '1 day'");
    }
    reply.header('cache-control','no-store');
    reply.setCookie(cookieKey,nonce,{path:cookiePath,maxAge:10*60,httpOnly:true,
      secure:config.production,sameSite:'strict'});
    return {nonce};
  });
  app.post('/api/auth/google',{config:{rateLimit:{max:15,timeWindow:'1 minute'}}},async(request,reply)=>{
    const input=tokenSchema.parse(request.body);
    const identity=await proof(request,input.credential);
    const linked=await pool.query('SELECT g.user_id,u.email_verified_at,u.email FROM google_identities g JOIN users u ON u.id=g.user_id WHERE g.google_sub=$1',[identity.sub]);
    if(linked.rowCount){
      const account=linked.rows[0];
      if(!account.email_verified_at)reject(403,'VERIFY_EMAIL_REQUIRED','আপনার ইমেইলে পাঠানো Ozzyl verification link খুলুন');
      const privileged=await pool.query('SELECT 1 FROM platform_admins WHERE user_id=$1 AND enabled=true',[account.user_id]);
      if(privileged.rowCount)reject(403,'GOOGLE_ADMIN_RESTRICTED','Super Admin-এ আগের নিরাপদ লগইন ব্যবহার করুন');
      await consumeNonce(request);
      await pool.query('UPDATE google_identities SET last_login_at=now() WHERE google_sub=$1',[identity.sub]);
      reply.clearCookie(cookieKey,{path:cookiePath});
      await createSession(account.user_id,reply);
      return {ok:true,created:false};
    }
    if(!config.signupEnabled)reject(403,'SIGNUP_NOT_READY','নতুন দোকান নিবন্ধন এখন বন্ধ');
    const current=await pool.query('SELECT id FROM users WHERE email=$1',[identity.email]);
    if(current.rowCount)reject(409,'GOOGLE_LINK_REQUIRED','এই ইমেইলে অ্যাকাউন্ট আছে। আগে ইমেইল-পাসওয়ার্ড দিয়ে লগইন করে Google যুক্ত করুন');
    if(!input.shopName)reject(409,'SHOP_NAME_REQUIRED','নতুন দোকানের নাম দিন');
    await consumeNonce(request);
    const client=await authControlClient();
    let userId='';let verifyToken='';let requiresVerification=false;
    try{
      await client.query('BEGIN');
      const user=await client.query(
        "INSERT INTO users(email,display_name,password_hash,email_verified_at) VALUES($1,$2,'!GOOGLE_ONLY!',CASE WHEN $3::boolean THEN now() ELSE NULL END) RETURNING id",
        [identity.email,identity.name,identity.authoritative]);
      userId=user.rows[0].id;
      await client.query('INSERT INTO google_identities(google_sub,user_id,email_at_link) VALUES($1,$2,$3)',
        [identity.sub,userId,identity.email]);
      const policy=await client.query('SELECT trial_days FROM platform_settings WHERE singleton_id=1');
      const trialDays=Number(policy.rows[0].trial_days);
      const slug='shop-'+randomUUID().replaceAll('-','').slice(0,18);
      const shop=await client.query(
        "INSERT INTO shops(slug,name,owner_user_id,active_until,trial_days_granted,business_focus) VALUES($1,$2,$3,now()+$4::int*interval '1 day',$4,$5) RETURNING id",
        [slug,input.shopName,userId,trialDays,input.businessFocus??'GENERAL']);
      await client.query("INSERT INTO memberships(shop_id,user_id,role) VALUES($1,$2,'OWNER')",
        [shop.rows[0].id,userId]);
      if(!identity.authoritative){
        requiresVerification=true;
        verifyToken=await issueIdentityToken(client,userId,'VERIFY_EMAIL',shop.rows[0].id);
      }
      await client.query('COMMIT');
    }catch(e){
      await client.query('ROLLBACK').catch(()=>undefined);
      if((e as {code?:string}).code==='23505')
        reject(409,'GOOGLE_LINK_REQUIRED','ইমেইল বা Google অ্যাকাউন্ট ইতিমধ্যে ব্যবহার করা হয়েছে');
      throw e;
    }finally{client.release();}
    reply.clearCookie(cookieKey,{path:cookiePath});
    if(requiresVerification){
      try{await sendIdentityMail(identity.email,verifyToken,'verify');}
      catch{reject(503,'MAIL_UNAVAILABLE','Ozzyl ইমেইল যাচাই মেইল পাঠানো যায়নি; আবার পাঠান');}
      return reply.code(201).send({created:true,requiresVerification:true,email:identity.email});
    }
    await createSession(userId,reply);
    return reply.code(201).send({ok:true,created:true});
  });
  app.post('/api/auth/google/link',{config:{rateLimit:{max:8,timeWindow:'1 hour'}}},async(request,reply)=>{
    const actor=await actorFromRequest(request);
    if(!actor)throw new GoogleAuthError(401,'NOT_AUTHENTICATED','লগইন করুন');
    const admin=await pool.query('SELECT 1 FROM platform_admins WHERE user_id=$1 AND enabled=true',[actor.id]);
    if(admin.rowCount)reject(403,'GOOGLE_ADMIN_RESTRICTED','Super Admin-এর Google link চালু নয়');
    const input=tokenSchema.pick({credential:true}).parse(request.body);
    const identity=await proof(request,input.credential);
    if(identity.email!==actor.email)reject(409,'GOOGLE_EMAIL_MISMATCH','আপনার বর্তমান ইমেইল ও Google ইমেইল একই হতে হবে');
    await consumeNonce(request);
    const client=await authControlClient();
    try{
      await client.query('BEGIN');
      const owner=await client.query('SELECT id FROM users WHERE id=$1 AND email_verified_at IS NOT NULL FOR UPDATE',[actor.id]);
      if(!owner.rowCount)reject(403,'EMAIL_UNVERIFIED','প্রথমে ইমেইল যাচাই করুন');
      const pre=await client.query('SELECT user_id,google_sub FROM google_identities WHERE google_sub=$1 OR user_id=$2',
        [identity.sub,actor.id]);
      if(pre.rowCount&&pre.rows.some(x=>x.user_id!==actor.id||x.google_sub!==identity.sub))
        reject(409,'GOOGLE_ALREADY_LINKED','এই Google account অন্য অ্যাকাউন্টে যুক্ত আছে');
      if(!pre.rowCount){
        await client.query('INSERT INTO google_identities(google_sub,user_id,email_at_link) VALUES($1,$2,$3)',
          [identity.sub,actor.id,identity.email]);
      }
      await client.query('COMMIT');
    }catch(e){
      await client.query('ROLLBACK').catch(()=>undefined);
      if((e as {code?:string}).code==='23505')reject(409,'GOOGLE_ALREADY_LINKED','Google account ইতিমধ্যে যুক্ত আছে');
      throw e;
    }finally{client.release();}
    reply.clearCookie(cookieKey,{path:cookiePath});
    return {ok:true};
  });
  async function requireAdmin(request:FastifyRequest){
    const actor=await actorFromRequest(request);
    if(!actor)throw new GoogleAuthError(401,'NOT_AUTHENTICATED','লগইন করুন');
    const result=await pool.query('SELECT 1 FROM platform_admins WHERE user_id=$1 AND enabled=true',[actor.id]);
    if(!result.rowCount)reject(403,'FORBIDDEN','শুধু Super Admin পরিবর্তন করতে পারবেন');
    return actor;
  }
  app.get('/api/platform/google-config',async request=>{
    await requireAdmin(request);
    const r=await pool.query('SELECT google_client_id,updated_at FROM platform_settings WHERE singleton_id=1');
    return {clientId:r.rows[0].google_client_id,enabled:!!r.rows[0].google_client_id,updatedAt:r.rows[0].updated_at};
  });
  app.put('/api/platform/google-config',async request=>{
    const actor=await requireAdmin(request);
    const input=configSchema.parse(request.body);
    const key=request.headers['idempotency-key'];
    if(typeof key!=='string'||!/^[A-Za-z0-9_-]{16,100}$/.test(key))
      reject(422,'IDEMPOTENCY_REQUIRED','নিরাপদ রিকোয়েস্ট আইডি দিন');
    const hash=createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const client=await authControlClient();
    try{
      await client.query('BEGIN');
      const old=await client.query('SELECT google_client_id FROM platform_settings WHERE singleton_id=1 FOR UPDATE');
      const prev=await client.query('SELECT request_hash,new_client_id FROM platform_google_config_audit WHERE request_key=$1',[key]);
      if(prev.rowCount){
        if(prev.rows[0].request_hash!==hash)reject(409,'IDEMPOTENCY_MISMATCH','আগের অনুরোধে ভিন্ন তথ্য');
        await client.query('COMMIT');
        return {clientId:prev.rows[0].new_client_id,enabled:!!prev.rows[0].new_client_id,replayed:true};
      }
      await client.query('UPDATE platform_settings SET google_client_id=$1,updated_at=now(),updated_by=$2 WHERE singleton_id=1',
        [input.clientId,actor.id]);
      await client.query('INSERT INTO platform_google_config_audit(actor_user_id,request_key,request_hash,old_client_id,new_client_id,reason) VALUES($1,$2,$3,$4,$5,$6)',
        [actor.id,key,hash,old.rows[0].google_client_id,input.clientId,input.reason]);
      await client.query('COMMIT');
      return {clientId:input.clientId,enabled:!!input.clientId,replayed:false};
    }catch(e){await client.query('ROLLBACK').catch(()=>undefined);throw e;}
    finally{client.release();}
  });
}
