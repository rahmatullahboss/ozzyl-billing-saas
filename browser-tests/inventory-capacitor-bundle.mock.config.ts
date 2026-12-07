import {defineConfig,devices} from '@playwright/test';
export default defineConfig({testDir:'.',testMatch:'inventory-capacitor-bundle.mock.spec.ts',timeout:45000,expect:{timeout:12000},workers:1,retries:0,use:{...devices['Desktop Chrome'],channel:'chrome',trace:'retain-on-failure',screenshot:'only-on-failure'}});
