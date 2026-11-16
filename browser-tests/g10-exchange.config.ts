import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'.',testMatch:'g10-exchange.spec.ts',workers:1,retries:0,
  timeout:45000,expect:{timeout:10000},reporter:[['list']],
  projects:[{name:'g10-ui-isolated',use:{...devices['Desktop Chrome'],channel:'chrome'}}]
});
