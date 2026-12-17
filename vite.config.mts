import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

/**
 * Two HTML files, each with one job:
 *   media/webview.html — the host's template. Placeholders are filled in at runtime.
 *   index.html         — the Vite dev-server entry for `dev:webview`, with sample data. Not shipped.
 */
export default defineConfig(({ mode }) => ({
    plugins: [vue()],
    // Vue's bundler build reads process.env.NODE_ENV, which does not exist in a webview.
    define: {
        'process.env.NODE_ENV': JSON.stringify(mode === 'development' ? 'development' : 'production'),
    },
    resolve: {
        alias: {
            '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)),
        },
    },
    // `public/` is the build output, not a static-asset source.
    publicDir: false,
    build: {
        // One IIFE bundle, no code splitting: the webview CSP forbids dynamic imports.
        lib: {
            entry: fileURLToPath(new URL('./src/webview/main.ts', import.meta.url)),
            formats: ['iife'],
            name: 'AlPackageManagerWebview',
            fileName: () => 'app.js',
        },
        outDir: 'public',
        emptyOutDir: false,
        cssCodeSplit: false,
        assetsInlineLimit: 8192,
        sourcemap: false,
        rollupOptions: {
            output: {
                assetFileNames: (info) => {
                    const name = info.names?.[0] ?? '';
                    return name.endsWith('.css') ? 'styles.css' : (name || '[name][extname]');
                },
            },
        },
    },
}));
