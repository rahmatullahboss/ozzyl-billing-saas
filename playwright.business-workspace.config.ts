import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
 testDir:'./browser-tests',testMatch:['business-workspace.mock.spec.ts','business-onboarding.mock.spec.ts','restaurant-operations.mock.spec.ts','restaurant-kitchen.mock.spec.ts','restaurant-recipe.mock.spec.ts','restaurant-ingredient-readiness.mock.spec.ts','pharmacy-custody.mock.spec.ts'],timeout:60000,
 workers:1,retries:0,reporter:[['list']],
 use:{baseURL:'http://127.0.0.1:5187',...devices['Desktop Chrome'],channel:'chrome',trace:'retain-on-failure',screenshot:'only-on-failure'},
 webServer:[{command:'npm run dev:web -- --host 127.0.0.1 --port 5187',url:'http://127.0.0.1:5187/',timeout:45000,reuseExistingServer:false}]
});
