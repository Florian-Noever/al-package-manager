import * as vscode from 'vscode';

import { findAppJsonUpwards } from './appDiscovery';

import type { WorkspaceApp, WorkspaceModel } from './workspaceModel';

export class ActiveAppTracker implements vscode.Disposable {
    private lastDocument: vscode.Uri | undefined;
    private readonly changed = new vscode.EventEmitter<void>();
    private readonly subscriptions: vscode.Disposable[];
    public readonly onDidChange = this.changed.event;

    public constructor() {
        this.remember(vscode.window.activeTextEditor);
        this.subscriptions = [
            this.changed,
            vscode.window.onDidChangeActiveTextEditor((editor) => {
                if (this.remember(editor)) {
                    this.changed.fire();
                }
            }),
        ];
    }

    public dispose(): void {
        this.subscriptions.forEach(each => {
            each.dispose();
        });
    }

    public get document(): vscode.Uri | undefined {
        return this.lastDocument;
    }

    public knownApp(model: WorkspaceModel): WorkspaceApp | undefined {
        const document = this.lastDocument;
        if (!document) {
            return undefined;
        }
        return model.apps
            .filter(app => isInside(document, app.folder))
            .sort((a, b) => b.folder.path.length - a.folder.path.length)[0];
    }

    public async resolve(model: WorkspaceModel): Promise<WorkspaceApp | undefined> {
        const known = this.knownApp(model);
        if (known || !this.lastDocument) {
            return known;
        }
        const appJson = await findAppJsonUpwards(this.lastDocument);
        return appJson ? await model.includeApp(appJson) : undefined;
    }

    private remember(editor: vscode.TextEditor | undefined): boolean {
        if (!editor || editor.document.uri.scheme === 'output' || editor.document.uri.scheme === 'vscode-userdata') {
            return false;
        }
        const changed = editor.document.uri.toString() !== this.lastDocument?.toString();
        this.lastDocument = editor.document.uri;
        return changed;
    }
}

function isInside(document: vscode.Uri, folder: vscode.Uri): boolean {
    if (document.scheme !== folder.scheme || document.authority !== folder.authority) {
        return false;
    }
    const prefix = folder.path.endsWith('/') ? folder.path : `${folder.path}/`;
    return document.path.startsWith(prefix);
}
