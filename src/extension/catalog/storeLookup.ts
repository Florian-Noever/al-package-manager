import * as vscode from 'vscode';

import { AppSourceCatalog } from '../feeds/appSource';
import { HttpClient, describeError } from '../feeds/http';
import { loadMicrosoftLogo } from '../feeds/microsoftLogo';
import { StoreResolver } from '../feeds/storeResolver';
import { writeFileAtomic } from '../operations/fileOps';
import { Logger } from '../services/logger';

import type { SourceRegistry } from '../sources/sourceRegistry';

export function createStoreResolver(storageRoot: vscode.Uri, registry: SourceRegistry, userAgent: string): StoreResolver {
    const file = vscode.Uri.joinPath(storageRoot, 'appsource.json');
    return new StoreResolver({
        catalog: new AppSourceCatalog(new HttpClient({ userAgent, retries: 1 })),
        storage: {
            read: () => Promise.resolve(vscode.workspace.fs.readFile(file)).then(bytes => new TextDecoder().decode(bytes), () => undefined),
            write: content => writeFileAtomic(file, new TextEncoder().encode(content)),
        },
        microsoftLogo: () => loadMicrosoftLogo(registry.all()),
        onError: (error) => {
            Logger.warn(`Looking up AppSource details failed: ${describeError(error)}`);
        },
    });
}
