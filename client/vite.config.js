import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Two single-page apps share one build: the public website (index.html)
// and the admin dashboard (admin/index.html). Their stylesheets are kept apart.
const spaFallback = () => ({
  name: 'smmcaptain-spa-fallback',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const [path, query = ''] = (req.url || '').split('?');
      const isPageRequest = req.method === 'GET' && !path.startsWith('/api') && !path.startsWith('/@') &&
        !path.includes('.') && req.headers.accept?.includes('text/html');
      if (isPageRequest) {
        const isAdmin = path === '/admin' || path.startsWith('/admin/');
        req.url = `${isAdmin ? '/admin/index.html' : '/index.html'}${query ? `?${query}` : ''}`;
      }
      next();
    });
  }
});

export default defineConfig({
  plugins: [react(), spaFallback()],
  appType: 'mpa',
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:5000'
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        admin: resolve(import.meta.dirname, 'admin/index.html')
      }
    }
  }
});
