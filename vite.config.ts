import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const qaApiPort=Number(process.env.API_PORT??8788);
const qaWebPort=Number(process.env.WEB_PORT??5175);
export default defineConfig({
  plugins: [react()],
  root: 'web',
  server: {
    port: qaWebPort,
    strictPort: true,
    host: '127.0.0.1',
    proxy: { '/api': { target: 'http://127.0.0.1:'+qaApiPort, changeOrigin: false } }
  },
  build: { outDir: '../dist/web', emptyOutDir: true }
});
