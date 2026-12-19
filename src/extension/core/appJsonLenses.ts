import { findNodeAtLocation, parseTree } from 'jsonc-parser';

import { formatVersion } from '../../shared/alVersion';
import { WellKnownApp, isGuid, normalizeAppId } from '../../shared/packageId';
import { ResolutionKind } from './missingAnalysis';

import type { AppAnalysis } from './missingAnalysis';
import type { Node } from 'jsonc-parser';

export type LensAction =
    | { readonly kind: 'restore'; readonly appIds: readonly string[] }
    | { readonly kind: 'update'; readonly appId: string }
    | { readonly kind: 'show'; readonly appId: string }
    | { readonly kind: 'checkUpdates' }
    | { readonly kind: 'none' };

export interface LensSpec {
    readonly offset: number;
    readonly title: string;
    readonly action: LensAction;
}

export interface LensInput {
    readonly text: string;
    readonly analysis: AppAnalysis;
    readonly updates: ReadonlyMap<string, string> | undefined;
}

export function appJsonLenses(input: LensInput): LensSpec[] {
    const root = parseTree(input.text, [], { allowTrailingComma: true });
    if (!root) {
        return [];
    }
    const lenses: LensSpec[] = [];
    for (const [property, appId] of [['application', WellKnownApp.application], ['platform', WellKnownApp.platform]] as const) {
        const node = findNodeAtLocation(root, [property]);
        if (node) {
            lenses.push(...statusLenses(propertyOffset(node), appId, input));
        }
    }
    const dependencies = findNodeAtLocation(root, ['dependencies']);
    if (dependencies?.type === 'array') {
        lenses.push(...summaryLenses(propertyOffset(dependencies), input));
        for (const element of dependencies.children ?? []) {
            const appId = dependencyId(element);
            if (appId) {
                lenses.push(...statusLenses(element.offset, appId, input));
            }
        }
    }
    return lenses;
}

function summaryLenses(offset: number, input: LensInput): LensSpec[] {
    const { analysis, updates } = input;
    const missing = analysis.missing.length;
    const total = new Set([...analysis.resolutions.keys(), ...analysis.missing.map(item => item.appId)]).size;
    const lenses: LensSpec[] = [{
        offset,
        title: missing > 0 ? `⚠ ${missing} of ${total} packages missing: restore` : `✓ all ${total} packages present`,
        action: missing > 0 ? { kind: 'restore', appIds: [] } : { kind: 'none' },
    }];
    if (!updates) {
        lenses.push({ offset, title: 'Check for updates', action: { kind: 'checkUpdates' } });
    } else {
        const count = [...analysis.resolutions.keys()].filter(appId => updates.has(appId)).length;
        lenses.push({ offset, title: count > 0 ? `↑ ${count} ${count === 1 ? 'update' : 'updates'} available` : 'Up to date', action: { kind: 'none' } });
    }
    return lenses;
}

function statusLenses(offset: number, appId: string, input: LensInput): LensSpec[] {
    const resolution = input.analysis.resolutions.get(appId);
    const missing = input.analysis.missing.find(item => item.appId === appId);
    if (missing || resolution?.kind === ResolutionKind.missing) {
        const needs = missing?.range.min ? `, needs ≥ ${formatVersion(missing.range.min)}` : '';
        const title = missing?.installedVersion ? `⚠ ${missing.installedVersion} installed${needs}: restore` : `⚠ missing${needs}: restore`;
        return [{ offset, title, action: { kind: 'restore', appIds: [appId] } }];
    }
    if (resolution?.kind === ResolutionKind.workspace) {
        return [{ offset, title: `✓ in this workspace${resolution.workspaceApp ? ` (${resolution.workspaceApp.name})` : ''}`, action: { kind: 'none' } }];
    }
    if (resolution?.kind !== ResolutionKind.installed || !resolution.installed) {
        return [];
    }
    const lenses: LensSpec[] = [{ offset, title: `✓ ${resolution.installed.versionText} installed`, action: { kind: 'show', appId } }];
    const available = input.updates?.get(appId);
    if (available) {
        lenses.push({ offset, title: `↑ ${available} available`, action: { kind: 'update', appId } });
    }
    return lenses;
}

function dependencyId(element: Node): string | undefined {
    if (element.type !== 'object') {
        return undefined;
    }
    for (const key of ['id', 'appId']) {
        const value = findNodeAtLocation(element, [key])?.value;
        if (typeof value === 'string' && isGuid(normalizeAppId(value))) {
            return normalizeAppId(value);
        }
    }
    return undefined;
}

function propertyOffset(node: Node): number {
    return node.parent?.type === 'property' ? node.parent.offset : node.offset;
}
