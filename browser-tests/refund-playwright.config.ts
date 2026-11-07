import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'.',testMatch:'refund-ux.spec.ts',timeout:30_000,
  expect:{timeout:5_000},retries:0,workers:1,reporter:[['list']],
  outputDir:'../test-results/a02-refund',
  use:{baseURL:'http://127.0.0.1:5187',trace:'retain-on-failure'},
  projects:[{name:'a02-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:process.env.A02_STATIC_FIXTURE==='1'?undefined:{command:'npm run dev:web -- --port 5187',url:'http://127.0.0.1:5187/',timeout:30_000,reuseExistingServer:false}
});
