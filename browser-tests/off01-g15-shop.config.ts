import{defineConfig}from'@playwright/test';import{fileURLToPath}from'node:url';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)
 throw Error('LOCAL_BROWSER_QA_ONLY');
export default defineConfig({testDir:'.',testMatch:'off01-g15-shop.spec.ts',timeout:30000,
 workers:1,retries:0,reporter:'list',
 use:{baseURL:'http://127.0.0.1:5194',channel:'chrome',viewport:{width:360,height:800}},
 webServer:{cwd:fileURLToPath(new URL('../',import.meta.url)),
  command:'node ./node_modules/vite/bin/vite.js --config browser-tests/off01-g15-shop.vite.ts --host 127.0.0.1 --port 5194 --strictPort',
  url:'http://127.0.0.1:5194/browser-tests/off01-g15-shop-fixture.html',
  reuseExistingServer:false,timeout:30000}});