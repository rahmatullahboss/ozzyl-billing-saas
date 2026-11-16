import {defineConfig,devices} from '@playwright/test';
export default defineConfig({testDir:'.',testMatch:'invoice-customer.spec.ts',
  timeout:60000,expect:{timeout:10000},workers:1,retries:0,reporter:[['list']],
  projects:[{name:'invoice-customer-chromium',use:{...devices['Desktop Chrome'],channel:'chrome',acceptDownloads:true}}]
});
