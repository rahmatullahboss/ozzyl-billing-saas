/**
 * Host-only manual provisioning for an EXISTING VERIFIED Platform Super Admin.
 * Requires explicit operator approval; no public HTTP route is created.
 * Usage: node --env-file=.env.production scripts/provision-platform-admin.mjs
 *        --email=approved@domain --reason="Owner-approved operator" --confirm-platform-admin
 * Without --confirm-platform-admin, this runs read-only.
 */
import {spawnSync} from 'node:child_process';

const input=Object.fromEntries(process.argv.slice(2).filter(x=>x.startsWith('--')&&x.includes('='))
  .map(x=>x.slice(2).split(/=(.*)/s).slice(0,2)));
const confirmed=process.argv.includes('--confirm-platform-admin');
const email=(input.email??'').trim().toLowerCase();
const reason=(input.reason??'').trim();
if(process.env.BILLING_COMPOSE_PROJECT!=='ozzyl-billing')
  throw new Error('Refusing provisioning outside canonical Billing Compose project');
if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||email.endsWith('.invalid')||
   reason.length<8||reason.length>300)
  throw new Error('Required: --email=existing-verified-email --reason="Owner-approved reason (8-300 chars)"');
const statement=confirmed?[
  'WITH eligible AS (',
  "SELECT id FROM users WHERE lower(email)=lower(:'verified_email') AND email_verified_at IS NOT NULL",
  '), grant_op AS (',
  'INSERT INTO platform_admins(user_id,enabled,note)',
  "SELECT id,true,:'grant_reason' FROM eligible",
  'ON CONFLICT (user_id) DO UPDATE SET enabled=true,note=EXCLUDED.note,granted_at=now()',
  'RETURNING user_id',
  ') SELECT COUNT(*)::int FROM grant_op;'
].join('\n'):
  "SELECT COUNT(*)::int FROM users WHERE lower(email)=lower(:'verified_email') AND email_verified_at IS NOT NULL;";
const args=['compose','--env-file','.env.production','-f','compose.yml',
  'exec','-T','postgres','psql','-X','-q','-t','-A',
  '-v','ON_ERROR_STOP=1','-v','verified_email='+email,'-v','grant_reason='+reason,
  '-U','ozzyl_owner','-d','ozzyl_billing'];
const result=spawnSync('docker',args,{input:statement,encoding:'utf8',timeout:18000,maxBuffer:100000});
if(result.error||result.status!==0)
  throw new Error('Platform provisioning DB check failed; no credentials or email printed');
const count=Number(result.stdout.trim());
if(count!==1)throw new Error('No verified existing account qualifies; no platform grant performed');
console.log(confirmed?'PLATFORM ADMIN GRANT PASS: explicitly approved verified account':
  'PLATFORM ADMIN DRY RUN PASS: one verified account is eligible; no grants changed');
