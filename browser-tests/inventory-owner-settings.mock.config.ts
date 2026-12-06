import {defineConfig,devices} from '@playwright/test';
export default defineConfig({testDir:'.',testMatch:'inventory-owner-settings.mock.spec.ts',
  timeout:60000,expect:{timeout:12000},workers:1,retries:0,
  use:{baseURL:'http://127.0.0.1:5247',trace:'retain-on-failure',screenshot:'only-on-failure'},
  projects:[{name:'inventory-settings-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:{command:'WEB_PORT=5247 npm run dev:web',url:'http://127.0.0.1:5247/',reuseExistingServer:false,timeout:30000}});
