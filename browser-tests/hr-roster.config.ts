import {defineConfig} from '@playwright/test';
import {fileURLToPath} from 'node:url';
import {hostname} from 'node:os';
if(process.env.NODE_ENV==='production'||hostname()!=='pcare'||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_QA_ONLY');
export default defineConfig({testDir:'.',testMatch:'hr-roster.spec.ts',timeout:30000,workers:1,retries:0,reporter:'list',use:{baseURL:'http://127.0.0.1:5196',channel:'chrome',viewport:{width:360,height:800}},webServer:{cwd:fileURLToPath(new URL('../',import.meta.url)),command:'node ./node_modules/vite/bin/vite.js --config browser-tests/com02-settings.vite.ts --host 127.0.0.1 --port 5196 --strictPort',url:'http://127.0.0.1:5196/browser-tests/hr-roster-fixture.html',reuseExistingServer:false,timeout:30000}});
