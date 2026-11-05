/**
 * One-time platform-only operator onboarding. Host operator authorization required.
 * Run inside the dedicated compose 'migrate' container with a read-only script mount.
 * The chosen credential is read ONLY from stdin, never from arguments/files/logs.
 * Creation is PENDING EMAIL VERIFICATION; session auth rejects unverified users.
 */
import {readFileSync} from 'node:fs';
import {randomBytes,createHash} from 'node:crypto';
import pg from 'pg';
import argon2 from 'argon2';
import {Resend} from 'resend';

const target='contact@ozzyl.com';
if(process.env.NODE_ENV!=='production'||!process.env.DATABASE_OWNER_URL||
   !process.env.APP_ORIGIN?.startsWith('https://')||
   !process.env.RESEND_API_KEY?.startsWith('re_')||!process.env.RESEND_FROM)
  throw new Error('Refusing operator bootstrap outside configured production migrate container');
if(!process.argv.includes('--execute'))
  throw new Error('Explicit --execute required for one-time operator bootstrap');
const password=readFileSync(process.stdin.fd,'utf8').replace(/\r?\n$/,'');
if(password.length<10||password.length>128)
  throw new Error('Credential length must be between 10 and 128 characters');

const token=randomBytes(32).toString('base64url');
const tokenHash=createHash('sha256').update(token).digest('hex');
const hashed=await argon2.hash(password,{type:argon2.argon2id});
const db=new pg.Client({connectionString:process.env.DATABASE_OWNER_URL,connectionTimeoutMillis:8000});
try{
  await db.connect();
  await db.query('BEGIN');
  const existing=await db.query('SELECT 1 FROM users WHERE lower(email)=$1 FOR UPDATE',[target]);
  if(existing.rowCount)throw new Error('Account already exists; refusing to overwrite its credential');
  const u=await db.query(
    'INSERT INTO users(email,display_name,password_hash) VALUES($1,$2,$3) RETURNING id',
    [target,'Ozzyl Platform Administrator',hashed]
  );
  const uid=u.rows[0].id;
  await db.query(
    'INSERT INTO platform_admins(user_id,enabled,note) VALUES($1,true,$2)',
    [uid,'Owner-authorized standalone Platform Admin; login gated on email verification']
  );
  await db.query(
    "INSERT INTO identity_tokens(token_hash,user_id,shop_id,purpose,expires_at) VALUES($1,$2,NULL,'VERIFY_EMAIL',now()+interval '24 hours')",
    [tokenHash,uid]
  );
  await db.query('COMMIT');
}catch(e){
  await db.query('ROLLBACK').catch(()=>undefined);
  throw e;
}finally{await db.end().catch(()=>undefined);}
// One-time verification link is delivered only to the specified mailbox;
// no token, plaintext credential or API key is written to stdout/stderr.
const url=process.env.APP_ORIGIN+'/#verify='+encodeURIComponent(token);
const idempotencyKey=createHash('sha256')
  .update('ozzyl-platform-email-verify-v1\0'+target+'\0'+token).digest('hex');
const resend=new Resend(process.env.RESEND_API_KEY);
const {error}=await resend.emails.send({
  from:process.env.RESEND_FROM,to:[target],
  subject:'Ozzyl Billing: verify your Platform Admin email',
  text:'Confirm your email to activate your Ozzyl Billing Super Admin account.\n\n'+url+
    '\n\nThis one-time link expires in 24 hours. Do not forward it.'
},{idempotencyKey});
if(error)throw new Error('Operator account saved pending verification, but email provider rejected the message. Use public resend-verification.');
console.log('PLATFORM OPERATOR CREATED: PENDING_EMAIL_VERIFICATION; email provider accepted verification message');
