import { defineConfig } from 'vitest/config';

// Тесты работают с собранным кодом: esbuild не поддерживает метаданные декораторов Nest.
export default defineConfig({ test: { include: ['test/**/*.test.ts'],  testTimeout: 20_000, hookTimeout: 40_000, globalSetup: './test/setup.ts' } });
