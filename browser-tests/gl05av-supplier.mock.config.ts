import {defineConfig,devices} from '@playwright/test';
export default defineConfig({testDir:'.',testMatch:'gl05av-supplier.mock.spec.ts',
 timeout:45000,expect:{timeout:12000},workers:1,retries:0,
 use:{baseURL:'http://127.0.0.1:5298',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[{name:'gl05av-owner-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
 webServer:{command:'WEB_PORT=5298 npm run dev:web',
  url:'http://127.0.0.1:5298/gl05av-supplier-preview.html',
  reuseExistingServer:false,timeout:30000}});
