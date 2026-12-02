#!/usr/bin/env node
/**
 * Owner-approved local CI for the dedicated Ozzyl Billing Linux server.
 *
 * The connector exports a generic CI=1 flag even on the local pcare host.
 * This launcher verifies the host, repository, runner provenance and loopback
 * PostgreSQL 18 container before removing only that generic CI flag from
 * child test processes. Hosted-runner markers are never removed or bypassed.
 */
import {spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync, renameSync, existsSync, readdirSync, openSync, closeSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {hostname} from 'node:os';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SELF = fileURLToPath(import.meta.url);
const HOST = 'pcare';
// Never put CI state beneath Playwright outputDir: Playwright removes it on startup.
const RUNS_ROOT = join(ROOT, 'logs', 'local-ci');
const REMOTE_RUNNER_KEYS = [
  'GITHUB_ACTIONS','CODESPACES','GITLAB_CI','JENKINS_URL','BUILDKITE',
  'CIRCLECI','TF_BUILD','APPVEYOR','TEAMCITY_VERSION','RUNNER_NAME',
  'RUNNER_TEMP','GITHUB_RUN_ID','GITHUB_WORKSPACE','BUILD_BUILDID',
  'CI_SERVER','CODEBUILD_BUILD_ID','BITBUCKET_BUILD_NUMBER'
];
const DATABASE_OVERRIDE_KEYS = [
  'DATABASE_URL','DATABASE_OWNER_URL','DATABASE_MIGRATION_URL',
  'G16_DATABASE_URL','CASH_REFUND_DATABASE_URL','PGHOST','PGPORT',
  'PGUSER','PGPASSWORD','PGDATABASE','AUTH_SESSION_DATABASE_URL',
  'AUTH_CONTROL_DATABASE_URL','CONSENT_WRITER_DATABASE_URL',
  'DOMAIN_CONTROL_DATABASE_URL','COMMERCE_CAPABILITY_DATABASE_URL',
  'DEALER_DATABASE_URL'
];

function command(file, args, options = {}) {
  const result = spawnSync(file, args, {
    cwd: options.cwd ?? ROOT,
    encoding: 'utf8',
    timeout: options.timeout ?? 20000,
    maxBuffer: 4 * 1024 * 1024,
    env: options.env ?? process.env,
    stdio: options.stdio ?? 'pipe'
  });
  if (result.error || result.status !== 0) {
    const detail = String(result.stderr ?? result.stdout ?? result.error ?? '').slice(-2500);
    throw new Error(file + ' ' + args.join(' ') + ' failed: ' + detail);
  }
  return String(result.stdout ?? '').trim();
}

function git(args, optional = false) {
  try {
    return command('git', args, {timeout: 30000});
  } catch (error) {
    if (optional) return null;
    throw error;
  }
}

function localQaConfig() {
  const raw = command(process.execPath, [
    '--input-type=module', '--import', 'tsx', '-e',
    "import {config} from './src/config.ts'; console.log(JSON.stringify({databaseUrl:config.databaseUrl,ownerUrl:config.ownerUrl}));"
  ], {timeout: 30000, env: {...process.env, NODE_ENV: 'test'}});
  const configured = JSON.parse(raw);
  const app = new URL(configured.databaseUrl);
  const owner = new URL(configured.ownerUrl);
  if (app.protocol !== 'postgres:' || owner.protocol !== 'postgres:' ||
      app.hostname !== '127.0.0.1' || owner.hostname !== '127.0.0.1' ||
      app.port !== '55492' || owner.port !== '55492' ||
      app.username !== 'ozzyl_app' || owner.username !== 'ozzyl_owner' ||
      app.pathname !== '/ozzyl_billing' || owner.pathname !== app.pathname) {
    throw new Error('Configured base QA URLs must be ozzyl_app/ozzyl_owner on loopback PostgreSQL 18 port 55492');
  }
  const admin = new URL(owner.toString());
  admin.pathname = '/postgres';
  admin.search = '';
  admin.hash = '';
  return {appUrl: app.toString(), ownerUrl: owner.toString(), adminUrl: admin.toString()};
}

async function createRunScopedQaDatabase(databaseName, adminUrl) {
  const {default: pg} = await import('pg');
  if (!/^ozzyl_r08_qa_[a-f0-9]{16}$/.test(databaseName)) {
    throw new Error('Refusing database name outside run-scoped QA namespace');
  }
  const client = new pg.Client({connectionString: adminUrl});
  await client.connect();
  try {
    const version = String((await client.query('SHOW server_version')).rows[0].server_version);
    if (!/^18\./.test(version)) throw new Error('Local QA PostgreSQL server is not version 18');
    const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName]);
    if (found.rowCount) throw new Error('Run-scoped QA database already exists; refusing reuse');
    await client.query('CREATE DATABASE "' + databaseName + '" OWNER "ozzyl_owner"');
  } finally {
    await client.end();
  }
}

