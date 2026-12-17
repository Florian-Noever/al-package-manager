import { XMLParser } from 'fast-xml-parser';

import { normalizeAppId } from '../../shared/packageId';

export interface ManifestDependency {
    readonly id: string;
    readonly name: string;
    readonly publisher: string;
    readonly minVersion: string;
}

export interface ManifestModule {
    readonly id: string;
    readonly name: string;
    readonly publisher: string;
}

export interface AppManifest {
    readonly id: string;
    readonly name: string;
    readonly publisher: string;
    readonly version: string;
    readonly brief: string;
    readonly description: string;
    readonly privacyStatement: string;
    readonly eula: string;
    readonly help: string;
    readonly url: string;
    readonly logo: string;
    readonly platform: string;
    readonly application: string;
    readonly runtime: string;
    readonly target: string;
    readonly dependencies: readonly ManifestDependency[];
    readonly internalsVisibleTo: readonly ManifestModule[];
    readonly idRanges: readonly { readonly from: number; readonly to: number }[];
    readonly features: readonly string[];
    readonly allowDebugging?: boolean;
    readonly allowDownloadingSource?: boolean;
    readonly includeSourceInSymbolFile?: boolean;
    readonly builtBy: string;
    readonly buildTimestamp: string;
    readonly compilerVersion: string;
}

const ARRAY_TAGS = new Set(['Dependency', 'Module', 'IdRange', 'Feature']);

const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    removeNSPrefix: true,
    parseAttributeValue: false,
    parseTagValue: false,
    trimValues: true,
    isArray: name => ARRAY_TAGS.has(name),
});

type XmlNode = Record<string, unknown>;

export function parseManifest(xml: string): AppManifest | undefined {
    let document: unknown;
    try {
        document = parser.parse(xml);
    } catch {
        return undefined;
    }
    const root = node(node(document)?.Package);
    const app = node(root?.App);
    if (!root || !app) {
        return undefined;
    }
    const id = text(app.Id) || text(app.AppId);
    if (!id) {
        return undefined;
    }
    const policy = node(root.ResourceExposurePolicy);
    const build = node(root.Build);
    return {
        id: normalizeAppId(id),
        name: text(app.Name),
        publisher: text(app.Publisher),
        version: text(app.Version),
        brief: text(app.Brief),
        description: text(app.Description),
        privacyStatement: text(app.PrivacyStatement),
        eula: text(app.EULA),
        help: text(app.Help),
        url: text(app.Url),
        logo: text(app.Logo),
        platform: text(app.Platform),
        application: text(app.Application),
        runtime: text(app.Runtime),
        target: text(app.Target),
        dependencies: list(node(root.Dependencies)?.Dependency).map(dependency => ({
            id: normalizeAppId(text(dependency.Id) || text(dependency.AppId)),
            name: text(dependency.Name),
            publisher: text(dependency.Publisher),
            minVersion: text(dependency.MinVersion) || text(dependency.Version),
        })).filter(dependency => dependency.id !== ''),
        internalsVisibleTo: list(node(root.InternalsVisibleTo)?.Module).map(module => ({
            id: normalizeAppId(text(module.Id)),
            name: text(module.Name),
            publisher: text(module.Publisher),
        })),
        idRanges: list(node(root.IdRanges)?.IdRange).map(range => ({
            from: Number(text(range.MinObjectId)),
            to: Number(text(range.MaxObjectId)),
        })).filter(range => Number.isFinite(range.from) && Number.isFinite(range.to)),
        features: (Array.isArray(node(root.Features)?.Feature) ? node(root.Features)?.Feature as unknown[] : [])
            .map(feature => (typeof feature === 'string' ? feature : ''))
            .filter(feature => feature !== ''),
        ...flag('allowDebugging', policy?.AllowDebugging),
        ...flag('allowDownloadingSource', policy?.AllowDownloadingSource),
        ...flag('includeSourceInSymbolFile', policy?.IncludeSourceInSymbolFile),
        builtBy: text(build?.By).replace(/^"|"$/g, ''),
        buildTimestamp: text(build?.Timestamp),
        compilerVersion: text(build?.CompilerVersion),
    };
}

function node(value: unknown): XmlNode | undefined {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as XmlNode : undefined;
}

function list(value: unknown): XmlNode[] {
    return Array.isArray(value) ? value.map(node).filter((each): each is XmlNode => each !== undefined) : [];
}

function text(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function flag<K extends string>(key: K, value: unknown): Partial<Record<K, boolean>> {
    if (typeof value !== 'string') {
        return {};
    }
    return { [key]: value.toLowerCase() === 'true' } as Partial<Record<K, boolean>>;
}
