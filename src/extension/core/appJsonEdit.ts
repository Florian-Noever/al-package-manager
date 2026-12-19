import { modify, parse } from 'jsonc-parser';

import { compareVersionTexts } from '../../shared/alVersion';
import { normalizeAppId } from '../../shared/packageId';
import { parseAppJson } from './appJson';

import type { Edit, FormattingOptions } from 'jsonc-parser';

export interface DependencyReference {
    readonly id: string;
    readonly name: string;
    readonly publisher: string;
    readonly version: string;
}

export type AppJsonChange =
    | { readonly kind: 'application'; readonly version: string }
    | { readonly kind: 'platform'; readonly version: string }
    | { readonly kind: 'runtime'; readonly version: string }
    | { readonly kind: 'dependency'; readonly dependency: DependencyReference }
    | { readonly kind: 'removeDependency'; readonly id: string };

export const VersionChange = {
    add: 'add',
    upgrade: 'upgrade',
    same: 'same',
    downgrade: 'downgrade',
} as const;
export type VersionChange = typeof VersionChange[keyof typeof VersionChange];

export function classifyVersionChange(current: string | undefined, next: string): VersionChange {
    if (current === undefined || current === '') {
        return VersionChange.add;
    }
    const difference = compareVersionTexts(next, current);
    if (difference > 0) {
        return VersionChange.upgrade;
    }
    return difference < 0 ? VersionChange.downgrade : VersionChange.same;
}

export function currentVersionFor(text: string, change: AppJsonChange): string | undefined {
    const parsed = parseAppJson(text);
    if (!parsed.ok) {
        return undefined;
    }
    switch (change.kind) {
        case 'application':
            return parsed.app.application;
        case 'platform':
            return parsed.app.platform;
        case 'runtime': {
            const runtime = (parse(text) as { runtime?: unknown } | undefined)?.runtime;
            return typeof runtime === 'string' ? runtime : undefined;
        }
        case 'dependency':
            return parsed.app.dependencies.find(each => each.id === normalizeAppId(change.dependency.id))?.version;
        case 'removeDependency':
            return parsed.app.dependencies.find(each => each.id === normalizeAppId(change.id))?.version;
    }
}

export function editAppJson(text: string, change: AppJsonChange, formatting: FormattingOptions = detectFormatting(text)): Edit[] {
    const options = { formattingOptions: formatting };
    switch (change.kind) {
        case 'application':
            return modify(text, ['application'], change.version, options);
        case 'platform':
            return modify(text, ['platform'], change.version, options);
        case 'runtime':
            return modify(text, ['runtime'], change.version, options);
        case 'dependency':
            return editDependency(text, change.dependency, formatting);
        case 'removeDependency': {
            const parsed = parseAppJson(text);
            const existing = parsed.ok ? parsed.app.dependencies.find(each => each.id === normalizeAppId(change.id)) : undefined;
            return existing ? modify(text, ['dependencies', existing.index], undefined, options) : [];
        }
    }
}

export function applyTextEdits(text: string, edits: readonly Edit[]): string {
    return [...edits]
        .sort((a, b) => b.offset - a.offset)
        .reduce((result, edit) => result.slice(0, edit.offset) + edit.content + result.slice(edit.offset + edit.length), text);
}

export function detectFormatting(text: string): FormattingOptions {
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const indented = /\n([ \t]+)\S/.exec(text);
    const indent = indented?.[1] ?? '    ';
    return indent.startsWith('\t')
        ? { insertSpaces: false, tabSize: 4, eol }
        : { insertSpaces: true, tabSize: Math.max(1, Math.min(8, indent.length)), eol };
}

function editDependency(text: string, dependency: DependencyReference, formatting: FormattingOptions): Edit[] {
    const options = { formattingOptions: formatting };
    const parsed = parseAppJson(text);
    if (!parsed.ok) {
        return [];
    }
    const id = normalizeAppId(dependency.id);
    const existing = parsed.app.dependencies.find(each => each.id === id);
    if (existing) {
        const edits: Edit[] = [];
        let current = text;
        const set = (property: string, value: string): void => {
            const step = modify(current, ['dependencies', existing.index, property], value, options);
            current = applyTextEdits(current, step);
            edits.push(...step);
        };
        if (existing.version !== dependency.version) {
            set('version', dependency.version);
        }
        if (dependency.name && existing.name !== dependency.name) {
            set('name', dependency.name);
        }
        if (dependency.publisher && existing.publisher !== dependency.publisher) {
            set('publisher', dependency.publisher);
        }
        return edits.length <= 1 ? edits : [wholeDocumentEdit(text, current)];
    }
    const value = {
        id: dependency.id,
        name: dependency.name,
        publisher: dependency.publisher,
        version: dependency.version,
    };
    const raw = rawDependencies(text);
    if (raw === undefined) {
        return modify(text, ['dependencies'], [value], options);
    }
    return modify(text, ['dependencies', raw], value, { ...options, isArrayInsertion: true });
}

function rawDependencies(text: string): number | undefined {
    const root: unknown = parse(text, [], { allowTrailingComma: true });
    if (typeof root !== 'object' || root === null) {
        return undefined;
    }
    const dependencies = (root as Record<string, unknown>).dependencies;
    return Array.isArray(dependencies) ? dependencies.length : undefined;
}

function wholeDocumentEdit(before: string, after: string): Edit {
    return { offset: 0, length: before.length, content: after };
}