async function dropRunScopedQaDatabase(databaseName, adminUrl) {
  const {default: pg} = await import('pg');
  if (!/^ozzyl_r08_qa_[a-f0-9]{16}$/.test(databaseName)) {
    throw new Error('Refusing database cleanup outside run-scoped QA namespace');
  }
  const endpoint = new URL(adminUrl);
  if (endpoint.hostname !== '127.0.0.1' || endpoint.port !== '55492' ||
      endpoint.username !== 'ozzyl_owner' || endpoint.pathname !== '/postgres') {
    throw new Error('Refusing QA cleanup against a non-local PostgreSQL owner endpoint');
  }
  const client = new pg.Client({connectionString: adminUrl});
  await client.connect();
  try {
    await client.query('DROP DATABASE IF EXISTS "' + databaseName + '" WITH (FORCE)');
  } finally {
    await client.end();
  }
}

function attestLocalHost() {
  if (process.platform !== 'linux') throw new Error('Linux host required');
  if (hostname() !== HOST) throw new Error('Only the owner-approved Linux host pcare is allowed');
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  if (pkg.name !== 'ozzyl-billing-saas') throw new Error('Wrong repository package identity');
  if (resolve(git(['rev-parse', '--show-toplevel'])) !== ROOT) {
    throw new Error('Run this command from the POS candidate repository root');
  }
  const remote = git(['remote', 'get-url', 'origin']);
  const normalizedRemote = remote.replace(/\.git$/i, '').toLowerCase();
  if (!/github\.com[:/]rahmatullahboss\/ozzyl-billing-saas$/i.test(normalizedRemote)) {
    throw new Error('Unexpected Git origin; only rahmatullahboss/ozzyl-billing-saas is allowed');
  }

  const remoteFlags = REMOTE_RUNNER_KEYS.filter(key => Boolean(process.env[key]));
  if (remoteFlags.length) throw new Error('Hosted/remote runner marker present: ' + remoteFlags.join(', '));
  const databaseOverrides = DATABASE_OVERRIDE_KEYS.filter(key => Boolean(process.env[key]));
  if (databaseOverrides.length) throw new Error('Explicit database environment override denied: ' + databaseOverrides.join(', '));

  const dockerVersion = command('docker', ['info', '--format', '{{.ServerVersion}}'], {timeout: 30000});
  const inspect = command('docker', [
    'inspect', '-f',
    '{{.Config.Image}}|{{.State.Status}}|{{json .NetworkSettings.Ports}}|{{index .Config.Labels "com.docker.compose.project"}}',
    'ozzyl-billing-local-postgres-1'
  ]);
  const [image, state, portsJson, project] = inspect.split('|');
  if (image !== 'postgres:18' || state !== 'running' || project !== 'ozzyl-billing-local') {
    throw new Error('Dedicated local PostgreSQL 18 QA container identity/state mismatch');
  }
  const ports = JSON.parse(portsJson);
  const bindings = ports['5432/tcp'] ?? [];
  if (bindings.length !== 1 || bindings[0].HostIp !== '127.0.0.1' || bindings[0].HostPort !== '55492') {
    throw new Error('QA PostgreSQL must have exactly one published binding: 127.0.0.1:55492');
  }

  const mailpitInspect = command('docker', [
    'inspect', '-f',
    '{{.Config.Image}}|{{.State.Status}}|{{.State.Health.Status}}|{{json .NetworkSettings.Ports}}|{{index .Config.Labels "com.docker.compose.project"}}',
    'ozzyl-billing-local-mailpit-1'
  ]);
  const [mailpitImage, mailpitState, mailpitHealth, mailpitPortsJson, mailpitProject] = mailpitInspect.split('|');
  if (!mailpitImage.startsWith('axllent/mailpit:') || mailpitState !== 'running' ||
      mailpitHealth !== 'healthy' || mailpitProject !== 'ozzyl-billing-local') {
    throw new Error('Dedicated local Mailpit identity/state/health mismatch');
  }
  const mailpitPorts = JSON.parse(mailpitPortsJson);
  const smtpBindings = mailpitPorts['1025/tcp'] ?? [];
  const httpBindings = mailpitPorts['8025/tcp'] ?? [];
  const publishedMailpit = Object.values(mailpitPorts).flatMap(value => value ?? []);
  if (publishedMailpit.length !== 2 || smtpBindings.length !== 1 || httpBindings.length !== 1 ||
      smtpBindings[0].HostIp !== '127.0.0.1' || smtpBindings[0].HostPort !== '55494' ||
      httpBindings[0].HostIp !== '127.0.0.1' || httpBindings[0].HostPort !== '55493') {
    throw new Error('Local Mailpit SMTP/API must be published only on 127.0.0.1:55494 and 127.0.0.1:55493');
  }

  const branch = git(['branch', '--show-current']);
  const head = git(['rev-parse', 'HEAD']);
  const dirty = git(['status', '--porcelain']);
  const dirtyFiles = dirty ? dirty.split('\n').filter(Boolean).map(line => line.trim().replace(/^(?:\?\?|[ MADRCU]{1,2})\s*/, '')) : [];
  const mainHead = git(['rev-parse', '--verify', 'origin/main'], true);
  const relation = mainHead ? git(['rev-list', '--left-right', '--count', 'origin/main...HEAD']).split(/\s+/) : [];
  return {
    host: HOST,
    platform: process.platform,
    kernel: command('uname', ['-r']),
    genericCiInherited: Boolean(process.env.CI),
    githubActions: false,
    codespaces: false,
    dockerVersion,
    qaDatabase: {
      container: 'ozzyl-billing-local-postgres-1',
      image,
      state,
      composeProject: project,
      address: '127.0.0.1:55492'
    },
    qaMailpit: {
      container: 'ozzyl-billing-local-mailpit-1',
      image: mailpitImage,
      state: mailpitState,
      health: mailpitHealth,
      composeProject: mailpitProject,
      smtpAddress: '127.0.0.1:55494',
      httpAddress: '127.0.0.1:55493'
    },
    qaHarness: 'outer Local CI creates/drops one run-scoped database; verify-retail-qa reuses it and manages restricted writer logins',
    repository: 'rahmatullahboss/ozzyl-billing-saas',
    root: ROOT,
    branch,
    head,
    originMain: mainHead,
    aheadOfMain: relation.length ? Number(relation[1]) : null,
    behindMain: relation.length ? Number(relation[0]) : null,
    dirtyFiles
  };
}

