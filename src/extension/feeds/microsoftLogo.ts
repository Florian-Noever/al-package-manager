import { compareVersionTexts } from '../../shared/alVersion';
import { bytesToBase64 } from '../../shared/base64';
import { readAppFile } from '../formats/appFile';
import { readNupkg } from '../formats/nupkg';
import { describeError } from './http';

import type { NuGetSource } from './nugetSource';

export const APPLICATION_FULL_APP = 'Microsoft.Application';

export async function loadMicrosoftLogo(sources: readonly NuGetSource[], signal?: AbortSignal): Promise<string | undefined> {
    let failure: Error | undefined;
    for (const source of candidates(sources)) {
        try {
            const logo = await logoFrom(source, signal);
            if (logo) {
                return logo;
            }
        } catch (error: unknown) {
            failure ??= error instanceof Error ? error : new Error(describeError(error));
        }
    }
    if (failure) {
        throw failure;
    }
    return undefined;
}

function candidates(sources: readonly NuGetSource[]): NuGetSource[] {
    const anonymous = sources.filter(source => source.descriptor.authentication === undefined);
    const isMsApps = (source: NuGetSource): boolean => /\/msapps\//i.test(source.descriptor.url);
    return [...anonymous.filter(isMsApps), ...anonymous.filter(source => !isMsApps(source))];
}

async function logoFrom(source: NuGetSource, signal?: AbortSignal): Promise<string | undefined> {
    const latest = [...await source.versions(APPLICATION_FULL_APP, signal)].sort(compareVersionTexts).at(-1);
    if (!latest) {
        return undefined;
    }
    const app = readNupkg(await source.download(APPLICATION_FULL_APP, latest, signal ? { signal } : {})).appBytes;
    const logo = app ? readAppFile(app, { includeLogo: true }).logo : undefined;
    return logo ? `data:${logo.mime};base64,${bytesToBase64(logo.data)}` : undefined;
}
