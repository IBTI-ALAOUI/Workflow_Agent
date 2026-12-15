import { startVitest } from 'vitest/node';

const result = await startVitest('test', [], {
    run: true,
    reporter: 'verbose',
}, {
    config: process.cwd() + '/vitest.config.ts',
});

process.exit(result ? 0 : 1);
