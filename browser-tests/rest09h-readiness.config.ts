import {defineConfig} from '@playwright/test';import {fileURLToPath} from 'node:url';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('REST09H_LOCAL_BROWSER_ONLY');
export default defineConfig({testDir:'.',testMatch:['rest09h-readiness.spec.ts','rest09i-finance-refresh.spec.ts'],
 workers:1,retries:0,reporter:'list',timeout:30000,use:{baseURL:'http://127.0.0.1:5201',
 channel:'chrome',viewport:{width:375,height:800}},
 webServer:{cwd:fileURLToPath(new URL('../',import.meta.url)),
 command:'node ./node_modules/vite/bin/vite.js --config browser-tests/rest09h-readiness.vite.ts --host 127.0.0.1 --port 5201 --strictPort',
 url:'http://127.0.0.1:5201/browser-tests/rest09h-readiness-fixture.html',
 reuseExistingServer:true,timeout:30000}});