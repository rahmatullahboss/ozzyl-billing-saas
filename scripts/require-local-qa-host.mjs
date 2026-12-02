import {hostname} from 'node:os';

const remoteRunnerKeys = [
  'GITHUB_ACTIONS','CODESPACES','GITLAB_CI','JENKINS_URL','BUILDKITE',
  'CIRCLECI','TF_BUILD','APPVEYOR','TEAMCITY_VERSION','RUNNER_NAME',
  'RUNNER_TEMP','GITHUB_RUN_ID','GITHUB_WORKSPACE','BUILD_BUILDID',
  'CI_SERVER','CODEBUILD_BUILD_ID','BITBUCKET_BUILD_NUMBER'
];
const localCi = process.env.OZZYL_LOCAL_CI === '1' &&
  process.env.OZZYL_LOCAL_CI_HOST === 'pcare' &&
  process.platform === 'linux' &&
  hostname() === 'pcare';
const blocked = remoteRunnerKeys.filter((key) => Boolean(process.env[key]));
if (process.env.CI && !localCi) blocked.push('CI');
if (process.env.OZZYL_LOCAL_CI && !localCi) blocked.push('OZZYL_LOCAL_CI_HOST');
if (blocked.length) {
  console.error(`LOCAL_ONLY_QA_HOST_REQUIRED: refusing hosted/remote QA on ${blocked.join(",")}`);
  process.exit(2);
}
