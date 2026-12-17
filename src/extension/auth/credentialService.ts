import * as vscode from 'vscode';

import { AuthMethod } from '../feeds/nugetSource';
import { findCredentialProvider, runCredentialProvider } from '../node/credentialProvider';
import { Logger } from '../services/logger';

import type { Authorizer } from '../feeds/http';
import type { SourceDescriptor } from '../feeds/nugetSource';

export const AZURE_DEVOPS_SCOPE = '499b84ac-1321-427f-aa17-267ca6975798/.default';
export const GITHUB_PACKAGES_SCOPE = 'read:packages';

interface StoredSecret {
    readonly username: string;
    readonly password: string;
}

const TRUST_KEY = 'alpm.trustedWorkspaceSources';

export class CredentialService implements vscode.Disposable {
    private readonly context: vscode.ExtensionContext;
    private readonly providerPath: () => string;
    private readonly secretCache = new Map<string, StoredSecret | null>();
    private readonly changed = new vscode.EventEmitter<string>();
    private readonly subscriptions: vscode.Disposable[] = [];
    public readonly onDidChange = this.changed.event;

    public constructor(context: vscode.ExtensionContext, providerPath: () => string) {
        this.context = context;
        this.providerPath = providerPath;
        this.subscriptions.push(
            this.changed,
            vscode.authentication.onDidChangeSessions(() => this.changed.fire('')),
            context.secrets.onDidChange((event) => {
                this.secretCache.delete(event.key);
                this.changed.fire('');
            }),
        );
    }

    public dispose(): void {
        this.subscriptions.forEach(each => {
            each.dispose();
        });
    }

    public authorizerFor(descriptor: SourceDescriptor): Authorizer | undefined {
        if (!descriptor.authentication) {
            return undefined;
        }
        return async () => await this.headers(descriptor, false);
    }

    public async signIn(descriptor: SourceDescriptor): Promise<boolean> {
        if (!descriptor.authentication) {
            return true;
        }
        if (!await this.confirmTrust(descriptor, true)) {
            return false;
        }
        const headers = await this.headers(descriptor, true);
        this.changed.fire(descriptor.id);
        return headers !== undefined;
    }

    public async signOut(descriptor: SourceDescriptor): Promise<void> {
        await this.context.secrets.delete(secretKey(descriptor));
        this.secretCache.delete(secretKey(descriptor));
        this.changed.fire(descriptor.id);
    }

    private async headers(descriptor: SourceDescriptor, interactive: boolean): Promise<Record<string, string> | undefined> {
        if (!await this.confirmTrust(descriptor, interactive)) {
            return undefined;
        }
        switch (descriptor.authentication) {
            case AuthMethod.basic:
                return await this.basicHeaders(descriptor, interactive);
            case AuthMethod.microsoft:
                return await this.microsoftHeaders(descriptor, interactive);
            case AuthMethod.github:
                return await this.githubHeaders(interactive);
            case AuthMethod.browser:
                return await this.browserHeaders(descriptor, interactive);
            default:
                return undefined;
        }
    }

    private async basicHeaders(descriptor: SourceDescriptor, interactive: boolean): Promise<Record<string, string> | undefined> {
        let secret = await this.readSecret(descriptor);
        if (!secret && interactive) {
            const username = await vscode.window.showInputBox({
                title: `Sign in to ${descriptor.name}`,
                prompt: 'User name (any value works for Azure DevOps and GitHub personal access tokens)',
                value: descriptor.username ?? '',
                ignoreFocusOut: true,
            });
            if (username === undefined) {
                return undefined;
            }
            const password = await vscode.window.showInputBox({
                title: `Sign in to ${descriptor.name}`,
                prompt: 'Password or personal access token',
                password: true,
                ignoreFocusOut: true,
            });
            if (!password) {
                return undefined;
            }
            secret = { username: username || 'alpm', password };
            await this.writeSecret(descriptor, secret);
        }
        return secret ? basic(secret.username, secret.password) : undefined;
    }

    private async microsoftHeaders(descriptor: SourceDescriptor, interactive: boolean): Promise<Record<string, string> | undefined> {
        const scopes = [AZURE_DEVOPS_SCOPE, ...(descriptor.tenant ? [`VSCODE_TENANT:${descriptor.tenant}`] : [])];
        const provider = descriptor.provider ?? 'microsoft';
        const session = await vscode.authentication.getSession(provider, scopes, interactive ? { createIfNone: true } : { silent: true });
        return session ? { Authorization: `Bearer ${session.accessToken}` } : undefined;
    }

    private async githubHeaders(interactive: boolean): Promise<Record<string, string> | undefined> {
        const session = await vscode.authentication.getSession('github', [GITHUB_PACKAGES_SCOPE], interactive ? { createIfNone: true } : { silent: true });
        return session ? basic(session.account.label, session.accessToken) : undefined;
    }

