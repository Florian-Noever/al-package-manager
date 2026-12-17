import { availableParallelism, totalmem } from 'node:os';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

const resolvePath = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

const VSCODE_MOCK = resolvePath('./src/test/__mocks__/vscode.ts');
const SHARED = resolvePath('./src/shared');

const WORKER_MEMORY = 512 * 1024 * 1024;
const MAX_WORKERS = Math.max(1, Math.min(availableParallelism(), Math.floor(totalmem() / WORKER_MEMORY)));

/**
 * Four projects:
 *
 *   data    — pure logic. No alias for `vscode`, deliberately: a data test that imports it
 *             fails to resolve, which proves src/shared, src/extension/core and
 *             src/extension/formats stay free of it.
 *   host    — `vscode` aliased to the hand-written mock.
 *   webview — jsdom, the Vue plugin, and an `acquireVsCodeApi` stub.
 *   repo    — checks on the repository: the manifest, the docs and the shipped files.
 */
export default defineConfig({
    test: {
        maxWorkers: MAX_WORKERS,
        projects: [
            {
                test: {
                    name: 'data',
                    environment: 'node',
                    include: ['src/test/data/**/*.test.ts'],
                },
            },
            {
                test: {
                    name: 'repo',
                    environment: 'node',
                    include: ['src/test/repo/**/*.test.ts'],
                },
            },
            {
                resolve: {
                    alias: { vscode: VSCODE_MOCK },
                },
                test: {
                    name: 'host',
                    environment: 'node',
                    include: ['src/test/host/**/*.test.ts'],
                    setupFiles: [resolvePath('./src/test/setup/host.ts')],
                },
            },
            {
                plugins: [vue()],
                resolve: {
                    alias: { '@shared': SHARED },
                },
                test: {
                    name: 'webview',
                    environment: 'jsdom',
                    include: ['src/test/webview/**/*.test.ts'],
                    setupFiles: [resolvePath('./src/test/webview/support/setup.ts')],
                },
            },
        ],
    },
});
