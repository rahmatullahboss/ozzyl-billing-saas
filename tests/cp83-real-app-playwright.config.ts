/** CP83 built POSNEXT app Owner/Cashier intelligence mounting.
 * API responses are strictly local synthetic mocks; security is separately
 * verified against the actual disposable PG18/Fastify integration runner.
 */
import {defineConfig,devices} from '@playwright/test';
import {fileURLToPath} from 'node:url';
const url='http://127.0.0.1:5188';
if(process.env.CP83_APP_BROWSER_URL!==url||process.env.CI||
   process.env.GITHUB_ACTIONS||process.env.NODE_ENV==='production')
 throw Error('CP83 built-app browser requires explicit local-only opt-in');
export default defineConfig({
 testDir:'.',testMatch:'cp83-real-app-browser.spec.ts',
 timeout:45000,expect:{timeout:12000},workers:1,retries:0,
 reporter:[['list']],use:{baseURL:url,trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[{name:'cp83-owner-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
 webServer:{cwd:fileURLToPath(new URL('../',import.meta.url)),
   command:'node ./node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5188 --strictPort',
   url,reuseExistingServer:false,timeout:30000}
});
