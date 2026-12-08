import{defineConfig}from'@playwright/test';import{fileURLToPath}from'node:url';if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('ISOLATED_BROWSER_ONLY');
export default defineConfig({testDir:'.',testMatch:'com01-manual-link.spec.ts',workers:1,retries:0,reporter:'list',timeout:30000,
 use:{baseURL:'http://127.0.0.1:5189',channel:'chrome',viewport:{width:360,height:780}},
 webServer:{cwd:fileURLToPath(new URL('../',import.meta.url)),
 command:'node ./node_modules/vite/bin/vite.js --config browser-tests/com01-manual-link.vite.ts --host 127.0.0.1 --port 5189 --strictPort',
 url:'http://127.0.0.1:5189/browser-tests/com01-manual-link-fixture.html',reuseExistingServer:false,timeout:30000}});