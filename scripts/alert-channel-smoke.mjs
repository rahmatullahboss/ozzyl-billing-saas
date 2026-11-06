// Explicit one-shot alert delivery smoke; does not simulate an incident,
// mutate watchdog state, change cron, or touch invoices/backups.
// Usage: BILLING_ALERT_TO=<existing configured recipient> node --env-file=.env.production scripts/alert-channel-smoke.mjs --send
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const emailPattern=/^[^@\s,]+@[^@\s,]+\.[^@\s,]+$/;
export function createTestAlert({recipient,from,day}){
  if(!emailPattern.test(recipient??'')||typeof from!=='string'||!from.trim()||
     !/^\d{4}-\d{2}-\d{2}$/.test(day??''))throw Error('Invalid alert smoke message configuration');
  return {from,to:[recipient.toLowerCase()],subject:'[Test Only] Ozzyl Billing monitoring email delivery',
    text:'This is one authorized test of the existing Billing backup/disk alert email channel.\n'+
      'No backup or storage failure is being reported. No production data was changed.\n'+
      'Test date (UTC): '+day+'\nDo not take recovery action for this test.'};
}
async function main(){
  if(process.argv.length!==3||process.argv[2]!=='--send')
    throw Error('Explicit --send required; command otherwise sends no email');
  if(process.env.BILLING_COMPOSE_PROJECT!=='ozzyl-billing')
    throw Error('Refusing alert test outside the canonical Billing environment');
  const recipient=(process.env.BILLING_ALERT_TO??'').trim();
  const key=process.env.RESEND_API_KEY??'';
  if(!key.startsWith('re_'))throw Error('Production alert email provider is not configured');
  const day=new Date().toISOString().slice(0,10);
  const payload=createTestAlert({recipient,from:process.env.RESEND_FROM,day});
  const result=await fetch('https://api.resend.com/emails',{
    method:'POST',
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',
      'Idempotency-Key':'ozzyl-billing-alert-channel-test-'+day.replaceAll('-','')},
    body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)
  });
  if(!result.ok)throw Error('Resend provider declined alert delivery smoke: HTTP '+result.status);
  let data;
  try{data=await result.json();}catch{throw Error('Provider response was not JSON');}
  if(typeof data?.id!=='string'||!data.id)throw Error('Provider returned no accepted email ID');
  console.log('BILLING ALERT EMAIL TEST',JSON.stringify({
    status:'PROVIDER_ACCEPTED',id:data.id,
    recipient:payload.to[0],subject:payload.subject,
    inboxDeliveryNotYetCertified:true
  }));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
