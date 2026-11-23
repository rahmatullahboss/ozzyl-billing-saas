import {defineConfig,devices} from '@playwright/test';
export default defineConfig({testDir:'.',testMatch:['g16-origin-recovery.spec.ts','g16-one-sided-custody.spec.ts'],workers:1,timeout:45000,
 reporter:[['list']],use:{baseURL:'http://127.0.0.1:5308',trace:'retain-on-failure'},
 projects:[{name:'chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
 webServer:{command:'node ../node_modules/vite/bin/vite.js .. --host 127.0.0.1 --port 5308 --strictPort',env:{VITE_G16_BRANCH_UI_ENABLED:'true'},
 url:'http://127.0.0.1:5308/browser-tests/g16-origin-recovery-harness.html',timeout:60000,reuseExistingServer:false}});
