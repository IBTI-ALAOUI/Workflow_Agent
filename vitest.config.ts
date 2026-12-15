import { defineConfig } from 'vitest/config';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    test: {
        include: ['shared/src/**/*.test.ts', 'engine/src/**/*.test.ts', 'frontend/src/**/*.test.{ts,tsx}'],
        environment: 'node',
    },
    resolve: {
        alias: {
            '@workflow/shared': path.join(root, 'shared/src/index.ts'),
        },
    },
});
