import nodemailer from 'nodemailer';
import {config} from './config.js';

const endpoint=new URL(config.smtpUrl);
const secure=endpoint.protocol==='smtps:';
const transport=nodemailer.createTransport({
  host:endpoint.hostname,
  port:Number(endpoint.port|| (secure?465:587)),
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
export async function sendIdentityMail(email:string,token:string,kind:IdentityMailKind,shopName?:string){
  // Fragment tokens stay out of HTTP Referer and request logs.
  const action=kind==='verify'?'verify':kind==='invite'?'invite':'reset';
  const url=config.appOrigin+'/#'+action+'='+encodeURIComponent(token);
  const subject=kind==='verify'?'Ozzyl Billing: Verify your email':
    kind==='invite'?'Ozzyl Billing: Join '+(shopName??'your shop'):'Ozzyl Billing: Reset your password';
  const body=kind==='verify'?'Confirm your email to activate your store.':
    kind==='invite'?'An owner invited you to join '+(shopName??'a store')+'. Set a password to accept.':
    'Someone requested a password reset. Ignore this message if it was not you.';
  await transport.sendMail({
    from:config.smtpFrom,to:email,subject,
    text:body+'\n\n'+url+'\n\nThis link is single-use and expires. Do not share it.',
    // Intentionally no HTML. Tokens never logged.
    headers:{'X-Auto-Response-Suppress':'All'}
  });
}
