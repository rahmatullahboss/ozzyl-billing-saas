import {defineConfig,devices} from '@playwright/test';

// Visual receipt tests only: isolated Vite instance, no API or PostgreSQL.
export default defineConfig({
  testDir: '.',
  testMatch: ['photo-thermal-receipts.spec.ts','photo-receipt-layout.spec.ts','print-raster-legibility.spec.ts','thermal-single-source.spec.ts'],
  timeout: 45000, workers:1, retries:0, reporter:[['list']],
  use:{baseURL:'http://127.0.0.1:5295'},
  projects:[{name:'local-chrome',use:{...devices['Desktop Chrome'],channel:'chrome'}}],
  webServer:[{
    command:'npm run dev:web -- --port 5295 --strictPort',
    url:'http://127.0.0.1:5295/login',
    timeout:30000,
    reuseExistingServer:false
  }]
});
