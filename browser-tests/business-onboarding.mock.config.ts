import {defineConfig,devices} from '@playwright/test';
export default defineConfig({testDir:'.',testMatch:'business-onboarding.mock.spec.ts',
  timeout:60000,expect:{timeout:12000},workers:1,retries:0,
  use:{baseURL:'http://127.0.0.1:5238',trace:'retain-on-failure',screenshot:'only-on-failure'},
  projects:[{name:'onboarding-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:{command:'WEB_PORT=5238 npm run dev:web',url:'http://127.0.0.1:5238/',reuseExistingServer:false,timeout:30000}});
