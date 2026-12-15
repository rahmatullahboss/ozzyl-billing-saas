import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
 testDir:'.',testMatch:'gl05af-return-cost.spec.ts',
 timeout:25000,expect:{timeout:8000},workers:1,retries:0,reporter:[['list']],
 use:{baseURL:'http://127.0.0.1:5399',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[{name:'return-review-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
 webServer:{command:'node ../node_modules/vite/bin/vite.js .. --host 127.0.0.1 --port 5399 --strictPort',
  url:'http://127.0.0.1:5399/browser-tests/gl05af-return-cost-harness.html',
  timeout:45000,reuseExistingServer:false}
});