function writeState(runDir, state) {
  const pending=join(runDir,'state.'+process.pid+'.tmp');
  writeFileSync(pending,JSON.stringify(state,null,2)+'\n',{mode:0o600});
  renameSync(pending,join(runDir,'state.json'));
}

function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function parseBrowserBatches(value) {
  const input=String(value??'');
  let batches;
  if(/^\d{1,2}:\d{1,2}$/.test(input)){
    const [start,end]=input.split(':').map(Number);
    if(start<1||end<start||end>72)throw Error('Browser review range must be inside batches 1–72');
    batches=Array.from({length:end-start+1},(_,i)=>start+i);
  }else if(/^\d{1,2}(?:,\d{1,2})*$/.test(input)){
    batches=input.split(',').map(Number);
    if(batches.some(n=>n<1||n>72)||new Set(batches).size!==batches.length)
      throw Error('Browser batch list must contain distinct values in 1–72');
  }else throw Error('Browser review requires START:END or comma-separated batches');
  return batches;
}

function startRun(profile = 'full', browserRange) {
  if (!['full','migration-review','browser-review','specialized-review','r10-review','g11-review','g13-review','pg247-pg248-review'].includes(profile)) throw new Error('Invalid Local CI profile');
  if (profile === 'browser-review') parseBrowserBatches(browserRange);
  const attestation = attestLocalHost();
  mkdirSync(RUNS_ROOT, {recursive: true});
  for (const name of readdirSync(RUNS_ROOT)) {
    const path = join(RUNS_ROOT, name, 'state.json');
    if (!existsSync(path)) continue;
    try {
      const prior = JSON.parse(readFileSync(path, 'utf8'));
      if (prior.status === 'RUNNING' && processAlive(prior.pid)) {
        throw new Error('A local CI run is already active: ' + prior.runId);
      }
    } catch (error) {
      if (String(error.message).startsWith('A local CI run is already active:')) throw error;
    }
  }

  const runId = new Date().toISOString().replace(/[:.]/g, '-') + '-' + process.pid;
  const runDir = join(RUNS_ROOT, runId);
  mkdirSync(runDir, {recursive: true});
  const state = {
    schemaVersion: 1,
    profile,
    browserRange: profile === 'browser-review' ? browserRange : null,
    runId,
    status: 'RUNNING',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    pid: null,
    host: attestation.host,
    repository: attestation.repository,
    root: attestation.root,
    branch: attestation.branch,
    head: attestation.head,
    originMain: attestation.originMain,
    aheadOfMain: attestation.aheadOfMain,
    behindMain: attestation.behindMain,
    dirtyFiles: attestation.dirtyFiles,
    inheritedGenericCiFlag: attestation.genericCiInherited,
    childCiFlag: 'removed only after local host attestation',
    githubActions: false,
    codespaces: false,
    qaDatabase: attestation.qaDatabase,
    qaHarness: attestation.qaHarness,
    steps: []
  };
  writeState(runDir, state);

  const env = {...process.env};
  delete env.CI;
  env.OZZYL_LOCAL_CI = '1';
  env.OZZYL_LOCAL_CI_HOST = HOST;
  env.OZZYL_LOCAL_CI_RUN_ID = runId;
  const fd = openSync(join(runDir, 'run.log'), 'a');
  const child = spawn(process.execPath, [SELF, 'run', runId], {
    cwd: ROOT,
    env,
    detached: true,
    stdio: ['ignore', fd, fd]
  });
  closeSync(fd);
  child.once('error', error => {
    state.status = 'FAIL';
    state.finishedAt = new Date().toISOString();
    state.startError = String(error);
    writeState(runDir, state);
  });
  state.pid = child.pid ?? null;
  writeState(runDir, state);
  child.unref();
  console.log(JSON.stringify({
    status: 'LOCAL_CI_STARTED',
    runId,
    branch: state.branch,
    head: state.head,
    dirtyFiles: state.dirtyFiles,
    log: join(runDir, 'run.log'),
    statusCommand: 'npm run ci:local:status'
  }, null, 2));
}

function addSkip(state, runDir, name, reason) {
  state.steps.push({name, status: 'SKIP', reason, finishedAt: new Date().toISOString()});
  writeState(runDir, state);
}

