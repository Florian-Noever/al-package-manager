import * as vscode from 'vscode';
import { parse } from 'jsonc-parser';

import { compareVersions, formatVersion, parseVersion } from '../../shared/alVersion';
import { WellKnownApp } from '../../shared/packageId';
import { requiredApplication } from '../core/compatibility';
import { chooseVariant } from '../core/resolver';
import { describeChange, planVersionChange } from '../core/upgradePlan';
import { applyAppJsonChange, versionToWrite } from '../operations/packageOperations';
import { readAlSettings } from '../services/alSettings';
import { readSettings } from '../services/settings';

import type { AlVersion } from '../../shared/alVersion';
import type { AppJsonChange } from '../core/appJsonEdit';
import type { AppPlan, DependencyInput, DependencyOption, PlannedChange } from '../core/upgradePlan';
import type { WorkspaceApp, WorkspaceModel } from '../workspace/workspaceModel';
import type { ManagerController } from './controller';

const TITLE = 'Change the Business Central version';

export async function changeBusinessCentralVersion(controller: ManagerController, model: WorkspaceModel, uri?: vscode.Uri): Promise<void> {
    const apps = await controller.appsFor('Change the Business Central version of', uri);
    if (!apps || apps.length === 0) {
        return;
    }
    const country = controller.countryOf(apps);
    const enforceMinor = readAlSettings(apps[0]?.folder).enforceMinorVersion;
    const target = await pickTarget(controller, apps, country, enforceMinor);
    if (!target) {
        return;
    }
    const plans = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `Looking for versions for Business Central ${label(target, enforceMinor)}…` },
        () => Promise.all(apps.map(async app => ({ app, plan: await planFor(controller, model, app, target, country, enforceMinor) }))),
    );
    const changes = plans.reduce((count, each) => count + each.plan.changes.length, 0);
    if (changes === 0) {
        void vscode.window.showInformationMessage(`${names(apps)} already ${apps.length === 1 ? 'targets' : 'target'} Business Central ${label(target, enforceMinor)}.${problemText(plans)}`);
        return;
    }
    const restore = 'Change and Restore';
    const only = 'Change app.json Only';
    const choice = await vscode.window.showWarningMessage(
        `Move ${names(apps)} to Business Central ${label(target, enforceMinor)}?`,
        { modal: true, detail: plans.map(({ app, plan }) => summary(app, plan)).join('\n\n') },
        restore,
        only,
    );
    if (choice !== restore && choice !== only) {
        return;
    }
    for (const { app, plan } of plans) {
        const save = readSettings(app.folder).saveAppJson;
        for (const change of plan.changes) {
            await applyAppJsonChange(app, toAppJsonChange(change), save);
        }
    }
    await model.refresh();
    if (choice === restore) {
        await controller.restore(undefined, apps.map(app => model.appByKey(app.key) ?? app));
    }
}

async function pickTarget(controller: ManagerController, apps: readonly WorkspaceApp[], country: string, enforceMinor: boolean): Promise<AlVersion | undefined> {
    const catalog = controller.packageCatalog;
    const choice = chooseVariant(await catalog.candidates(WellKnownApp.application).catch(() => []), country);
    if (!choice.primary) {
        void vscode.window.showWarningMessage('No package source offers the Application package, so the Business Central versions are unknown.');
        return undefined;
    }
    const versions = (await catalog.versions(choice.primary)).filter(version => version.prerelease === '');
    const newest = new Map<string, AlVersion & { text: string }>();
    for (const version of versions) {
        const key = label(version, enforceMinor);
        const known = newest.get(key);
        if (!known || compareVersions(version, known) > 0) {
            newest.set(key, version);
        }
    }
    const current = new Set(apps.flatMap(app => {
        const version = parseVersion(app.appJson?.application ?? '');
        return version ? [label(version, enforceMinor)] : [];
    }));
    const items = [...newest.values()].sort((a, b) => compareVersions(b, a)).map(version => ({
        label: `Business Central ${label(version, enforceMinor)}`,
        description: current.has(label(version, enforceMinor)) ? 'current' : undefined,
        detail: `Newest Application: ${version.text}`,
        version: { ...version, build: 0, revision: 0, minor: enforceMinor ? version.minor : 0, prerelease: '' },
    }));
    return (await vscode.window.showQuickPick(items, { title: TITLE, placeHolder: `Which version should ${names(apps)} target?` }))?.version;
}

async function planFor(controller: ManagerController, model: WorkspaceModel, app: WorkspaceApp, target: AlVersion, country: string, enforceMinor: boolean): Promise<AppPlan> {
    const appJson = app.appJson;
    if (!appJson) {
        return { changes: [], problems: [] };
    }
    const settings = readSettings(app.folder);
    const workspaceIds = new Set(model.apps.flatMap(each => (each.appJson ? [each.appJson.id.toLowerCase()] : [])));
    const dependencies = await Promise.all(appJson.dependencies.map(async (dependency): Promise<DependencyInput> => ({
        id: dependency.id,
        name: dependency.name,
        publisher: dependency.publisher,
        current: dependency.version,
        inWorkspace: workspaceIds.has(dependency.id),
        options: workspaceIds.has(dependency.id) ? [] : await optionsFor(controller, dependency.id, country),
    })));
    return planVersionChange(
        { application: appJson.application, platform: appJson.platform, runtime: await runtimeOf(app.uri), dependencies },
        target,
        enforceMinor,
        version => versionToWrite(version, settings.versionFormat),
    );
}

async function optionsFor(controller: ManagerController, appId: string, country: string): Promise<DependencyOption[] | undefined> {
    const catalog = controller.packageCatalog;
    const primary = chooseVariant(await catalog.candidates(appId).catch(() => []), country).primary;
    if (!primary) {
        return undefined;
    }
    const microsoft = primary.parsed.publisher.toLowerCase() === 'microsoft';
    const [versions, requirements] = await Promise.all([
        catalog.versions(primary).catch(() => []),
        microsoft ? Promise.resolve(new Map()) : catalog.dependenciesByVersion(primary).catch(() => new Map()),
    ]);
    return versions.map(version => ({ version, text: version.text, required: requiredApplication(primary.packageId, version, requirements.get(formatVersion(version))) }));
}

async function runtimeOf(uri: vscode.Uri): Promise<string | undefined> {
    try {
        const runtime = (parse((await vscode.workspace.openTextDocument(uri)).getText()) as { runtime?: unknown } | undefined)?.runtime;
        return typeof runtime === 'string' ? runtime : undefined;
    } catch {
        return undefined;
    }
}

function toAppJsonChange(change: PlannedChange): AppJsonChange {
    return change.kind === 'dependency'
        ? { kind: 'dependency', dependency: { id: change.id, name: change.name, publisher: change.publisher, version: change.to } }
        : { kind: change.kind, version: change.to };
}

function summary(app: WorkspaceApp, plan: AppPlan): string {
    const lines = [`${app.appJson?.name ?? app.folderLabel}:`, ...plan.changes.map(change => `  ${describeChange(change)}`), ...plan.problems.map(problem => `  ⚠ ${problem}, so it stays`)];
    return lines.join('\n');
}

function problemText(plans: readonly { plan: AppPlan }[]): string {
    const problems = plans.flatMap(each => each.plan.problems);
    return problems.length > 0 ? ` ${problems.join('; ')}.` : '';
}

function names(apps: readonly WorkspaceApp[]): string {
    return apps.map(app => app.appJson?.name ?? app.folderLabel).join(', ');
}

function label(version: AlVersion, withMinor: boolean): string {
    return withMinor ? `${version.major}.${version.minor}` : String(version.major);
}
