import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'.',testMatch:'public-storefront.mock.spec.ts',
  timeout:45000,expect:{timeout:10000},workers:1,retries:0,
  reporter:[['list']],use:{baseURL:'http://127.0.0.1:5176',trace:'retain-on-failure'},
  projects:[{name:'storefront-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:{command:'WEB_PORT=5176 npm run dev:web',
    url:'http://127.0.0.1:5176/',reuseExistingServer:false,timeout:30000}
});
