/**
 * Dealer A05 isolated synthetic browser QA ONLY.
 * Vite serves test fixtures on 127.0.0.1; no Fastify, database,
 * production domain, real user session or merchant data involved.
 * Use: A05_BROWSER_URL=http://127.0.0.1:5187
 *      npx playwright test --config tests/dealer-a05-playwright.config.ts
 */
import {defineConfig,devices} from '@playwright/test';
import {fileURLToPath} from 'node:url';

const expectedUrl='http://127.0.0.1:5187';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS)
  throw new Error('Dealer synthetic browser QA must run locally, never in production or CI');
if(process.env.A05_BROWSER_URL!==expectedUrl)
  throw new Error('Explicit exact A05_BROWSER_URL= '+expectedUrl+' is required');

export default defineConfig({
  testDir:'.',
  testMatch:'cp82-public-portal-browser.spec.ts',
  timeout:45_000,
  expect:{timeout:10_000},
  workers:1,
  retries:0,
  reporter:[['list']],
  use:{baseURL:expectedUrl,trace:'retain-on-failure',screenshot:'only-on-failure'},
  projects:[{name:'a05-local-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:{
    cwd:fileURLToPath(new URL('../',import.meta.url)),
    command:'node ./node_modules/vite/bin/vite.js tests/dealer-a05-fixture --host 127.0.0.1 --port 5187 --strictPort',
    url:expectedUrl,
    reuseExistingServer:false,
    timeout:30_000
  }
});
