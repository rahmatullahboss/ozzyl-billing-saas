import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'.',testMatch:'expense-ui.spec.ts',
  timeout:45_000,expect:{timeout:10_000},retries:0,workers:1,
  reporter:[['list']],
  use:{baseURL:'http://127.0.0.1:5175',trace:'retain-on-failure'},
  projects:[{name:'expense-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:{
    command:'npm run dev:web',
    url:'http://127.0.0.1:5175/expense-ui-fixture.html',
    timeout:40_000,reuseExistingServer:false
  }
});
