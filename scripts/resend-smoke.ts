import {createHash} from 'node:crypto';
import {Resend} from 'resend';
import {config} from '../src/config.js';

// Strictly opt-in test sending; never send verification tokens or actual customer data.
if(process.env.RESEND_SMOKE_TEST!=='1')throw new Error('Explicit RESEND_SMOKE_TEST=1 required');
if(!config.resendApiKey?.startsWith(['re',''].join('_')) || !config.resendFrom)throw new Error('Resend key/from settings missing');
const client=new Resend(config.resendApiKey);
const {error,data}=await client.emails.send({
  from:config.resendFrom,
  to:['delivered@resend.dev'],
  subject:'Ozzyl Billing — transport smoke test',
  text:'Synthetic non-sensitive test for the Ozzyl Billing email provider. No account or verification token included.'
},{idempotencyKey:createHash('sha256').update('ozzyl-billing-mail-smoke-2026-11-05').digest('hex')});
if(error){
  console.error('Resend synthetic test rejected; error category:',error.name);
  process.exitCode=1;
}else if(!data?.id){
  console.error('Resend did not return an accepted email ID');
  process.exitCode=1;
}else{
  console.log('Resend synthetic test accepted by API. No real recipient or token used.');
}
