import {defineConfig} from '@playwright/test';import {fileURLToPath} from 'node:url';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('REST09F_LOCAL_BROWSER_ONLY');
export default defineConfig({testDir:'.',testMatch:'rest09f-menu.spec.ts',workers:1,retries:0,reporter:'list',timeout:30000,
 use:{baseURL:'http://127.0.0.1:5198',channel:'chrome',viewport:{width:375,height:812}},
 webServer:{cwd:fileURLToPath(new URL('../',import.meta.url)),
 command:'node ./node_modules/vite/bin/vite.js --config browser-tests/rest09f-menu.vite.ts --host 127.0.0.1 --port 5198 --strictPort',
 url:'http://127.0.0.1:5198/browser-tests/rest09f-menu-fixture.html',reuseExistingServer:false,timeout:30000}});