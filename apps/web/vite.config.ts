import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    // 多 agent 并行开发时可用 VITE_DEV_PORT / VITE_API_PROXY_TARGET（同义 VITE_API_TARGET）覆盖，避开被占用的端口
    port: Number(process.env.VITE_DEV_PORT ?? 5173),
    host: true,
    proxy: {
      // 开发期前端不直连后端域名，统一走代理（见 04 文档 6.1）；
      // 目标默认 :3000，端口被占用时可用 VITE_API_PROXY_TARGET 指定本机其他 API 端口
      '/api': {
// 默认代理到本机 3000（见 04 文档 §6.1）；多 worktree / 多 agent 并行开发时用 VITE_API_PROXY_TARGET（同义变量 VITE_API_TARGET）指向自己的 API 端口
        target:
          process.env.VITE_API_PROXY_TARGET ??
          process.env.VITE_API_TARGET ??
          'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
});
