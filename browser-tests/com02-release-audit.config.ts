import{defineConfig}from'@playwright/test';import{fileURLToPath}from'node:url';
if(process.env.NODE_ENV==='production'||process.env.CI||process.env.GITHUB_ACTIONS||process.env.CODESPACES)throw Error('LOCAL_BROWSER_QA_ONLY');
export default defineConfig({testDir:'.',testMatch:'com02-release-audit.spec.ts',
 timeout:30000,workers:1,retries:0,reporter:'list',
 use:{baseURL:'http://127.0.0.1:5193',channel:'chrome',viewport:{width:360,height:780}},
 webServer:{cwd:fileURLToPath(new URL('../',import.meta.url)),
  command:'node ./node_modules/vite/bin/vite.js --config browser-tests/com02-release-audit.vite.ts --host 127.0.0.1 --port 5193 --strictPort',
  url:'http://127.0.0.1:5193/browser-tests/com02-release-audit-fixture.html',
  reuseExistingServer:false,timeout:30000}});
