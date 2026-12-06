import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
const root=resolve(new URL('..',import.meta.url).pathname);
const read=f=>readFileSync(join(root,f),'utf8');
test('full 231 G11 authenticated runner requires real Mailpit SMTP greeting and HTTP readiness',()=>{
 const wrapper=read('scripts/a00-v1-231-g11-auth-qa.mjs');
 for(const value of [
  'a00-g11-mailpit-ready.mjs',
  'waitForLocalMailpit({smtpPort:mailSmtp,httpPort:mailHttp})',
  // The same source wrapper serves both numbered 231 and 232; its receipt
  // names are derived from target, not duplicated as stale literal 231 strings.
  "'A00_G11_'+target+'_MAILPIT_SMTP_HTTP_READY_PASS'",
  "'A00_G11_'+target+'_AUTHENTICATED_FASTIFY_PASS'",
  'actualAuthenticatedCases'
 ])assert.ok(wrapper.includes(value),'Missing readiness or 27-case receipt '+value);
 const release=read('scripts/a00-v1-231-frozen-source-acceptance.mjs');
 assert.ok(release.includes("markers:['A00_G11_231_MAILPIT_SMTP_HTTP_READY_PASS'"));
 assert.ok(release.includes('A00_231_G11_FINANCE_COMPAT_AUTHENTICATED_27_PASS'));
});
test('original Mailpit provider and strict failed-email signup guard are not weakened',()=>{
 const original=read('scripts/agent6-v1-230-auth-g11-qa.mjs');
 assert.doesNotMatch(original,/a00-g11-mailpit-ready|A00_G11_231_MAILPIT_/);
 const app=read('src/app.ts');
 assert.match(app,/MAIL_UNAVAILABLE/);
 assert.match(app,/503/);
 const mail=read('src/mail.ts');
 assert.match(mail,/transport\.sendMail/);
 assert.match(mail,/connectionTimeout:5000/);
 const ready=read('scripts/a00-g11-mailpit-ready.mjs');
 assert.match(ready,/127\.0\.0\.1/);
 assert.match(ready,/^export async function waitForLocalMailpit/m);
 assert.match(ready,/DISPOSABLE_MAILPIT_SMTP_HTTP_NOT_READY/);
 assert.doesNotMatch(ready,/sendMail|resend\.emails\.send|DELETE FROM|ALTER TABLE/i);
});
