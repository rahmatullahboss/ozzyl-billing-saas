/** CP88 local-only gate regression.
 * Verifies the real restore entrypoint rejects hosted execution before any
 * production configuration/log/R2 interaction. No credentials are supplied.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const runner=fileURLToPath(new URL('../scripts/cp88-r2-joined-media-restore-qa.mjs',import.meta.url));

for(const [name,flags] of [
  ['CI', {CI:'1'}],
  ['GitHub Actions', {GITHUB_ACTIONS:'true'}],
  ['production application environment', {NODE_ENV:'production'}]
]){
  test('CP88 actual recovery runner fails closed in '+name,()=>{
    const result=spawnSync(process.execPath,[runner],{
      cwd:root,
      env:{
        CP88_R2_QA_READONLY:'YES',
        CP88_EXPECTED_SHA:'a'.repeat(40),
        NODE_ENV:'test',
        ...flags
      },
      encoding:'utf8',
      timeout:10000
    });
    assert.equal(result.status,1,'Guard must fail before R2 access');
    assert.match(result.stderr,/CP88 exact clean SHA \+ local-only R2 read opt-in required/);
    assert.equal(result.stdout,'','Never print a misleading recovery PASS');
  });
}

test('CP88 is never configured as a GitHub-hosted QA job',()=>{
  assert.equal(existsSync(new URL('../.github/workflows/cp88-restore-qa.yml',import.meta.url)),false);
});
