import * as vscode from 'vscode';

import { Tab } from '../shared/dto';
import { CredentialService } from './auth/credentialService';
import { CatalogService } from './catalog/catalogService';
import { createStoreResolver } from './catalog/storeLookup';
import { GlobalPackageCache } from './operations/globalCache';
import { PackageOperations } from './operations/packageOperations';
import { Provenance } from './operations/provenance';
import { affectsAlSettings, readAlSettings } from './services/alSettings';
import { Logger } from './services/logger';
import { RestoreOnOpen, SETTINGS_SECTION, affectsSettings, readSettings } from './services/settings';
import { ALGO_SETTINGS_GLOB, readAlGoFeeds } from './sources/alGoFeeds';
import { addSource, resetSources } from './sources/sourceCommands';
import { SourceRegistry } from './sources/sourceRegistry';
import { AppJsonLensProvider, LensCommand } from './ui/appJsonLensProvider';
import { ManagerController } from './ui/controller';
import { OperationRunner } from './ui/operationRunner';
import { changeBusinessCentralVersion } from './ui/versionAssistant';
import { ViewHub } from './ui/viewHub';
import { MissingStatusBar, ManagerPanel, PANEL_VIEW_TYPE, SIDEBAR_VIEW_ID, SidebarProvider } from './ui/views';
import { ActiveAppTracker } from './workspace/activeAppTracker';
import { writeLockFiles } from './workspace/lockFiles';
import { WorkspaceModel } from './workspace/workspaceModel';

import type { AlGoFeed } from './core/alGo';

const DISPLAY_NAME = 'AL Package Manager';

export interface AlpmApi {
    readonly model: WorkspaceModel;
    readonly controller: ManagerController;
    readonly operations: PackageOperations;
    readonly catalogs: CatalogService;
}

