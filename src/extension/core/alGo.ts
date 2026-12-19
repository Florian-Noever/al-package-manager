import { parse } from 'jsonc-parser';

export const ALGO_FOLDER = '.AL-Go';
export const ALGO_PROJECT_SETTINGS = 'settings.json';

const APP_FOLDER_SETTINGS = ['appFolders', 'testFolders', 'bcptTestFolders'] as const;

export function appFoldersFromAlGoSettings(text: string): string[] {
    const settings = asRecord(parse(text, [], { allowTrailingComma: true }));
    if (!settings) {
        return [];
    }
    const folders = APP_FOLDER_SETTINGS.flatMap(key => (Array.isArray(settings[key]) ? settings[key] as unknown[] : []));
    return [...new Set(folders.flatMap((folder) => {
        if (typeof folder !== 'string' || folder.trim() === '' || /[*?]/.test(folder)) {
            return [];
        }
        return [folder.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')];
    }))];
}

export function asRecord(value: unknown): Record<string, unknown> | undefined {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export const ALGO_REPOSITORY_SETTINGS = '.github/AL-Go-Settings.json';

export interface AlGoFeed {
    readonly url: string;
    readonly patterns: readonly string[];
    readonly authTokenSecret: string | undefined;
}

export function trustedFeedsFromAlGoSettings(text: string): AlGoFeed[] {
    const settings = asRecord(parse(text, [], { allowTrailingComma: true }));
    const feeds = Array.isArray(settings?.trustedNuGetFeeds) ? settings.trustedNuGetFeeds as unknown[] : [];
    return feeds.flatMap((entry) => {
        const feed = asRecord(entry);
        const url = typeof feed?.url === 'string' ? feed.url.trim() : '';
        if (!/^https:\/\//i.test(url)) {
            return [];
        }
        const patterns = Array.isArray(feed?.patterns) ? (feed.patterns as unknown[]).filter((each): each is string => typeof each === 'string' && each.trim() !== '') : [];
        const secret = feed?.authTokenSecret;
        return [{ url, patterns: patterns.includes('*') ? [] : patterns, authTokenSecret: typeof secret === 'string' && secret !== '' ? secret : undefined }];
    });
}

export function mergeAlGoFeeds(lists: readonly (readonly AlGoFeed[])[]): AlGoFeed[] {
    const merged = new Map<string, AlGoFeed>();
    for (const feed of lists.flat()) {
        const key = feed.url.replace(/\/+$/, '').toLowerCase();
        const existing = merged.get(key);
        if (!existing) {
            merged.set(key, feed);
            continue;
        }
        const unrestricted = existing.patterns.length === 0 || feed.patterns.length === 0;
        merged.set(key, {
            url: existing.url,
            patterns: unrestricted ? [] : [...new Set([...existing.patterns, ...feed.patterns])],
            authTokenSecret: existing.authTokenSecret ?? feed.authTokenSecret,
        });
    }
    return [...merged.values()];
}
