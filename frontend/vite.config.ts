import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

// Backend ciblé par le proxy /api :
//  - par défaut : API FastAPI (port 8000, préfixe /api/v1)
//  - API_BACKEND=spring : API Spring Boot (port 3001, routes /api/... sans réécriture)
const spring = process.env.API_BACKEND === 'spring';

export default defineConfig({
    plugins: [react()],
    define: { __API_BACKEND__: JSON.stringify(spring ? 'spring' : 'fastapi') },
    resolve: {
        alias: {
            '@': path.resolve(__dirname, './src'),
            '@workflow/shared': path.resolve(__dirname, '../shared/src/index.ts'),
        },
    },
    server: {
        port: 5173,
        proxy: {
            // Envois de formulaire (trigger « formulaire ») : route publique de l'API Spring
            ...(spring ? { '/hooks': { target: process.env.API_TARGET || 'http://localhost:3001', changeOrigin: true } } : {}),
            '/api': spring
                ? { target: process.env.API_TARGET || 'http://localhost:3001', changeOrigin: true }
                : {
                    target: 'http://localhost:8000',
                    changeOrigin: true,
                    followRedirects: true,
                    rewrite: (p) => p.replace(/^\/api/, '/api/v1'),
                },
        },
    },
    optimizeDeps: {
        include: [],
    },
});
