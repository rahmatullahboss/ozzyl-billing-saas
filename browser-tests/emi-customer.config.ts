import {defineConfig,devices} from '@playwright/test';
export default defineConfig({testDir:'.',testMatch:'emi-customer.spec.ts',
  timeout:45000,expect:{timeout:10000},workers:1,retries:0,reporter:[['list']],
  projects:[{name:'emi-customer-chromium',use:{...devices['Desktop Chrome'],channel:'chrome'}}]
});
