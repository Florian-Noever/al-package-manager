import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

export interface ProviderLocation {
    readonly command: string;
    readonly args: readonly string[];
}

export interface ProviderCredentials {
    readonly username: string;
    readonly password: string;
}

export interface ProviderRunOptions {
    readonly isRetry: boolean;
    readonly deviceFlow: boolean;
    readonly onMessage: (message: string) => void;
    readonly signal?: AbortSignal;
    readonly timeoutMs?: number;
}

const NAME = 'CredentialProvider.Microsoft';

export function findCredentialProvider(configuredPath: string): ProviderLocation | undefined {
    const windows = process.platform === 'win32';
    const candidates: string[] = [];
    if (configuredPath) {
        candidates.push(configuredPath);
    }
    for (const entry of (process.env.NUGET_PLUGIN_PATHS ?? '').split(delimiter)) {
        if (entry.toLowerCase().includes(NAME.toLowerCase())) {
            candidates.push(entry);
        }
    }
    const home = homedir();
    const executable = windows ? `${NAME}.exe` : NAME;
    candidates.push(
        join(home, '.dotnet', 'tools', executable),
        join(home, '.nuget', 'plugins', 'netcore', NAME, executable),
        join(home, '.nuget', 'plugins', 'netcore', NAME, `${NAME}.dll`),
    );
    if (windows) {
        candidates.push(join(home, '.nuget', 'plugins', 'netfx', NAME, `${NAME}.exe`));
    }
    const found = candidates.find(candidate => candidate !== '' && existsSync(candidate));
    if (!found) {
        return undefined;
    }
    return found.toLowerCase().endsWith('.dll') ? { command: 'dotnet', args: [found] } : { command: found, args: [] };
}

export function runCredentialProvider(location: ProviderLocation, feedUrl: string, options: ProviderRunOptions): Promise<ProviderCredentials> {
    const args = [
        ...location.args,
        '-U', feedUrl,
        '-F', 'Json',
        '-V', 'Information',
        ...(options.isRetry ? ['-I'] : []),
        ...(options.deviceFlow ? ['-C', 'False'] : []),
    ];
    return new Promise((resolve, reject) => {
        const child = spawn(location.command, args, { windowsHide: true, ...(options.signal ? { signal: options.signal } : {}) });
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => {
            child.kill();
            reject(new Error('The Azure Artifacts Credential Provider did not finish in time.'));
        }, options.timeoutMs ?? 10 * 60_000);
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => {
            stdout += chunk;
        });
        child.stderr.on('data', (chunk: string) => {
            stderr += chunk;
            for (const line of chunk.split(/\r?\n/)) {
                if (/devicelogin|enter the code|sign in|browser/i.test(line)) {
                    options.onMessage(line.trim());
                }
            }
        });
        child.on('error', (error) => {
            clearTimeout(timer);
            reject(error);
        });
        child.on('close', (code) => {
            clearTimeout(timer);
            const credentials = parseCredentials(stdout);
            if (code === 0 && credentials) {
                resolve(credentials);
                return;
            }
            const detail = stderr.split(/\r?\n/).map(line => line.trim()).filter(line => line !== '').slice(-3).join(' ');
            reject(new Error(`The Azure Artifacts Credential Provider failed (exit code ${code ?? 'none'})${detail ? `: ${detail}` : ''}`));
        });
    });
}

export function parseCredentials(output: string): ProviderCredentials | undefined {
    const start = output.indexOf('{');
    const end = output.lastIndexOf('}');
    if (start < 0 || end <= start) {
        return undefined;
    }
    try {
        const parsed = JSON.parse(output.slice(start, end + 1)) as Record<string, unknown>;
        const entries = new Map(Object.entries(parsed).map(([key, value]) => [key.toLowerCase(), value]));
        const username = entries.get('username');
        const password = entries.get('password');
        return typeof username === 'string' && typeof password === 'string' && password !== '' ? { username, password } : undefined;
    } catch {
        return undefined;
    }
}
