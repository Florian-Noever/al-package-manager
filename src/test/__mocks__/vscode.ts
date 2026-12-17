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
            update: () => Promise.resolve(),
        };
    },
    getWorkspaceFolder: () => undefined,
    asRelativePath: (value: URI | string) => (typeof value === 'string' ? value : value.path),
};

export const window = {};
export const authentication = {};
export const env = {};
export const commands = {};

export function resetMocks(): void {
    userValues.clear();
    workspaceValues.clear();
}