    private async browserHeaders(descriptor: SourceDescriptor, interactive: boolean): Promise<Record<string, string> | undefined> {
        const stored = await this.readSecret(descriptor);
        if (stored && !interactive) {
            return basic(stored.username, stored.password);
        }
        if (!interactive) {
            return undefined;
        }
        const location = findCredentialProvider(this.providerPath());
        if (!location) {
            const install = 'Show install instructions';
            const choice = await vscode.window.showErrorMessage(
                'Browser sign-in needs the Azure Artifacts Credential Provider. Install it with "dotnet tool install --global Microsoft.Artifacts.CredentialProvider.NuGet.Tool", or set alpm.auth.credentialProviderPath.',
                install,
            );
            if (choice === install) {
                await vscode.env.openExternal(vscode.Uri.parse('https://github.com/microsoft/artifacts-credprovider#setup'));
            }
            return undefined;
        }
        const deviceFlow = vscode.env.remoteName !== undefined;
        const credentials = await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: `Signing in to ${descriptor.name}`,
            cancellable: true,
        }, async (progress, token) => {
            const controller = new AbortController();
            token.onCancellationRequested(() => controller.abort());
            return await runCredentialProvider(location, descriptor.url, {
                isRetry: stored !== undefined,
                deviceFlow,
                signal: controller.signal,
                onMessage: (message) => {
                    progress.report({ message });
                    const url = /https:\/\/\S+/.exec(message)?.[0];
                    const code = /code\s+([A-Z0-9-]{6,})/i.exec(message)?.[1];
                    if (url) {
                        void this.offerDeviceLogin(url, code);
                    }
                },
            });
        });
        await this.writeSecret(descriptor, credentials);
        return basic(credentials.username, credentials.password);
    }

    private async offerDeviceLogin(url: string, code: string | undefined): Promise<void> {
        const open = 'Open browser';
        const copy = 'Copy code';
        const choice = await vscode.window.showInformationMessage(
            code ? `Sign in at ${url} with the code ${code}.` : `Sign in at ${url}.`,
            open,
            ...(code ? [copy] : []),
        );
        if (choice === copy && code) {
            await vscode.env.clipboard.writeText(code);
            await vscode.env.openExternal(vscode.Uri.parse(url));
        } else if (choice === open) {
            await vscode.env.openExternal(vscode.Uri.parse(url));
        }
    }

    private async confirmTrust(descriptor: SourceDescriptor, interactive: boolean): Promise<boolean> {
        if (!descriptor.fromWorkspace || !descriptor.authentication) {
            return true;
        }
        const trusted = this.context.globalState.get<string[]>(TRUST_KEY, []);
        const key = `${descriptor.url.toLowerCase()}|${descriptor.authentication}`;
        if (trusted.includes(key)) {
            return true;
        }
        if (!interactive) {
            return false;
        }
        const allow = 'Allow';
        const choice = await vscode.window.showWarningMessage(
            `This workspace's settings add the private package source "${descriptor.name}" (${descriptor.url}). Send your ${describeMethod(descriptor.authentication)} to it?`,
            { modal: true, detail: 'Only allow sources you trust: they receive your credentials.' },
            allow,
        );
        if (choice !== allow) {
            return false;
        }
        await this.context.globalState.update(TRUST_KEY, [...trusted, key]);
        Logger.info(`Trusted workspace source ${descriptor.url} (${descriptor.authentication}).`);
        return true;
    }

    private async readSecret(descriptor: SourceDescriptor): Promise<StoredSecret | undefined> {
        const key = secretKey(descriptor);
        if (!this.secretCache.has(key)) {
            const text = await this.context.secrets.get(key);
            let parsed: StoredSecret | null = null;
            if (text) {
                try {
                    const value = JSON.parse(text) as Partial<StoredSecret>;
                    parsed = typeof value.username === 'string' && typeof value.password === 'string'
                        ? { username: value.username, password: value.password }
                        : null;
                } catch {
                    parsed = null;
                }
            }
            this.secretCache.set(key, parsed);
        }
        return this.secretCache.get(key) ?? undefined;
    }

    private async writeSecret(descriptor: SourceDescriptor, secret: StoredSecret): Promise<void> {
        const key = secretKey(descriptor);
        this.secretCache.set(key, secret);
        await this.context.secrets.store(key, JSON.stringify(secret));
    }
}

function secretKey(descriptor: SourceDescriptor): string {
    return `alpm.source.${descriptor.id}`;
}

function basic(username: string, password: string): Record<string, string> {
    const bytes = new TextEncoder().encode(`${username}:${password}`);
    let binary = '';
    bytes.forEach((byte) => {
        binary += String.fromCharCode(byte);
    });
    return { Authorization: `Basic ${btoa(binary)}` };
}

function describeMethod(method: AuthMethod): string {
    switch (method) {
        case AuthMethod.microsoft:
            return 'Microsoft account token';
        case AuthMethod.github:
            return 'GitHub account token';
        case AuthMethod.browser:
            return 'Azure DevOps credentials';
        case AuthMethod.basic:
            return 'user name and password';
    }
}
