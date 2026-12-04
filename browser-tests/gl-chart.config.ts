import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'.',testMatch:'gl-chart.spec.ts',timeout:45000,expect:{timeout:10000},
  workers:1,retries:0,reporter:[['list']],
  use:{baseURL:'http://127.0.0.1:5198',trace:'retain-on-failure',screenshot:'only-on-failure'},
  projects:[{name:'gl-chart-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:{
    command:'node ../node_modules/vite/bin/vite.js .. --host 127.0.0.1 --port 5198 --strictPort',
    url:'http://127.0.0.1:5198/browser-tests/gl-chart-harness.html',
    timeout:45000,reuseExistingServer:false
  }
});
