/** CP82 *actual built* POSNEXT React entrypoint, not synthetic route fixture.
 * Runs Vite preview from local dist/web, with all API calls browser-mocked.
 */
import {defineConfig,devices} from '@playwright/test';
import {fileURLToPath} from 'node:url';
const url='http://127.0.0.1:5188';
if(process.env.CP82_APP_BROWSER_URL!==url||
   process.env.CI||process.env.GITHUB_ACTIONS||process.env.NODE_ENV==='production')
 throw Error('CP82 real-app browser QA requires explicit local-only URL and nonproduction mode');
export default defineConfig({
 testDir:'.',testMatch:'cp82-real-app-browser.spec.ts',
 timeout:45_000,expect:{timeout:10_000},workers:1,retries:0,
 reporter:[['list']],
 use:{baseURL:url,trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[{name:'cp82-local-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
 webServer:{
   cwd:fileURLToPath(new URL('../',import.meta.url)),
   command:'node ./node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5188 --strictPort',
   url,reuseExistingServer:false,timeout:30000
 }
});
