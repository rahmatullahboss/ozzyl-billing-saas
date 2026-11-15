import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
  testDir:'.',testMatch:'mus02b.spec.ts',
  timeout:45000,expect:{timeout:10000},workers:1,retries:0,reporter:[['list']],
  projects:[{name:'mus02b-isolated',use:{...devices['Desktop Chrome'],channel:'chrome'}}]
});
