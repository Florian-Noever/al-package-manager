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
