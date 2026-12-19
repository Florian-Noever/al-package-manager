import * as vscode from 'vscode';

import { SourceChange, SourceList, SourceTestState } from '../../shared/dto';
import { HttpError, describeError } from '../feeds/http';
import { SETTINGS_SECTION, readSettings } from '../services/settings';

import type { SourceSettingDto, SourceTestDto } from '../../shared/dto';
import type { NuGetSource } from '../feeds/nugetSource';
import type { FeedSetting } from '../services/settings';
import type { SourceRegistry } from './sourceRegistry';

export function sourceSettings(registry: SourceRegistry): SourceSettingDto[] {
    const settings = readSettings();
    const idFor = (url: string): string | undefined => registry.all().find(source => sameUrl(source.descriptor.url, url))?.id;
    const toDto = (list: SourceList, feed: FeedSetting & { authentication?: string }, index: number): SourceSettingDto => ({
        list,
        index,
        name: feed.name,
        url: feed.url,
        enabled: feed.enabled,
        authentication: feed.authentication,
        patterns: feed.patterns,
        inWorkspace: feed.fromWorkspace,
        sourceId: feed.enabled ? idFor(feed.url) : undefined,
    });
    return [
        ...settings.privateFeeds.map((feed, index) => toDto(SourceList.private, feed, index)),
        ...settings.publicFeeds.map((feed, index) => toDto(SourceList.public, feed, index)),
    ];
}

export async function changeSourceSetting(list: SourceList, index: number, change: SourceChange): Promise<void> {
    const key = `feeds.${list}`;
    const configuration = vscode.workspace.getConfiguration(SETTINGS_SECTION);
    const inspected = configuration.inspect<unknown[]>(key);
    const inWorkspace = inspected?.workspaceValue !== undefined;
    const entries = [...((inWorkspace ? inspected?.workspaceValue : inspected?.globalValue ?? inspected?.defaultValue) ?? [])];
    const entry = entries[index];
    if (typeof entry !== 'object' || entry === null) {
        return;
    }
    const record = entry as Record<string, unknown>;
    switch (change) {
        case SourceChange.toggle:
            entries[index] = { ...record, enabled: record.enabled === false };
            break;
        case SourceChange.up:
        case SourceChange.down: {
            const other = change === SourceChange.up ? index - 1 : index + 1;
            if (other < 0 || other >= entries.length) {
                return;
            }
            [entries[index], entries[other]] = [entries[other], entries[index]];
            break;
        }
        case SourceChange.remove: {
            const remove = 'Remove';
            const name = typeof record.name === 'string' ? record.name : String(record.url);
            const where = inWorkspace ? 'the workspace settings' : 'your user settings';
            if (await vscode.window.showWarningMessage(`Remove the package source "${name}" from ${where}?`, { modal: true }, remove) !== remove) {
                return;
            }
            entries.splice(index, 1);
            break;
        }
    }
    await configuration.update(key, entries, inWorkspace ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
}

export async function testConnection(source: NuGetSource): Promise<SourceTestDto> {
    try {
        await source.checkConnection();
        return { sourceId: source.id, state: SourceTestState.ok, message: 'Reachable' };
    } catch (error: unknown) {
        if (error instanceof HttpError && error.status === 401) {
            return { sourceId: source.id, state: SourceTestState.signInRequired, message: 'Sign-in required' };
        }
        if (error instanceof HttpError && error.status === 403) {
            return { sourceId: source.id, state: SourceTestState.forbidden, message: 'No permission' };
        }
        return { sourceId: source.id, state: SourceTestState.failed, message: describeError(error) };
    }
}

function sameUrl(a: string, b: string): boolean {
    const normalize = (url: string): string => url.trim().replace(/\/+$/, '').toLowerCase();
    return normalize(a) === normalize(b);
}
