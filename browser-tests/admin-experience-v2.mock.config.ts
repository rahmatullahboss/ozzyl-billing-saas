import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'.',testMatch:'admin-experience-v2.mock.spec.ts',
  timeout:60_000,expect:{timeout:10_000},workers:1,retries:0,
  reporter:[['list']],use:{baseURL:'http://127.0.0.1:5219',trace:'retain-on-failure',screenshot:'only-on-failure'},
  projects:[{name:'admin-v2-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:{command:'WEB_PORT=5219 npm run dev:web',
    url:'http://127.0.0.1:5219/',reuseExistingServer:false,timeout:30000}
});
