import { defineConfig, devices } from '@playwright/test';

const qaApiPort=Number(process.env.API_PORT??8788);
const qaWebPort=Number(process.env.WEB_PORT??5175);
export default defineConfig({
  testDir: './browser-tests',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:'+qaWebPort,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  projects: [
    { name: 'local-chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } }
  ],
  webServer: [
    {
      command: 'npm run dev:api',
      url: 'http://127.0.0.1:'+qaApiPort+'/api/health',
      timeout: 30_000,
      reuseExistingServer: false
    },
    {
      command: 'npm run dev:web',
      url: 'http://127.0.0.1:'+qaWebPort+'/',
      timeout: 30_000,
      reuseExistingServer: false
    }
  ]
});
