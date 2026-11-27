import {defineConfig,devices} from '@playwright/test';

export default defineConfig({
 testDir:'.',
 testMatch:'document-ai.browser.spec.ts',
 timeout:60000,
 expect:{timeout:10000},
 workers:1,retries:0,reporter:[['list']],
 projects:[{name:'document-ai-isolated',use:{...devices['Desktop Chrome'],channel:'chrome'}}]
});
