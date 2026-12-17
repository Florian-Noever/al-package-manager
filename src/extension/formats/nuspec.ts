import { XMLParser } from 'fast-xml-parser';

export interface NuspecDependency {
    readonly id: string;
    readonly range: string;
}

export interface NuspecInfo {
    readonly id: string;
    readonly version: string;
    readonly title: string;
    readonly description: string;
    readonly authors: string;
    readonly projectUrl: string;
    readonly iconUrl: string;
    readonly licenseUrl: string;
    readonly tags: string;
    readonly dependencies: readonly NuspecDependency[];
}

const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
    removeNSPrefix: true,
    parseAttributeValue: false,
    parseTagValue: false,
    trimValues: true,
    isArray: name => name === 'dependency' || name === 'group',
});

type XmlNode = Record<string, unknown>;

export function parseNuspec(xml: string): NuspecInfo | undefined {
    let document: unknown;
    try {
        document = parser.parse(xml);
    } catch {
        return undefined;
    }
    const metadata = node(node(node(document)?.package)?.metadata);
    if (!metadata) {
        return undefined;
    }
    const id = text(metadata.id);
    if (!id) {
        return undefined;
    }
    const dependencies = node(metadata.dependencies);
    const direct = list(dependencies?.dependency);
    const grouped = list(dependencies?.group).flatMap(group => list(group.dependency));
    return {
        id,
        version: text(metadata.version),
        title: text(metadata.title),
        description: text(metadata.description),
        authors: text(metadata.authors),
        projectUrl: text(metadata.projectUrl),
        iconUrl: text(metadata.iconUrl),
        licenseUrl: text(metadata.licenseUrl),
        tags: text(metadata.tags),
        dependencies: [...direct, ...grouped]
            .map(dependency => ({ id: text(dependency.id), range: text(dependency.version) }))
            .filter(dependency => dependency.id !== ''),
    };
}

function node(value: unknown): XmlNode | undefined {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as XmlNode : undefined;
}

function list(value: unknown): XmlNode[] {
    return Array.isArray(value) ? value.map(node).filter((each): each is XmlNode => each !== undefined) : [];
}

function text(value: unknown): string {
    if (typeof value === 'string') {
        return value.trim();
    }
    const inner = node(value)?.['#text'];
    return typeof inner === 'string' ? inner.trim() : '';
}
