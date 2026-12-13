import {defineConfig} from '@playwright/test';
import {fileURLToPath} from 'node:url';
import {hostname} from 'node:os';
if(process.env.NODE_ENV==='production'||hostname()!=='pcare'||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_QA_ONLY');
export default defineConfig({testDir:'.',testMatch:'hr-payroll.spec.ts',timeout:30000,workers:1,retries:0,reporter:'list',use:{baseURL:'http://127.0.0.1:5195',channel:'chrome',viewport:{width:360,height:800}},webServer:{cwd:fileURLToPath(new URL('../',import.meta.url)),command:'node ./node_modules/vite/bin/vite.js --config browser-tests/com02-settings.vite.ts --host 127.0.0.1 --port 5195 --strictPort',url:'http://127.0.0.1:5195/browser-tests/hr-payroll-fixture.html',reuseExistingServer:false,timeout:30000}});
