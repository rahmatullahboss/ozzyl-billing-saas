/**
 * Repeatable READ-ONLY Git ancestry census; NOT a release sign-off.
 * Usage: node scripts/a00-branch-inventory.mjs
 * Does not fetch, merge, migrate, deploy, checkout or alter Git refs.
 */
import {execFileSync,spawnSync} from 'node:child_process';
import {writeFileSync,mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:12*1024*1024}).trim();
const rc=(...args)=>spawnSync('git',args,{stdio:'ignore'}).status;
const main=git('rev-parse','refs/remotes/origin/main');
const integration=git('rev-parse','refs/remotes/origin/integration/a00-final-complete-20261122');
const raw=git('for-each-ref','refs/remotes/origin','--sort=-committerdate','--format=%(refname:short)%09%(objectname)%09%(committerdate:iso8601-strict)%09%(subject)');
const merged=(ref,base)=>rc('merge-base','--is-ancestor',ref,base)===0;
const excluded=name=>name.startsWith('origin/backup/')||name.startsWith('origin/feat/hono')||name.startsWith('origin/archived/');
const branches=raw.split('\n').filter(Boolean).map(line=>{
  const [branch,sha,committedAt,...subjectParts]=line.split('\t');
  const isMain=branch==='origin/main';
  const isIntegration=branch==='origin/integration/a00-final-complete-20261122';
  const inMain=isMain||merged(sha,main);
  const inIntegration=isIntegration||merged(sha,integration);
  let disposition='UNREVIEWED_NON_ANCESTOR';
  if(isMain)disposition='MAIN';
  else if(isIntegration)disposition='INTEGRATION_QA_HOLD';
  else if(excluded(branch))disposition='HISTORICAL_BACKUP_OR_ARCHIVED';
  else if(inMain)disposition='MAIN_ANCESTOR';
  else if(inIntegration)disposition='IN_INTEGRATION_QA_ONLY';
  else if(committedAt.slice(0,10)>='2026-11-20')disposition='RECENT_UNINTEGRATED_REVIEW_REQUIRED';
  else disposition='OLDER_DIVERGENT_REVIEW_REQUIRED';
  return {branch,sha,committedAt,subject:subjectParts.join('\t'),inMain,inIntegration,disposition};
});
const counts={};
for(const b of branches)counts[b.disposition]=(counts[b.disposition]||0)+1;
const current=branches.filter(b=>b.disposition==='RECENT_UNINTEGRATED_REVIEW_REQUIRED');
const evidence={
 schema:'ozzyl-branch-census-v1',generatedAt:new Date().toISOString(),mainSha:main,integrationSha:integration,
 methodology:'Git ancestry only; NOT a source review, production claim or permission to merge. Cherry-picked equivalent code can appear divergent.',
 counts,total:branches.length,recentBranchCount:current.length,branches
};
const output=resolve('docs/coordination/tasks/OZZYL-BRANCH-REF-INVENTORY-20261123.json');
mkdirSync(dirname(output),{recursive:true});
writeFileSync(output,JSON.stringify(evidence,null,2)+'\n');
const md=resolve('docs/coordination/tasks/OZZYL-BRANCH-REVIEW-20261123-BN.md');
const table=current.map(b=>'| '+b.branch+' | '+b.sha.slice(0,12)+' | '+b.committedAt.slice(0,10)+' | Manual source review needed |').join('\n');
const lines=[
 '# Ozzyl Billing — Git Branch Reconciliation (2026-11-23)',
 '',
 'This is a mechanical ref inventory, not 500+ independent code reviews or blanket merge authorization. Full SHA and ancestry in OZZYL-BRANCH-REF-INVENTORY-20261123.json. Regenerate with node scripts/a00-branch-inventory.mjs.',
 '',
 '- Main SHA: '+main,
 '- A00 integration QA-only SHA: '+integration,
 '- Remote refs inventoried: '+branches.length+' (includes main/integration, historical and backups).',
 ...Object.entries(counts).map(([k,v])=>'- '+k+': '+v),
 '',
 '## Recent remote branches not ancestors of A00 integration',
 '',
 '| Branch | SHA | Date | Decision |',
 '| --- | --- | --- | --- |',
 table||'| none | — | — | — |',
 '',
 '## Manual functional review',
 '- Main Basic V1 Expense period filters: tests and build PASS, merged into main 98e4d93eff10a1c10f1e5f7c2d0846b79b08e89a.',
 '- A00 #107 combined QA-only: original pharmacy relocation, quarantined supplier return, source-only D origin recovery #106 and E recall trace index #107; all not registered as production SQL.',
 '- Agent F independent 105 verification was PASS in scoped lanes; populated rehearsal blocked by isolated QA database startup, so no independent new #107 certification.',
 '- Agent A pack COGS/transaction witness: integrated A00 #107 and native PASS, ACTIVE G10 internal credit settlement still missing.',
 '- Agent B ACTIVE warranty GET-only preview integrated in A00, postingAllowed false; requires original final settlement writer.',
 '- Agent C original pharmacy bulk hold: merged to A00, native 19/19 and Chromium PASS; depends on unadmitted #107 schema.',
 '- Agent E recall contacts: merged into A00, original-owner trace native/browser PASS, optional index admitted only to QA #107.',
 '- Agent D reverse-origin recovery SQL #106: merged A00 and targeted 11/11 PASS; independent final source/security and production admission not complete.',
 '- Older Android bill history + Google Credential Manager: auth/native/network code, cannot release without Android and security QA.',
 '',
 '## Merge gates',
 'Main may receive independently reviewed compatible source-only features and tests. Do not wholesale merge 1088+-path A00 advanced branch while 107 SQL proposals remain NOT_ADMITTED.',
 'A00 can integrate reviewed follow-up agents with scoped tests; original writer/tenant/permission/finance/recovery gates remain.',
 'Production deployment, Android APK and schema admission are separate release decisions, never implied by a Git push.'
];
writeFileSync(md,lines.join('\n')+'\n');
process.stdout.write(JSON.stringify({main,integration,total:branches.length,counts,recent:current.map(x=>({branch:x.branch,sha:x.sha.slice(0,12)})),files:[output,md]},null,2));
