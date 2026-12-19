import * as assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';

import { IDS } from './mockFeed';

import type { AlpmApi } from '../../extension/extension';

const workspace = process.env.ALPM_TEST_WORKSPACE ?? '';
const cache = join(workspace, 'sales', '.alpackages');
const OPTIONS = { includeDependencies: true, preferSource: false, dependencyVersion: 'followAl', replaceOtherVersions: true } as const;

async function waitFor(condition: () => boolean, timeoutMs = 30_000): Promise<void> {
    const start = Date.now();
    while (!condition()) {
        if (Date.now() - start > timeoutMs) {
            throw new Error('Timed out waiting for the condition');
        }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
}

function cachedFiles(): string[] {
    return existsSync(cache) ? readdirSync(cache).filter(name => name.endsWith('.app')).sort() : [];
}

describe('AL Package Manager', () => {
    let api: AlpmApi;

    before(async () => {
        const extension = vscode.extensions.getExtension<AlpmApi>('Florian-Noever.al-package-manager');
        assert.ok(extension, 'the extension is installed');
        api = await extension.activate();
        await waitFor(() => api.model.isReady && !api.model.scanning && api.model.apps.length === 1);
    });

    it('finds the app and what it is missing', () => {
        const app = api.model.apps[0];
        assert.strictEqual(app?.appJson?.name, 'Sales Ext');
        assert.strictEqual(app.country, 'W1');
        const missing = api.model.missing(api.model.apps).map(entry => entry.item.name).sort();
        assert.deepStrictEqual(missing, ['Application', 'Contoso Library', 'System']);
    });

    it('restores the whole dependency tree into .alpackages', async () => {
        await api.controller.restore(undefined, api.model.apps);
        assert.deepStrictEqual(cachedFiles(), [
            'Contoso_Contoso Library_1.0.0.0.app',
            'Microsoft_Application_27.0.1.1.app',
            'Microsoft_Base Application_27.0.1.1.app',
            'Microsoft_System Application_27.0.1.1.app',
            'Microsoft_System_27.0.500.0.app',
        ]);
        await api.model.refresh();
        assert.deepStrictEqual(api.model.missing(api.model.apps).map(entry => entry.item.name), []);
    });

    it('records the restored versions in the lock file', () => {
        const lock = JSON.parse(readFileSync(join(workspace, 'sales', 'alpm.lock.json'), 'utf8')) as { packages: Record<string, { name: string; version: string }> };
        assert.deepStrictEqual(Object.values(lock.packages).map(each => `${each.name} ${each.version}`).sort(), [
            'Application 27.0.1.1',
            'Base Application 27.0.1.1',
            'Contoso Library 1.0.0.0',
            'System 27.0.500.0',
            'System Application 27.0.1.1',
        ]);
    });

    it('labels the dependencies in app.json', async () => {
        const uri = vscode.Uri.file(join(workspace, 'sales', 'app.json'));
        await vscode.workspace.openTextDocument(uri);
        const lenses = await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', uri);
        const titles = lenses.map(lens => lens.command?.title ?? '');
        assert.ok(titles.includes('✓ 1.0.0.0 installed'), titles.join(' | '));
        assert.ok(titles.some(title => /^✓ all \d+ packages present$/.test(title)), titles.join(' | '));
        assert.ok(titles.includes('Check for updates'), titles.join(' | '));
    });

    it('installs a package and adds it to app.json', async () => {
        const app = api.model.apps[0];
        assert.ok(app);
        const summary = await api.operations.install(`Contoso.ContosoReports.symbols.${IDS.reports}`, '2.0.0.0', [app], OPTIONS);
        assert.deepStrictEqual(summary?.failed, []);
        assert.ok(cachedFiles().includes('Contoso_Contoso Reports_2.0.0.0.app'));
        const appJson = JSON.parse(readFileSync(join(workspace, 'sales', 'app.json'), 'utf8')) as { dependencies: { id: string; name: string; version: string }[] };
        assert.deepStrictEqual(appJson.dependencies.map(each => [each.name, each.version]), [
            ['Contoso Library', '1.0.0.0'],
            ['Contoso Reports', '2.0.0.0'],
        ]);
    });

    it('finds newer versions in the same major', async () => {
        await api.model.refresh();
        await api.controller.checkUpdates();
        const updates = api.controller.availableUpdates.map(row => `${row.name} ${row.currentVersion} → ${row.availableVersion}`);
        assert.deepStrictEqual(updates, ['Contoso Library 1.0.0.0 → 1.2.0.0']);
    });

    it('updates a package and replaces the old file', async () => {
        const app = api.model.apps[0];
        assert.ok(app);
        await api.operations.update([{ packageId: `Contoso.ContosoLibrary.symbols.${IDS.library}`, versionText: '1.2.0.0', appId: IDS.library }], [app], OPTIONS, true);
        const files = cachedFiles();
        assert.ok(files.includes('Contoso_Contoso Library_1.2.0.0.app'));
        assert.ok(!files.includes('Contoso_Contoso Library_1.0.0.0.app'));
        const appJson = JSON.parse(readFileSync(join(workspace, 'sales', 'app.json'), 'utf8')) as { dependencies: { name: string; version: string }[] };
        assert.strictEqual(appJson.dependencies.find(each => each.name === 'Contoso Library')?.version, '1.2.0.0');
    });

    it('removes a package from the cache', async () => {
        await api.model.refresh();
        const reports = api.model.installedFor(api.model.apps).find(each => each.appId === IDS.reports);
        assert.ok(reports);
        await api.operations.removeFiles([reports]);
        assert.ok(!cachedFiles().includes('Contoso_Contoso Reports_2.0.0.0.app'));
    });

    it('opens the package manager in an editor tab', async () => {
        await vscode.commands.executeCommand('alpm.open');
        await waitFor(() => vscode.window.tabGroups.all.some(group => group.tabs.some(tab => tab.label === 'AL Package Manager')));
    });

    it('moves an app to another Business Central version', async () => {
        const window = vscode.window as unknown as Record<string, unknown>;
        const originals = { showQuickPick: window.showQuickPick, showWarningMessage: window.showWarningMessage };
        const offered: string[] = [];
        let preview = '';
        window.showQuickPick = (items: readonly { label: string }[]) => {
            offered.push(...items.map(item => item.label));
            return Promise.resolve(items.find(item => item.label === 'Business Central 28'));
        };
        window.showWarningMessage = (message: string, options: { detail?: string }) => {
            preview = `${message}\n${options.detail ?? ''}`;
            return Promise.resolve('Change app.json Only');
        };
        try {
            const uri = vscode.Uri.file(join(workspace, 'sales', 'app.json'));
            await vscode.commands.executeCommand('alpm.changeBusinessCentralVersion', uri);
        } finally {
            Object.assign(window, originals);
        }
        assert.deepStrictEqual(offered, ['Business Central 28', 'Business Central 27']);
        assert.ok(preview.includes('application 27.0.0.0 → 28.0.0.0'), preview);
        assert.ok(preview.includes('platform 27.0.0.0 → 28.0.0.0'), preview);
        assert.ok(!preview.includes('Contoso Library'), preview);
        const appJson = JSON.parse(readFileSync(join(workspace, 'sales', 'app.json'), 'utf8')) as { application: string; platform: string };
        assert.strictEqual(appJson.application, '28.0.0.0');
        assert.strictEqual(appJson.platform, '28.0.0.0');
    });

    it('renders the views', async function () {
        const screenshots = process.env.ALPM_SCREENSHOTS;
        if (!screenshots) {
            this.skip();
        }
        await vscode.commands.executeCommand('workbench.view.extension.alpm');
        await vscode.commands.executeCommand('alpm.open');
        await new Promise(resolve => setTimeout(resolve, 4000));
        api.controller.navigate({ packageKey: IDS.library });
        await new Promise(resolve => setTimeout(resolve, 3000));
        execFileSync('import', ['-window', 'root', join(screenshots, 'vscode-browse.png')]);
        api.controller.navigate({ tab: 'installed' });
        await new Promise(resolve => setTimeout(resolve, 1500));
        execFileSync('import', ['-window', 'root', join(screenshots, 'vscode-installed.png')]);
    });
});
