import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'.',testMatch:'gl-fiscal.spec.ts',timeout:45000,expect:{timeout:10000},
  workers:1,retries:0,reporter:[['list']],
  use:{baseURL:'http://127.0.0.1:5199',trace:'retain-on-failure',screenshot:'only-on-failure'},
  projects:[{name:'gl-fiscal-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:{
    command:'node ../node_modules/vite/bin/vite.js .. --host 127.0.0.1 --port 5199 --strictPort',
    url:'http://127.0.0.1:5199/browser-tests/gl-chart-harness.html',
    timeout:45000,reuseExistingServer:false
  }
});
