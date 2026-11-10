import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'.',testMatch:'ri02-product-intelligence.spec.ts',
  timeout:45000,expect:{timeout:10000},workers:1,retries:0,
  reporter:[['list']],
  use:{baseURL:'http://127.0.0.1:5189',trace:'retain-on-failure',screenshot:'only-on-failure'},
  projects:[{name:'ri02-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:{
    command:'node ../node_modules/vite/bin/vite.js .. --host 127.0.0.1 --port 5189 --strictPort',
    url:'http://127.0.0.1:5189/browser-tests/ri02-product-intelligence-harness.html',
    timeout:45000,reuseExistingServer:false
  }
});
