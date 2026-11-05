import {createHash} from 'node:crypto';
import nodemailer from 'nodemailer';
import {Resend} from 'resend';
import {config} from './config.js';

const endpoint=new URL(config.smtpUrl);
const secure=endpoint.protocol==='smtps:';
const transport=nodemailer.createTransport({
  host:endpoint.hostname,
  port:Number(endpoint.port||(secure?465:587)),
  secure,
  requireTLS:config.production&&!secure,
  auth:endpoint.username?{
    user:decodeURIComponent(endpoint.username),
    pass:decodeURIComponent(endpoint.password)
  }:undefined,
  connectionTimeout:5000,
  greetingTimeout:5000,
  socketTimeout:10000
});

export type IdentityMailKind='verify'|'invite'|'reset';
export function identityMailContent(email:string,token:string,kind:IdentityMailKind,shopName?:string){
  const action=kind==='verify'?'verify':kind==='invite'?'invite':'reset';
  // URL fragment prevents the bearer token being sent in HTTP request targets.
  const url=config.appOrigin+'/#'+action+'='+encodeURIComponent(token);
  const subject=kind==='verify'?'Ozzyl Billing: Verify your email':
    kind==='invite'?'Ozzyl Billing: Join '+(shopName??'your shop'):'Ozzyl Billing: Reset your password';
  const body=kind==='verify'?'Confirm your email to activate your store.':
    kind==='invite'?'An owner invited you to join '+(shopName??'a store')+'. Set a password to accept.':
    'Someone requested a password reset. Ignore this message if it was not you.';
  const text=body+'\n\n'+url+'\n\nThis link is single-use and expires. Do not share it.';
  const idempotencyKey=createHash('sha256')
    .update('ozzyl-identity-email-v1\0'+kind+'\0'+email+'\0'+token)
    .digest('hex');
  return {to:email,subject,text,idempotencyKey};
}

export async function sendIdentityMail(email:string,token:string,kind:IdentityMailKind,shopName?:string){
  const message=identityMailContent(email,token,kind,shopName);
  if(config.emailProvider==='resend'){
    if(!config.resendApiKey?.startsWith('re_')||!config.resendFrom){
      throw new Error('Resend email provider is not configured');
    }
    const resend=new Resend(config.resendApiKey);
    const {error}=await resend.emails.send({
      from:config.resendFrom,
      to:[message.to],
      subject:message.subject,
      text:message.text
    },{idempotencyKey:message.idempotencyKey});
    if(error){
      // Never include URLs, tokens, API key or untrusted provider detail in logs.
      throw new Error('Resend rejected transactional email');
    }
    return;
  }
  await transport.sendMail({
    from:config.smtpFrom,to:message.to,subject:message.subject,
    text:message.text,
    headers:{'X-Auto-Response-Suppress':'All'}
  });
}
