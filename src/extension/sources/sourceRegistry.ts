import * as vscode from 'vscode';

import { stableId } from '../../shared/stableId';
import { HttpClient } from '../feeds/http';
import { NuGetSource, SourceKind } from '../feeds/nugetSource';
import { DEFAULT_PUBLIC_FEEDS } from '../services/settings';

import type { CredentialService } from '../auth/credentialService';
import type { SourceDescriptor } from '../feeds/nugetSource';
import type { AlSettings } from '../services/alSettings';
import type { AlpmSettings } from '../services/settings';

export function buildDescriptors(settings: AlpmSettings, al: AlSettings): SourceDescriptor[] {
    const descriptors: SourceDescriptor[] = [];
    const seen = new Set<string>();
    const add = (descriptor: Omit<SourceDescriptor, 'id'>): void => {
        const key = normalizeUrl(descriptor.url);
        if (seen.has(key)) {
            return;
        }
        seen.add(key);
        descriptors.push({ ...descriptor, id: stableId(key) });
    };

    for (const feed of settings.privateFeeds.filter(each => each.enabled)) {
        add({
            name: feed.name,
            url: feed.url,
            kind: SourceKind.private,
            authentication: feed.authentication,
            browse: feed.browse,
            restore: feed.restore,
            fromWorkspace: feed.fromWorkspace,
            ...(feed.username ? { username: feed.username } : {}),
            ...(feed.tenant ? { tenant: feed.tenant } : {}),
            ...(feed.provider ? { provider: feed.provider } : {}),
        });
    }

    const alFeeds = settings.useAlNugetFeeds ? al.nugetFeeds : [];
    const skipDefaults = settings.useAlNugetFeeds && al.useOnlyCustomFeeds && alFeeds.length > 0;
    const defaults = new Set(DEFAULT_PUBLIC_FEEDS.map(feed => normalizeUrl(feed.url)));
    for (const feed of settings.publicFeeds.filter(each => each.enabled)) {
        if (skipDefaults && defaults.has(normalizeUrl(feed.url))) {
            continue;
        }
        add({
            name: feed.name,
            url: feed.url,
            kind: SourceKind.public,
            authentication: undefined,
            browse: feed.browse,
            restore: feed.restore,
            fromWorkspace: feed.fromWorkspace,
        });
    }
    for (const url of alFeeds) {
        add({
            name: nameFromUrl(url),
            url,
            kind: SourceKind.al,
            authentication: undefined,
            browse: true,
            restore: true,
            fromWorkspace: false,
        });
    }
    return descriptors;
}

export class SourceRegistry implements vscode.Disposable {
    private readonly http: HttpClient;
    private readonly credentials: CredentialService;
    private sources: NuGetSource[] = [];
    private readonly changed = new vscode.EventEmitter<void>();
    public readonly onDidChange = this.changed.event;

    public constructor(credentials: CredentialService, userAgent: string) {
        this.credentials = credentials;
        this.http = new HttpClient({ userAgent });
    }

    public dispose(): void {
        this.changed.dispose();
    }

    public reload(settings: AlpmSettings, al: AlSettings): void {
        const descriptors = buildDescriptors(settings, al);
        const previous = new Map(this.sources.map(source => [source.id, source]));
        this.sources = descriptors.map((descriptor) => {
            const existing = previous.get(descriptor.id);
            if (existing && JSON.stringify(existing.descriptor) === JSON.stringify(descriptor)) {
                return existing;
            }
            return new NuGetSource(descriptor, this.http, this.credentials.authorizerFor(descriptor));
        });
        this.changed.fire();
    }

    public all(): readonly NuGetSource[] {
        return this.sources;
    }

    public browsable(): NuGetSource[] {
        return this.sources.filter(source => source.descriptor.browse);
    }

    public restorable(): NuGetSource[] {
        return this.sources.filter(source => source.descriptor.restore);
    }

    public get(id: string): NuGetSource | undefined {
        return this.sources.find(source => source.id === id);
    }

    public nameOf(id: string): string {
        return this.get(id)?.descriptor.name ?? id;
    }
}

function normalizeUrl(url: string): string {
    return url.trim().replace(/\/+$/, '').toLowerCase();
}

function nameFromUrl(url: string): string {
    const packaging = /_packaging\/([^/]+)/i.exec(url)?.[1];
    if (packaging) {
        return packaging;
    }
    try {
        return new URL(url).host;
    } catch {
        return url;
    }
}
