import {defineConfig,devices} from '@playwright/test';
export default defineConfig({testDir:'.',testMatch:'purchase-barcode.spec.ts',timeout:30000,workers:1,retries:0,reporter:'list',
 use:{baseURL:'http://127.0.0.1:5317',trace:'retain-on-failure',viewport:{width:390,height:844}},
 projects:[{name:'chrome',use:{...devices['Desktop Chrome'],channel:'chrome',viewport:{width:390,height:844}}}],
 webServer:{command:'node ../node_modules/vite/bin/vite.js .. --host 127.0.0.1 --port 5317 --strictPort',url:'http://127.0.0.1:5317/browser-tests/g16-receipt-harness.html',timeout:45000,reuseExistingServer:false}});
