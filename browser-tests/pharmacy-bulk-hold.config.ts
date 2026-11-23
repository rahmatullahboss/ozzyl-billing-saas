import {defineConfig,devices} from '@playwright/test';
export default defineConfig({testDir:'.',testMatch:'pharmacy-bulk-hold.spec.ts',workers:1,timeout:45000,reporter:[['list']],
 use:{baseURL:'http://127.0.0.1:5308',trace:'retain-on-failure'},projects:[{name:'chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
 webServer:{command:'node ../node_modules/vite/bin/vite.js .. --host 127.0.0.1 --port 5308 --strictPort',
 url:'http://127.0.0.1:5308/browser-tests/pharmacy-relocation-harness.html',timeout:45000,reuseExistingServer:false}});
