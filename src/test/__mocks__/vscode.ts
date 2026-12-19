import { URI, Utils } from 'vscode-uri';

export const Uri = Object.assign(URI, {
    joinPath: (base: URI, ...paths: string[]) => Utils.joinPath(base, ...paths),
});

export class Disposable {
    private readonly callback: () => void;

    public constructor(callback: () => void) {
        this.callback = callback;
    }

    public static from(...items: { dispose(): unknown }[]): Disposable {
        return new Disposable(() => items.forEach(item => item.dispose()));
    }

    public dispose(): void {
        this.callback();
    }
}

export class EventEmitter<T> {
    private listeners: ((value: T) => void)[] = [];

    public readonly event = (listener: (value: T) => void): Disposable => {
        this.listeners.push(listener);
        return new Disposable(() => {
            this.listeners = this.listeners.filter(each => each !== listener);
        });
    };

    public fire(value: T): void {
        this.listeners.forEach(listener => listener(value));
    }

    public dispose(): void {
        this.listeners = [];
    }
}

export const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 } as const;
export const ConfigurationTarget = { Global: 1, Workspace: 2, WorkspaceFolder: 3 } as const;

export class FileSystemError extends Error {
    public readonly code: string;

    public constructor(message: string, code = 'Unknown') {
        super(message);
        this.code = code;
    }
}

const userValues = new Map<string, unknown>();
const workspaceValues = new Map<string, unknown>();
const files = new Map<string, Uint8Array>();

export function setFiles(entries: Record<string, string>): void {
    for (const [path, content] of Object.entries(entries)) {
        files.set(path, new TextEncoder().encode(content));
    }
}

function childrenOf(path: string): [string, number][] {
    const prefix = `${path.replace(/\/+$/, '')}/`;
    const children = new Map<string, number>();
    for (const file of files.keys()) {
        if (file.startsWith(prefix)) {
            const [name, ...rest] = file.slice(prefix.length).split('/');
            if (name) {
                children.set(name, rest.length > 0 ? FileType.Directory : FileType.File);
            }
        }
    }
    return [...children];
}

const fs = {
    readDirectory: (uri: URI): Promise<[string, number][]> => {
        const children = childrenOf(uri.path);
        return children.length > 0 ? Promise.resolve(children) : Promise.reject(new FileSystemError(`${uri.path} not found`, 'FileNotFound'));
    },
    readFile: (uri: URI): Promise<Uint8Array> => {
        const content = files.get(uri.path);
        return content ? Promise.resolve(content) : Promise.reject(new FileSystemError(`${uri.path} not found`, 'FileNotFound'));
    },
    stat: (uri: URI): Promise<{ type: number }> => {
        if (files.has(uri.path)) {
            return Promise.resolve({ type: FileType.File });
        }
        return childrenOf(uri.path).length > 0 ? Promise.resolve({ type: FileType.Directory }) : Promise.reject(new FileSystemError(`${uri.path} not found`, 'FileNotFound'));
    },
};

export function setConfiguration(values: Record<string, unknown>, scope: 'user' | 'workspace' = 'user'): void {
    const target = scope === 'user' ? userValues : workspaceValues;
    for (const [key, value] of Object.entries(values)) {
        target.set(key, value);
    }
}

export const workspace = {
    workspaceFolders: [] as unknown[],
    getConfiguration(section: string) {
        const full = (key: string): string => (section ? `${section}.${key}` : key);
        return {
            get: (key: string): unknown => workspaceValues.get(full(key)) ?? userValues.get(full(key)),
            inspect: (key: string) => ({
                key: full(key),
                defaultValue: undefined,
                globalValue: userValues.get(full(key)),
                workspaceValue: workspaceValues.get(full(key)),
                workspaceFolderValue: undefined,
            }),
            update: (key: string, value: unknown, target?: number) => {
                (target === ConfigurationTarget.Workspace ? workspaceValues : userValues).set(full(key), value);
                return Promise.resolve();
            },
        };
    },
    getWorkspaceFolder: () => undefined,
    asRelativePath: (value: URI | string) => (typeof value === 'string' ? value : value.path),
    fs,
};

export const window = {};
export const authentication = {};
export const env = {};
export const commands = {};

export function resetMocks(): void {
    userValues.clear();
    workspaceValues.clear();
    files.clear();
}
