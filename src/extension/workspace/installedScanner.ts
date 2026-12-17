import * as vscode from 'vscode';

import { parseVersion } from '../../shared/alVersion';
import { firstNonEmpty } from '../../shared/text';
import { requirementsFromManifest } from '../core/model';
import { AppFormat, readAppFile } from '../formats/appFile';
import { Logger } from '../services/logger';

import type { InstalledApp } from '../core/model';
import type { AppFileInfo } from '../formats/appFile';

interface CachedFile {
    readonly size: number;
    readonly mtime: number;
    readonly app: InstalledApp;
}

export class InstalledScanner {
    private readonly files = new Map<string, CachedFile>();

    public async scan(cacheFolder: vscode.Uri): Promise<InstalledApp[]> {
        let entries: [string, vscode.FileType][];
        try {
            entries = await vscode.workspace.fs.readDirectory(cacheFolder);
        } catch {
            return [];
        }
        const apps: InstalledApp[] = [];
        for (const [name, type] of entries) {
            if ((type & vscode.FileType.File) === 0 || !name.toLowerCase().endsWith('.app')) {
                continue;
            }
            const uri = vscode.Uri.joinPath(cacheFolder, name);
            const app = await this.read(uri, cacheFolder);
            if (app) {
                apps.push(app);
            }
        }
        return apps;
    }

    public forget(uri: vscode.Uri): void {
        this.files.delete(uri.toString());
    }

    private async read(uri: vscode.Uri, cacheFolder: vscode.Uri): Promise<InstalledApp | undefined> {
        let stat: vscode.FileStat;
        try {
            stat = await vscode.workspace.fs.stat(uri);
        } catch {
            return undefined;
        }
        const key = uri.toString();
        const cached = this.files.get(key);
        if (cached?.size === stat.size && cached.mtime === stat.mtime) {
            return cached.app;
        }
        try {
            const bytes = await vscode.workspace.fs.readFile(uri);
            const app = toInstalledApp(uri, cacheFolder, readAppFile(bytes), stat);
            this.files.set(key, { size: stat.size, mtime: stat.mtime, app });
            return app;
        } catch (error: unknown) {
            Logger.warn(`Could not read ${uri.fsPath}: ${error instanceof Error ? error.message : String(error)}`);
            return undefined;
        }
    }
}

export function toInstalledApp(uri: vscode.Uri, cacheFolder: vscode.Uri, info: AppFileInfo, stat: { size: number; mtime: number }): InstalledApp {
    const fileName = uri.path.split('/').pop() ?? uri.path;
    const manifest = info.manifest;
    const fromName = parseFileName(fileName);
    const versionText = firstNonEmpty(manifest?.version, fromName.version);
    return {
        key: uri.toString(),
        cacheKey: cacheFolder.toString(),
        fileName,
        appId: manifest?.id ?? '',
        name: firstNonEmpty(manifest?.name, fromName.name),
        publisher: firstNonEmpty(manifest?.publisher, fromName.publisher),
        version: parseVersion(versionText) ?? { major: 0, minor: 0, build: 0, revision: 0, prerelease: '' },
        versionText,
        requirements: manifest ? requirementsFromManifest(manifest) : [],
        hasSource: info.hasSource,
        format: manifest ? info.format : AppFormat.runtime,
        size: stat.size,
        mtime: stat.mtime,
    };
}

function parseFileName(fileName: string): { publisher: string; name: string; version: string } {
    const base = fileName.replace(/\.app$/i, '');
    const parts = base.split('_');
    if (parts.length >= 3) {
        return { publisher: parts[0] ?? '', name: parts.slice(1, -1).join('_'), version: parts.at(-1) ?? '' };
    }
    return { publisher: '', name: base, version: '' };
}
