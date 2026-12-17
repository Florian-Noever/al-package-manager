import * as vscode from 'vscode';

import { isWebviewMessage } from '../../shared/messages';
import { Logger } from '../services/logger';

import type { Layout } from '../../shared/dto';
import type { ExtensionMessage, WebviewMessage } from '../../shared/messages';

export interface ViewHandle {
    readonly id: number;
    readonly webview: vscode.Webview;
    readonly layout: Layout;
}

export type MessageListener = (message: WebviewMessage, view: ViewHandle) => void | Promise<void>;

export class ViewHub {
    private readonly views = new Map<number, ViewHandle>();
    private nextId = 1;
    private listener: MessageListener | undefined;

    public setListener(listener: MessageListener): void {
        this.listener = listener;
    }

    public attach(webview: vscode.Webview, layout: Layout): vscode.Disposable {
        const view: ViewHandle = { id: this.nextId++, webview, layout };
        this.views.set(view.id, view);
        const subscription = webview.onDidReceiveMessage((message: unknown) => {
            if (!isWebviewMessage(message)) {
                Logger.warn('Ignored an unexpected message from the webview.');
                return;
            }
            void Promise.resolve(this.listener?.(message, view)).catch((error: unknown) => {
                Logger.error(`Handling "${message.type}" failed: ${error instanceof Error ? error.message : String(error)}`, error);
                void vscode.window.showErrorMessage(`AL Package Manager: ${error instanceof Error ? error.message : String(error)}`);
            });
        });
        return new vscode.Disposable(() => {
            subscription.dispose();
            this.views.delete(view.id);
        });
    }

    public get size(): number {
        return this.views.size;
    }

    public broadcast(message: ExtensionMessage): void {
        for (const view of this.views.values()) {
            void view.webview.postMessage(message);
        }
    }

    public post(view: ViewHandle, message: ExtensionMessage): void {
        if (this.views.has(view.id)) {
            void view.webview.postMessage(message);
        }
    }
}
