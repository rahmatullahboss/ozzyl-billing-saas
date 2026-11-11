import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'.',testMatch:'g11-campaign-draft.spec.ts',timeout:45000,
  expect:{timeout:10000},workers:1,retries:0,reporter:[['list']],
  projects:[{name:'g11-isolated',use:{...devices['Desktop Chrome'],channel:'chrome'}}]
});