function runStep(state, runDir, name, file, args, timeout = 3600000, extraEnv = {}, validateEvidence) {
  const step = {name, status: 'RUNNING', startedAt: new Date().toISOString()};
  state.steps.push(step);
  writeState(runDir, state);
  const env = {...process.env, ...extraEnv};
  const result = spawnSync(file, args, {
    cwd: ROOT,
    env,
    stdio: validateEvidence ? 'pipe' : 'inherit',
    encoding: validateEvidence ? 'utf8' : undefined,
    timeout,
    killSignal: 'SIGTERM',
    maxBuffer: 32 * 1024 * 1024
  });
  if (validateEvidence) {
    process.stdout.write(String(result.stdout ?? ''));
    process.stderr.write(String(result.stderr ?? ''));
  }
  step.finishedAt = new Date().toISOString();
  step.exitCode = result.status;
  if (result.error || result.status !== 0) {
    step.status = 'FAIL';
    step.error = String(result.error ?? result.signal ?? 'non-zero exit');
    writeState(runDir, state);
    throw new Error(name + ' failed');
  }
  if (validateEvidence) {
    try { step.evidence = validateEvidence(String(result.stdout ?? '')); }
    catch (error) {
      step.status = 'FAIL'; step.error = String(error.message ?? error);
      writeState(runDir, state); throw error;
    }
  }
  step.status = 'PASS';
  writeState(runDir, state);
}

function runA00IfExactAndPublished(state, runDir) {
  const branch = git(['branch', '--show-current']);
  const head = git(['rev-parse', 'HEAD']);
  const dirty = git(['status', '--porcelain']);
  const remoteRef = 'origin/' + branch;
  if (dirty) return addSkip(state, runDir, 'A00 PG247/PG248 exact-SHA integrated PostgreSQL 18 acceptance',
    'Worktree has uncommitted changes; exact-SHA acceptance requires a clean immutable worktree');
  try {
    git(['fetch', '--no-tags', 'origin', 'main:refs/remotes/origin/main']);
    git(['fetch', '--no-tags', 'origin', branch + ':refs/remotes/origin/' + branch]);
  } catch (error) {
    return addSkip(state, runDir, 'A00 PG247/PG248 exact-SHA integrated PostgreSQL 18 acceptance',
      'Could not refresh the exact candidate and Main remote refs: ' + String(error).slice(0, 500));
  }
  const remoteHead = git(['rev-parse', '--verify', remoteRef], true);
  const mainHead = git(['rev-parse', '--verify', 'origin/main'], true);
  if (!remoteHead || remoteHead !== head) return addSkip(state, runDir, 'A00 PG247/PG248 exact-SHA integrated PostgreSQL 18 acceptance',
    'Candidate branch is not pushed at the exact local HEAD');
  if (!mainHead) return addSkip(state, runDir, 'A00 PG247/PG248 exact-SHA integrated PostgreSQL 18 acceptance',
    'origin/main is unavailable');
  const counts = git(['rev-list', '--left-right', '--count', 'origin/main...HEAD']).split(/\s+/);
  const behind = Number(counts[0]);
  const ahead = Number(counts[1]);
  if (behind !== 0 || ahead <= 0) return addSkip(state, runDir, 'A00 PG247/PG248 exact-SHA integrated PostgreSQL 18 acceptance',
    'Candidate must include origin/main and remain a non-main review branch');
  if (state.profile === 'pg247-pg248-review') {
    runStep(state,runDir,'PG247 targeted original Pharmacy React/Fastify/PG18',process.execPath,
      ['scripts/a00-232-pharmacy-real-react-qa.mjs'],300000,{NODE_ENV:'test',A00_232_PHARMACY_REAL_REACT_QA:'YES'},out=>{
        if(!out.includes('A00_PG247_PHARMACY_SINGLE_APPLICATION_PASS')||!out.includes('A00_232_ORIGINAL_REAL_REACT_CHROMIUM_PHARMACY_FASTIFY_PG18_PASS')||!out.includes('AGENT6_G16_232_DISPOSABLE_CLEANUP PASS'))throw Error('Targeted PG247 evidence missing');
        return {originalAuthenticatedCases:16,pg247Applications:1,cleanup:true};
      });
  }
  runStep(state, runDir, 'A00 PG247/PG248 exact-SHA integrated PostgreSQL 18 acceptance',
    process.execPath, ['scripts/a00-pg247-pg248-authenticated-business-qa.mjs'], 7200000, {
      NODE_ENV: 'test',
      A00_PG247_PG248_EXPECTED_SHA: head,
      A00_PG247_PG248_EXPECTED_BRANCH: branch,
      A00_PG247_PG248_REMOTE_REF: remoteRef
    });
  runStep(state,runDir,'G11 original four suites on exact published PG234 candidate',process.execPath,
    ['scripts/a00-g11-independent-231-four-original.mjs',head],900000,{
      NODE_ENV:'test',A00_G11_INDEPENDENT_234_FOUR:'YES',POS_SMS_LIVE_ENABLED:'false'
    },out=>{
      const prefix='A00_G11_FROZEN_234_ALL_FOUR_ORIGINAL_SKIPS_PASS ';
      const line=out.split('\n').find(x=>x.startsWith(prefix));
      if(!line||!out.includes('A00_G11_ORIGINAL_231_DISPOSABLE_CLEANUP_PASS'))throw Error('Exact G11 evidence missing');
      const e=JSON.parse(line.slice(prefix.length));
      if(e.sourceSha!==head||e.schemaLedger!==234||e.originalSuites!==4||e.actualOriginalTests<32||e.skipped!==0||e.releaseApproved!==false)
        throw Error('Unexpected exact G11 receipt');
      return e;
    });
}

