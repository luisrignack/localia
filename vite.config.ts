import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const CERT_FILE = resolve('certs/dev.crt');
const KEY_FILE = resolve('certs/dev.key');

export default defineConfig(({ command }) => {
  let https: { cert: Buffer; key: Buffer } | undefined;

  if (command === 'serve') {
    if (!existsSync(CERT_FILE) || !existsSync(KEY_FILE)) {
      throw new Error(
        'Faltan los certificados de desarrollo (certs/dev.crt y certs/dev.key). ' +
          'Ejecuta: npm run certs:dev',
      );
    }
    https = { cert: readFileSync(CERT_FILE), key: readFileSync(KEY_FILE) };
  }

  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      port: 9443,
      // Falla en vez de saltar a otro puerto si el 9443 está ocupado.
      strictPort: true,
      https,
      proxy: {
        '/api': {
          // El backend de desarrollo sirve HTTPS con el mismo certificado.
          target: 'https://127.0.0.1:3001',
          changeOrigin: false,
          secure: false,
        },
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      target: 'es2022',
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom', 'react-router-dom'],
            markdown: ['react-markdown', 'remark-gfm'],
          },
        },
      },
    },
  };
});
