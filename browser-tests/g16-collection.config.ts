import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
 testDir:'.',testMatch:'g16-collection.spec.ts',timeout:45000,expect:{timeout:10000},workers:1,retries:0,reporter:[['list']],
 use:{baseURL:'http://127.0.0.1:5297',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[{name:'collection-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
 webServer:{command:'node ../node_modules/vite/bin/vite.js .. --host 127.0.0.1 --port 5297 --strictPort',
 env:{VITE_G16_BRANCH_UI_ENABLED:'true'},url:'http://127.0.0.1:5297/browser-tests/g16-collection-harness.html',timeout:45000,reuseExistingServer:false}
});
