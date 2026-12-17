import * as esbuild from 'esbuild';

const watch = process.argv.includes('--watch');
const tests = process.argv.includes('--tests');
const smoke = process.argv.includes('--smoke');

/** @type {import('esbuild').Plugin} */
const esbuildProblemMatcherPlugin = {
    name: 'esbuild-problem-matcher',

    setup(build) {
        const target = build.initialOptions.outfile;
        build.onStart(() => {
            console.log(`[watch] build started (${target})`);
        });
        build.onEnd((result) => {
            result.errors.forEach(({ text, location }) => {
                console.error(`✘ [ERROR] ${text}`);
                if (location) {
                    console.error(`    ${location.file}:${location.line}:${location.column}:`);
                }
            });
            console.log(`[watch] build finished (${target})`);
        });
    },
};

/** @type {import('esbuild').BuildOptions} */
const base = {
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node22',
    mainFields: ['module', 'main'],
    sourcemap: true,
    sourcesContent: false,
    logLevel: 'silent',
};

/** @type {import('esbuild').BuildOptions} */
const extension = {
    ...base,
    entryPoints: ['src/extension/extension.ts'],
    outfile: 'out/extension.js',
    external: ['vscode'],
};

async function buildTests() {
    await Promise.all([
        esbuild.build({
            ...base,
            entryPoints: ['src/test/runIntegration.ts'],
            outfile: 'out/test/runIntegration.js',
            external: ['vscode', '@vscode/test-electron'],
        }),
        esbuild.build({
            ...base,
            entryPoints: ['src/test/integration/index.ts'],
            outfile: 'out/test/integration/index.js',
            external: ['vscode', 'mocha'],
        }),
    ]);
}

async function buildSmoke() {
    await esbuild.build({
        ...base,
        entryPoints: ['src/test/smoke/smoke.ts'],
        outfile: 'out/smoke/smoke.js',
    });
}

async function main() {
    if (tests) {
        await buildTests();
        return;
    }
    if (smoke) {
        await buildSmoke();
        return;
    }

    const context = await esbuild.context({ ...extension, plugins: [esbuildProblemMatcherPlugin] });

    if (watch) {
        await context.watch();
        return;
    }

    await context.rebuild();
    await context.dispose();
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