async function runAll(runId) {
  if (process.env.OZZYL_LOCAL_CI !== '1' ||
      process.env.OZZYL_LOCAL_CI_HOST !== HOST ||
      process.env.OZZYL_LOCAL_CI_RUN_ID !== runId ||
      process.env.CI) {
    throw new Error('Local CI child environment attestation failed');
  }
  const attestation = attestLocalHost();
  const runDir = join(RUNS_ROOT, runId);
  const statePath = join(runDir, 'state.json');
  if (!existsSync(statePath)) throw new Error('Local CI run state is missing');
  const state = JSON.parse(readFileSync(statePath, 'utf8'));
  state.pid = process.pid;
  state.status = 'RUNNING';
  state.childHostAttestation = attestation;
  let qaDatabaseName = null;
  let qaAdminUrl = null;
  let qaDatabaseCreated = false;
  writeState(runDir, state);
  try {
    if (state.profile === 'pg247-pg248-review') {
      runStep(state,runDir,'Install exact locked dependencies','npm',['ci'],1200000);
      runA00IfExactAndPublished(state,runDir);
      addSkip(state,runDir,'Unchanged full Local CI suites','Reuse prior clean a9d603b1 PASS only where changed-path and test assumptions match; this profile does not certify a full release');
      state.status='PASS_WITH_SKIPS';return;
    }
    if (state.profile === 'browser-review') {
      // Individual batches isolate failures and avoid connector-side termination.
      // This scoped review never certifies a release or silently skips failures.
      const batches=parseBrowserBatches(state.browserRange);
      let failed=false;
      for(const batch of batches){
        try {
          runStep(state,runDir,'Browser batch '+batch,'npm',['run','test:e2e'],1800000,{
            OZZYL_E2E_START_BATCH:String(batch),OZZYL_E2E_END_BATCH:String(batch)
          });
        } catch { failed=true; }
      }
      addSkip(state,runDir,'Full immutable candidate release certification','Targeted engineering review only');
      state.status=failed?'FAIL':'PASS_WITH_SKIPS';
      if(failed)process.exitCode=1;
      return;
    }
    if (state.profile === 'g13-review') {
      const base=localQaConfig();
      runStep(state,runDir,'G13 original real PostgreSQL reconciliation',process.execPath,
        ['--import','tsx','scripts/verify-g13-isolated-qa.ts'],240000,{
          NODE_ENV:'test',DATABASE_OWNER_URL:base.ownerUrl,DATABASE_URL:base.appUrl,
          DATABASE_APP_PASSWORD:decodeURIComponent(new URL(base.appUrl).password),
          POS_SMS_LIVE_ENABLED:'false'
        },out=>{
          if(!/^ok \d+ - G13 PG18 API: owner\/two-shop RLS, manual import, exact match\/reversal, forged event, dates and no ledger writes$/m.test(out)||
             !/^# fail 0$/m.test(out)||!/^# skipped 0$/m.test(out)||
             !out.includes('G13 PG18 ISOLATED QA PASS'))throw Error('G13 original non-skipped acceptance missing');
          const count=Number(/^# pass (\d+)$/m.exec(out)?.[1]??0);
          if(count<1)throw Error('No executed G13 tests');
          return {pass:count,fail:0,skipped:0,provisionalSchema:true};
        });
      addSkip(state,runDir,'Independent immutable acceptance','Scoped engineering review only');
      state.status='PASS_WITH_SKIPS';return;
    }
    if (state.profile === 'g11-review') {
      runStep(state,runDir,'G11 four original suites on PG234 review schema (engineering only)',process.execPath,
        ['scripts/a00-g11-pg234-engineering-qa.mjs'],900000,{NODE_ENV:'test',POS_SMS_LIVE_ENABLED:'false'},out=>{
          const line=out.split('\n').find(x=>x.startsWith('G11_PG234_ENGINEERING_PASS '));
          if(!line||!out.includes('G11_PG234_ENGINEERING_CLEANUP_PASS'))throw Error('G11 engineering or cleanup evidence missing');
          const evidence=JSON.parse(line.slice('G11_PG234_ENGINEERING_PASS '.length));
          if(evidence.schemaLedger!==234||evidence.originalSuites!==4||evidence.tests<32||evidence.skipped!==0||
             evidence.productionSqlAuthorized!==false||evidence.independentCertification!==false)
            throw Error('Unexpected G11 engineering receipt');
          return evidence;
        });
      addSkip(state,runDir,'Independent immutable G11 and release certification','Dirty-tree engineering diagnostic only; clean published exact-SHA independent acceptance remains mandatory');
      state.status='PASS_WITH_SKIPS';
      return;
    }
    if (state.profile === 'r10-review') {
      const base=localQaConfig();
      runStep(state,runDir,'R10 original browser + specialized gated suites',process.execPath,
        ['--import','tsx','scripts/verify-retail-qa.ts'],900000,{
          NODE_ENV:'test',DATABASE_OWNER_URL:base.ownerUrl,DATABASE_URL:base.appUrl,
          DATABASE_APP_PASSWORD:decodeURIComponent(new URL(base.appUrl).password),
          EMAIL_PROVIDER:'smtp',SMTP_URL:'smtp://127.0.0.1:55494',SMTP_FROM:'QA <qa@example.invalid>',
          OZZYL_QA_MAILPIT_HTTP_PORT:'55493',ENABLE_LOCAL_SIGNUP:'true',
          OZZYL_RETAIL_NATIVE_QA_SHARD:'6/6',OZZYL_RETAIL_NATIVE_QA_PART:'B',
          OZZYL_RETAIL_NATIVE_QA_FOCUS:'R10',OZZYL_LOCAL_R10_FOCUS:'YES',
          R10_BROWSER_QA:'1',R10_SPECIALIZED_QA:'1',POS_SMS_LIVE_ENABLED:'false'
        },out=>{
          if(!out.includes('ISOLATED RETAIL QA: PASS')||
             !/^ok \d+ - R10 Chrome matrix on independently disposable PostgreSQL$/m.test(out)||
             !/^ok \d+ - R10 specialized R02\/R06\/R09 isolated database gates$/m.test(out)||
             !/^# pass 3$/m.test(out)||!/^# fail 0$/m.test(out)||!/^# skipped 0$/m.test(out))
            throw Error('R10 original non-skipped acceptance receipt missing');
          return {originalTests:3,pass:3,fail:0,skipped:0};
        });
      addSkip(state,runDir,'Final independent certification','R10 scoped engineering review only');
      state.status='PASS_WITH_SKIPS';
      return;
    }
    if (state.profile === 'specialized-review') {
      // Each allowlisted harness creates and drops its own uniquely named DB
      // on the attested QA cluster. The base URLs are discovery/admin inputs,
      // never targets for test data. Do not stop or replace the running cluster.
      const base = localQaConfig();
      const env = {
        NODE_ENV: 'test', DATABASE_OWNER_URL: base.ownerUrl, DATABASE_URL: base.appUrl,
        DATABASE_APP_PASSWORD: decodeURIComponent(new URL(base.appUrl).password),
        EMAIL_PROVIDER: 'smtp', SMTP_URL: 'smtp://127.0.0.1:55494',
        SMTP_FROM: 'QA <qa@example.invalid>', OZZYL_QA_MAILPIT_HTTP_PORT: '55493',
        POS_SMS_LIVE_ENABLED: 'false', OZZYL_POS_SMS_OUTBOX_ENABLED: 'false'
      };
      const requireTap = (groups = 1, minimum = 1, marker = '') => out => {
        const nums = key => [...out.matchAll(new RegExp('^# '+key+' (\\d+)\\r?$','gm'))].map(m=>Number(m[1]));
        const pass=nums('pass'), fail=nums('fail'), skipped=nums('skipped');
        if(pass.length!==groups || fail.length!==groups || skipped.length!==groups ||
           pass.some(n=>n<minimum) || fail.some(n=>n!==0) || skipped.some(n=>n!==0) ||
           (marker&&!out.includes(marker))) throw Error('Missing executed, zero-skip specialized evidence');
        return {pass,fail,skipped};
      };
      const requireJson = (label,marker) => out => {
        const rows=out.split(/\r?\n/).flatMap(line=>{try{return [JSON.parse(line)];}catch{return [];}});
        const row=rows.find(x=>x.label===label);
        const values=row?.summary??[];
        if(!row||row.exitCode!==0||!values.some(x=>/^# pass [1-9]/.test(x))||
           !values.includes('# fail 0')||!values.includes('# skipped 0')||!out.includes(marker))
          throw Error('Missing real PG18 evidence: '+label);
        return {summary:values.filter(x=>/^# (pass|fail|skipped) /.test(x)), marker};
      };
      const test = (file) => ['--import','tsx','--test',file];
      const script = (file) => ['--import','tsx',file];
      const jobs = [
        ['Commerce capability restricted writer',test('tests/a00-commerce-shop-capability-pg.test.ts'),{OZZYL_A00_CAPABILITY_PG_QA:'YES'},requireTap()],
        ['Electronics migration and MUS permissions',test('tests/a00-electronics-migration-pg.test.ts'),{OZZYL_A00_MIGRATION_QA:'YES'},requireTap()],
        ['ELEC05 real serial and custody',test('tests/pos-elec05-canonical-pg.test.ts'),{OZZYL_ELEC05_PG_QA:'YES'},requireTap()],
        ['SMS repository and HTTP provider HOLD (no live send)',test('tests/pos-sms-e2e-pg.test.ts'),{POS_SMS_PG_TEST:'YES'},requireTap(1,1,'POS_SMS_ENABLED_HTTP_PROVIDER_ACCEPTANCE_HOLD')],
        ['EMI 12 real PostgreSQL tests, separate container',['scripts/verify-electronics-disposable-pg18.mjs','emi'],{OZZYL_ELECTRONICS_DISPOSABLE_QA:'YES'},requireTap(1,12,'A00_ELECTRONICS_DISPOSABLE_PASS suite=emi')],
        ['RI05/RI07 COGS and consent',script('scripts/verify-a00-ri05-ri07-qa.mjs'),{},requireJson('A00_REAL_DB','A00_RI05_RI07_DISPOSABLE_DATABASE_DROPPED')],
        ['G07/G08 combined inventory',script('scripts/agent05-combined-inventory-pg-qa.ts'),{},requireTap(4,1,'[Agent05 combined] PASS')],
        ['G02 measured pack and return',script('scripts/agent05-inventory-pg-qa.ts'),{OZZYL_A00_G02_ONLY_QA:'YES'},requireTap(1,1,'[agent05] PG18 PASS')],
        ['Verified margin and two-shop COGS',script('scripts/verify-agent07-margin-pg18.mjs'),{},requireJson('REAL_PG18','AGENT07_DISPOSABLE_PG18_DROPPED')],
        ['Smart Pack tenant and stock',script('scripts/smart-pack-disposable-pg-qa.ts'),{},requireTap(1,1,'[Smart Pack PG18] PASS;')],
        ['Storefront canonical reservation',script('scripts/verify-storefront-disposable-qa.ts'),{},requireTap(1,1,'STOREFRONT_DISPOSABLE_PG_QA_PASS')],
        ['Measured order and finance integrity',script('scripts/verify-weighted-stock-qa.mjs'),{OZZYL_A00_SKIPPED_ACCEPTANCE_QA:'YES'},requireTap(2,1,'A00_PREVIOUSLY_SKIPPED_ACCEPTANCE_EXECUTED')],
        ['R06 audit append-only and permissions',test('tests/retail-audit.test.ts'),{R06_REAL_DB:'1',R06_OWNER_URL:base.ownerUrl,R06_APP_URL:base.appUrl},requireTap(1,3)],
        ['R02 private media API',script('scripts/verify-r02-private-media-qa.mjs'),{},out=>{
          const rows=out.split(/\r?\n/).flatMap(line=>{try{return [JSON.parse(line)];}catch{return [];}});
          const result=rows.find(x=>x.status==='PASS');
          if(!result||result.pass<1||result.fail!==0||result.skipped!==0||
             !rows.some(x=>x.randomR02DatabaseRemoved===true))throw Error('Missing executed R02/cleanup evidence');
          return {pass:result.pass,fail:result.fail,skipped:result.skipped,cleanup:true};
        }]
      ];
      let failed=false;
      for (const [name,args,flags,validate] of jobs) {
        try {runStep(state,runDir,name,process.execPath,args,900000,{...env,...flags},validate);}
        catch {failed=true;}
      }
      addSkip(state,runDir,'Independent final certification','Scoped specialized diagnostics only; all other conditional suites and exact-SHA gates remain separate');
      state.status=failed?'FAIL':'PASS_WITH_SKIPS';
      if(failed)process.exitCode=1;
      return;
    }
    if (state.profile === 'migration-review') {
      // Scoped engineering only: each existing harness creates/destroys its
      // own PostgreSQL 18 container; no production DB, migration admission,
      // exact-SHA certification or independent reviewer approval is implied.
      const jobs = [
        ['PG234 disposable forward/rollback/replay qualification (review only)',
          'scripts/a00-234-pg18-forward-qa.mjs', {NODE_ENV:'test'}],
        ['A2 PG232 disposable schema/semantic diagnostics (engineering only)',
          'scripts/a2-independent-sql-232-pg18-qa.mjs',
          {NODE_ENV:'test',AGENT6_V1_DISPOSABLE_PG18:'YES'}]
      ];
      let failed = false;
      for (const [name, script, extraEnv] of jobs) {
        try { runStep(state, runDir, name, process.execPath, [script], 1800000, extraEnv); }
        catch { failed = true; }
      }
      addSkip(state, runDir, 'Independent SQL admission and exact-SHA release acceptance',
        'Review profile is engineering evidence only; immutable published candidate and independent approvals remain required');
      state.status = failed ? 'FAIL' : 'PASS_WITH_SKIPS';
      if (failed) process.exitCode = 1;
      return;
    }
    runStep(state, runDir, 'Install exact locked dependencies', 'npm', ['ci'], 1200000);

    const qaConfig = localQaConfig();
    qaDatabaseName = 'ozzyl_r08_qa_' + createHash('sha256').update(runId).digest('hex').slice(0, 16);
    qaAdminUrl = qaConfig.adminUrl;
    const createStep = {
      name: 'Create unique run-scoped PostgreSQL 18 database',
      status: 'RUNNING',
      startedAt: new Date().toISOString()
    };
    state.steps.push(createStep);
    state.qaDatabase.databaseName = qaDatabaseName;
    state.qaDatabase.cleanup = 'pending';
    writeState(runDir, state);
    try {
      await createRunScopedQaDatabase(qaDatabaseName, qaAdminUrl);
      qaDatabaseCreated = true;
      createStep.status = 'PASS';
    } catch (error) {
      createStep.status = 'FAIL';
      createStep.error = String(error);
      throw error;
    } finally {
      createStep.finishedAt = new Date().toISOString();
      writeState(runDir, state);
    }

    const appUrl = new URL(qaConfig.appUrl);
    const ownerUrl = new URL(qaConfig.ownerUrl);
    appUrl.pathname = '/' + qaDatabaseName;
    ownerUrl.pathname = '/' + qaDatabaseName;
    const qaEnv = {
      NODE_ENV: 'test',
      EMAIL_PROVIDER: 'smtp',
      SMTP_URL: 'smtp://127.0.0.1:55494',
      SMTP_FROM: 'Ozzyl Billing QA <no-reply@ozzyl.invalid>',
      OZZYL_QA_MAILPIT_HTTP_PORT: '55493',
      ENABLE_LOCAL_SIGNUP: 'true',
      DATABASE_URL: appUrl.toString(),
      DATABASE_OWNER_URL: ownerUrl.toString()
    };

    runStep(state, runDir, 'Full local verification: isolated PostgreSQL 18 schema, retail/auth/order integration, operations, build and complete browser E2E',
      'npm', ['run', 'verify:local'], 7200000, qaEnv);
    runStep(state, runDir, 'Pharmacy source regression', 'npm', ['run', 'test:pharmacy:source'], 900000);
    runStep(state, runDir, 'Pharmacy MedEx adapter regression', 'npm', ['run', 'test:pharmacy:medex'], 600000);
    runStep(state, runDir, 'Production dependency advisory audit from local npm CLI',
      'npm', ['audit', '--omit=dev', '--audit-level=high'], 900000);
    // Run exact-SHA PG qualification before Capacitor sync can create native build artifacts.
    runA00IfExactAndPublished(state, runDir);
    runStep(state, runDir, 'Android Capacitor sync and secure native config normalization',
      'npm', ['run', 'mobile:android:sync'], 1800000);
    runStep(state, runDir, 'Android package/source release preflight',
      'npm', ['run', 'mobile:android:release:preflight'], 600000);

    const adb = join(process.env.ANDROID_HOME ?? '/opt/android-sdk', 'platform-tools', 'adb');
    let emulatorReady = false;
    if (existsSync(adb)) {
      const devices = spawnSync(adb, ['devices', '-l'], {encoding: 'utf8', timeout: 15000});
      emulatorReady = devices.status === 0 &&
        String(devices.stdout ?? '').split('\n').some(line => /^emulator-5560\s+device\b/.test(line));
    }
    if (emulatorReady) {
      runStep(state, runDir, 'Android emulator instrumentation acceptance',
        'npm', ['run', 'mobile:android:qa'], 2400000);
    } else {
      addSkip(state, runDir, 'Android emulator instrumentation acceptance',
        'No authorized emulator-5560 is connected; native device/merchant/printer acceptance remains separate');
    }

    const skipped = state.steps.some(step => step.status === 'SKIP');
    state.status = skipped ? 'PASS_WITH_SKIPS' : 'PASS';
  } catch (error) {
    state.status = 'FAIL';
    state.failure = String(error);
    process.exitCode = 1;
  } finally {
    if (qaDatabaseCreated && qaDatabaseName && qaAdminUrl) {
      const cleanupStep = {
        name: 'Drop unique run-scoped PostgreSQL 18 database',
        status: 'RUNNING',
        startedAt: new Date().toISOString()
      };
      state.steps.push(cleanupStep);
      writeState(runDir, state);
      try {
        await dropRunScopedQaDatabase(qaDatabaseName, qaAdminUrl);
        cleanupStep.status = 'PASS';
        state.qaDatabase.cleanup = 'dropped';
      } catch (error) {
        cleanupStep.status = 'FAIL';
        cleanupStep.error = String(error);
        state.qaDatabase.cleanup = 'FAILED';
        state.status = 'FAIL';
        state.failure = state.failure ?? 'Run-scoped PostgreSQL 18 database cleanup failed';
        process.exitCode = 1;
      }
      cleanupStep.finishedAt = new Date().toISOString();
    }
    state.finishedAt = new Date().toISOString();
    writeState(runDir, state);
  }
}

function showStatus(runId) {
  if (!existsSync(RUNS_ROOT)) throw new Error('No local CI runs have been created');
  let selected = runId;
  if (!selected) {
    selected = readdirSync(RUNS_ROOT).filter(name => existsSync(join(RUNS_ROOT, name, 'state.json'))).sort().at(-1);
  }
  if (!selected) throw new Error('No local CI run state found');
  const runDir = join(RUNS_ROOT, selected);
  const state = JSON.parse(readFileSync(join(runDir, 'state.json'), 'utf8'));
  const logPath = join(runDir, 'run.log');
  const logTail = existsSync(logPath)
    ? readFileSync(logPath, 'utf8').split('\n').slice(-70).join('\n')
    : '';
  console.log(JSON.stringify({state, logTail}, null, 2));
}

const [mode = 'start', arg] = process.argv.slice(2);
try {
  if (mode === 'start') startRun();
  else if (mode === 'migration-review') startRun('migration-review');
  else if (mode === 'specialized-review') startRun('specialized-review');
  else if (mode === 'r10-review') startRun('r10-review');
  else if (mode === 'g11-review') startRun('g11-review');
  else if (mode === 'g13-review') startRun('g13-review');
  else if (mode === 'pg247-pg248-review') startRun('pg247-pg248-review');
  else if (mode === 'browser-review') startRun('browser-review',arg);
  else if (mode === 'preflight') console.log(JSON.stringify(attestLocalHost(), null, 2));
  else if (mode === 'run') await runAll(arg);
  else if (mode === 'status') showStatus(arg);
  else throw new Error('Usage: node scripts/local-ci.mjs [start|migration-review|specialized-review|r10-review|g11-review|g13-review|pg247-pg248-review|browser-review START:END or BATCH,BATCH|preflight|status [runId]]');
} catch (error) {
  console.error('LOCAL_CI_BLOCKED ' + String(error.message ?? error));
  process.exitCode = 2;
}