export function activate(context: vscode.ExtensionContext): AlpmApi {
    Logger.initialize(context, DISPLAY_NAME);
    const packageVersion = (context.extension.packageJSON as { version?: unknown }).version;
    const version = typeof packageVersion === 'string' ? packageVersion : '0.0.0';

    const userAgent = `al-package-manager/${version} (VS Code ${vscode.version})`;
    const credentials = new CredentialService(context, () => readSettings().credentialProviderPath);
    const registry = new SourceRegistry(credentials, userAgent);
    let alGoFeeds: readonly AlGoFeed[] = [];
    const reloadSources = (): void => registry.reload(readSettings(), readAlSettings(), alGoFeeds);
    const refreshAlGoFeeds = async (): Promise<void> => {
        const next = readSettings().useAlGoFeeds ? await readAlGoFeeds() : [];
        if (JSON.stringify(next) !== JSON.stringify(alGoFeeds)) {
            alGoFeeds = next;
            reloadSources();
        }
    };
    reloadSources();
    void refreshAlGoFeeds();
    const alGoSettingsWatcher = vscode.workspace.createFileSystemWatcher(ALGO_SETTINGS_GLOB);
    const catalogs = new CatalogService(context.globalStorageUri, registry, () => {
        const settings = readSettings();
        return { maxAgeHours: settings.catalogMaxAgeHours, prerelease: settings.includePrerelease };
    });
    const model = new WorkspaceModel();
    const tracker = new ActiveAppTracker();
    const cache = new GlobalPackageCache(context.globalStorageUri, () => readSettings().cacheMaxSizeMB * 1024 * 1024);
    const provenance = new Provenance(context.workspaceState);
    const hub = new ViewHub();
    const runner = new OperationRunner(hub);
    const operations = new PackageOperations({ model, registry, cache, provenance, run: runner.run });
    const store = createStoreResolver(context.globalStorageUri, registry, userAgent);
    const controller = new ManagerController({ context, model, tracker, registry, catalogs, credentials, operations, cache, provenance, hub, runner, store });
    const statusBar = new MissingStatusBar();
    const lenses = new AppJsonLensProvider(model, () => ({ rows: controller.availableUpdates, checked: controller.updatesChecked }));

    const open = (): void => ManagerPanel.show(context.extensionUri, hub);
    context.subscriptions.push(
        credentials,
        registry,
        catalogs,
        model,
        tracker,
        runner,
        controller,
        statusBar,
        alGoSettingsWatcher,
        alGoSettingsWatcher.onDidCreate(() => refreshAlGoFeeds()),
        alGoSettingsWatcher.onDidChange(() => refreshAlGoFeeds()),
        alGoSettingsWatcher.onDidDelete(() => refreshAlGoFeeds()),
        vscode.workspace.onDidGrantWorkspaceTrust(() => refreshAlGoFeeds()),
        { dispose: () => void store.flush() },
        controller.onDidChangeMissing(count => statusBar.update(count)),
        lenses,
        controller.onDidChangeMissing(() => lenses.refresh()),
        vscode.languages.registerCodeLensProvider({ pattern: '**/app.json' }, lenses),
        vscode.commands.registerCommand(LensCommand.restore, async (appKey: string, appIds: readonly string[]) => {
            const app = model.appByKey(appKey);
            if (app) {
                await controller.restore(appIds.length > 0 ? appIds : undefined, [app]);
            }
        }),
        vscode.commands.registerCommand(LensCommand.update, (appId: string) => controller.updateWithChoice(appId)),
        vscode.commands.registerCommand(LensCommand.show, (appId: string) => {
            open();
            controller.navigate({ packageKey: appId });
        }),
        vscode.commands.registerCommand(LensCommand.checkUpdates, () => controller.checkUpdates()),
        vscode.window.registerWebviewViewProvider(SIDEBAR_VIEW_ID, new SidebarProvider(context.extensionUri, hub)),
        vscode.window.registerWebviewPanelSerializer(PANEL_VIEW_TYPE, {
            deserializeWebviewPanel: (panel: vscode.WebviewPanel) => {
                ManagerPanel.revive(panel, context.extensionUri, hub);
                return Promise.resolve();
            },
        }),
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (event.affectsConfiguration(`${SETTINGS_SECTION}.appSource`)) {
                controller.resetIcons();
            }
            if (event.affectsConfiguration(`${SETTINGS_SECTION}.feeds`) || affectsAlSettings(event)) {
                reloadSources();
                void refreshAlGoFeeds();
            } else if (affectsSettings(event)) {
                controller.schedulePush();
            }
        }),
        vscode.commands.registerCommand('alpm.open', open),
        vscode.commands.registerCommand('alpm.openForApp', (uri?: vscode.Uri) => controller.openForApp(uri)),
        vscode.commands.registerCommand('alpm.changeBusinessCentralVersion', (uri?: vscode.Uri) => changeBusinessCentralVersion(controller, model, uri)),
        vscode.commands.registerCommand('alpm.writeLockFiles', async () => {
            await model.refresh();
            const written = await writeLockFiles(model, model.apps, true);
            const turnOn = 'Use Them for Restore';
            const enabled = model.apps.every(app => readSettings(app.folder).lockFile);
            const choice = await vscode.window.showInformationMessage(
                `${written === 0 ? 'The lock files were up to date' : `Wrote ${written} lock file${written === 1 ? '' : 's'}`}.${enabled ? '' : ' Restore uses them once alpm.restore.lockFile is on.'}`,
                ...(enabled ? [] : [turnOn]),
            );
            if (choice === turnOn) {
                await vscode.workspace.getConfiguration(SETTINGS_SECTION).update('restore.lockFile', true, vscode.ConfigurationTarget.Workspace);
            }
        }),
        vscode.commands.registerCommand('alpm.showMissing', () => {
            open();
            controller.navigate({ tab: Tab.missing });
        }),
        vscode.commands.registerCommand('alpm.search', async () => {
            const query = await vscode.window.showInputBox({ title: DISPLAY_NAME, prompt: 'Search packages by name, publisher or app ID' });
            if (query !== undefined) {
                open();
                controller.navigate({ tab: Tab.browse, query });
            }
        }),
        vscode.commands.registerCommand('alpm.restore', () => controller.restore()),
        vscode.commands.registerCommand('alpm.updateAll', () => controller.updateAll()),
        vscode.commands.registerCommand('alpm.refresh', () => controller.refresh()),
        vscode.commands.registerCommand('alpm.manageSources', () => vscode.commands.executeCommand('workbench.action.openSettings', 'alpm.feeds')),
        vscode.commands.registerCommand('alpm.addSource', async () => {
            const url = await addSource();
            if (url) {
                const signIn = 'Sign in';
                const added = registry.all().find(source => source.descriptor.url === url);
                if (added?.descriptor.authentication && await vscode.window.showInformationMessage(`Added ${added.descriptor.name}.`, signIn) === signIn) {
                    await controller.signIn(added.id);
                }
            }
        }),
        vscode.commands.registerCommand('alpm.signIn', () => controller.signIn()),
        vscode.commands.registerCommand('alpm.signOut', () => controller.signOut()),
        vscode.commands.registerCommand('alpm.resetSources', () => resetSources()),
        vscode.commands.registerCommand('alpm.removeOldVersions', () => controller.removeOldVersions()),
        vscode.commands.registerCommand('alpm.clearCache', async () => {
            const size = await cache.totalSize();
            const clear = 'Clear';
            const choice = await vscode.window.showWarningMessage(
                `Clear the download cache (${(size / (1024 * 1024)).toFixed(0)} MB)? Packages already in your workspaces stay where they are.`,
                { modal: true },
                clear,
            );
            if (choice === clear) {
                await cache.clear();
            }
        }),
        vscode.commands.registerCommand('alpm.showLog', () => Logger.show()),
    );

    let prompted = false;
    context.subscriptions.push(model.onDidChange(() => {
        if (prompted || !model.isReady || model.scanning) {
            return;
        }
        prompted = true;
        const missing = controller.missingCount();
        statusBar.update(missing);
        if (missing > 0) {
            void promptRestore(missing, model, controller);
        }
    }));

    model.start();
    Logger.info(`Activated ${DISPLAY_NAME} ${version}.`);
    return { model, controller, operations, catalogs };
}

export function deactivate(): void { }

async function promptRestore(missing: number, model: WorkspaceModel, controller: ManagerController): Promise<void> {
    const mode = readSettings().restoreOnOpen;
    if (mode === RestoreOnOpen.off) {
        return;
    }
    if (mode === RestoreOnOpen.auto) {
        await controller.restore(undefined, model.apps);
        return;
    }
    const restore = 'Restore';
    const show = 'Show';
    const never = "Don't ask again";
    const choice = await vscode.window.showInformationMessage(
        `${missing} dependenc${missing === 1 ? 'y is' : 'ies are'} missing from the package cache.`,
        restore,
        show,
        never,
    );
    if (choice === restore) {
        await controller.restore(undefined, model.apps);
    } else if (choice === show) {
        await vscode.commands.executeCommand('alpm.showMissing');
    } else if (choice === never) {
        await vscode.workspace.getConfiguration(SETTINGS_SECTION).update('restore.onOpen', RestoreOnOpen.off, vscode.ConfigurationTarget.Global);
    }
}
