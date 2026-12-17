import { parse, printParseErrorCode } from 'jsonc-parser';

import { normalizeAppId } from '../../shared/packageId';

import type { ParseError } from 'jsonc-parser';

export interface AppJsonDependency {
    readonly id: string;
    readonly name: string;
    readonly publisher: string;
    readonly version: string;
    readonly index: number;
    readonly idProperty: 'id' | 'appId';
}

export interface AppJson {
    readonly id: string;
    readonly name: string;
    readonly publisher: string;
    readonly version: string;
    readonly application: string | undefined;
    readonly platform: string | undefined;
    readonly dependencies: readonly AppJsonDependency[];
}

export type AppJsonParseResult =
    | { readonly ok: true; readonly app: AppJson }
    | { readonly ok: false; readonly error: string };

export function parseAppJson(text: string): AppJsonParseResult {
    const errors: ParseError[] = [];
    const value: unknown = parse(text, errors, { allowTrailingComma: true, disallowComments: false });
    const firstError = errors[0];
    if (firstError) {
        return { ok: false, error: `${printParseErrorCode(firstError.error)} at offset ${firstError.offset}` };
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return { ok: false, error: 'app.json is not a JSON object' };
    }
    const root = value as Record<string, unknown>;
    const id = stringValue(root.id) ?? stringValue(root.appId);
    if (!id) {
        return { ok: false, error: 'app.json has no "id"' };
    }
    const dependencies = Array.isArray(root.dependencies) ? root.dependencies : [];
    return {
        ok: true,
        app: {
            id: normalizeAppId(id),
            name: stringValue(root.name) ?? '',
            publisher: stringValue(root.publisher) ?? '',
            version: stringValue(root.version) ?? '',
            application: stringValue(root.application),
            platform: stringValue(root.platform),
            dependencies: dependencies.flatMap((entry: unknown, index) => readDependency(entry, index)),
        },
    };
}

function readDependency(entry: unknown, index: number): AppJsonDependency[] {
    if (typeof entry !== 'object' || entry === null) {
        return [];
    }
    const record = entry as Record<string, unknown>;
    const id = stringValue(record.id);
    const legacyId = stringValue(record.appId);
    const appId = id ?? legacyId;
    if (!appId) {
        return [];
    }
    return [{
        id: normalizeAppId(appId),
        name: stringValue(record.name) ?? '',
        publisher: stringValue(record.publisher) ?? '',
        version: stringValue(record.version) ?? '',
        index,
        idProperty: id ? 'id' : 'appId',
    }];
}

function stringValue(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}
