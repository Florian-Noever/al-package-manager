import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runTests } from '@vscode/test-electron';

import { IDS, startMockFeed } from './integration/mockFeed';

async function main(): Promise<void> {
    const root = resolve(__dirname, '..', '..');
    const feed = await startMockFeed();
    const workspace = mkdtempSync(join(tmpdir(), 'alpm-workspace-'));
    mkdirSync(join(workspace, 'sales'), { recursive: true });
    mkdirSync(join(workspace, '.vscode'), { recursive: true });
    writeFileSync(join(workspace, 'sales', 'app.json'), `${JSON.stringify({
        id: '11111111-2222-3333-4444-555555555555',
        name: 'Sales Ext',
        publisher: 'Contoso',
        version: '1.0.0.0',
        dependencies: [
            { id: IDS.library, name: 'Contoso Library', publisher: 'Contoso', version: '1.0.0.0' },
        ],
        platform: '27.0.0.0',
        application: '27.0.0.0',
        runtime: '16.0',
    }, null, 2)}\n`);
    writeFileSync(join(workspace, '.vscode', 'settings.json'), JSON.stringify({
        'alpm.feeds.public': [{ name: 'Mock feed', url: feed.url }],
        'alpm.feeds.useAlNugetFeeds': false,
        'alpm.countryRegion': 'w1',
        'alpm.restore.onOpen': 'off',
        'alpm.download.preferSource': false,
        'alpm.appSource.lookup': false,
        'alpm.restore.lockFile': true,
    }, null, 2));
    const userData = mkdtempSync(join(tmpdir(), 'alpm-user-'));
    mkdirSync(join(userData, 'User'), { recursive: true });
    writeFileSync(join(userData, 'User', 'settings.json'), JSON.stringify({
        'window.newWindowDimensions': 'maximized',
        'workbench.startupEditor': 'none',
        'workbench.colorTheme': 'Default Dark Modern',
        'chat.disableAIFeatures': true,
    }));
    try {
        await runTests({
            extensionDevelopmentPath: root,
            extensionTestsPath: join(root, 'out', 'test', 'integration', 'index.js'),
            launchArgs: [workspace, '--disable-extensions', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', `--user-data-dir=${userData}`],
            extensionTestsEnv: {
                ALPM_TEST_WORKSPACE: workspace,
                ...(process.env.ALPM_SCREENSHOTS ? { ALPM_SCREENSHOTS: process.env.ALPM_SCREENSHOTS } : {}),
            },
        });
    } finally {
        await feed.close();
        rmSync(workspace, { recursive: true, force: true });
        rmSync(userData, { recursive: true, force: true });
    }
}

main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exit(1);
});
