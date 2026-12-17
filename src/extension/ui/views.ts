import * as vscode from 'vscode';

import { Layout } from '../../shared/dto';
import { readSettings } from '../services/settings';
import { getWebviewHtml, localResourceRoots } from './webviewHtml';

import type { ViewHub } from './viewHub';

export const PANEL_VIEW_TYPE = 'alpm.manager';
export const SIDEBAR_VIEW_ID = 'alpm.manager';

export class ManagerPanel {
    private static current: ManagerPanel | undefined;
    private readonly panel: vscode.WebviewPanel;
    private readonly disposables: vscode.Disposable[] = [];

    private constructor(panel: vscode.WebviewPanel, extensionUri: vscode.Uri, hub: ViewHub) {
        this.panel = panel;
        panel.iconPath = vscode.Uri.joinPath(extensionUri, 'assets', 'icon-x48.png');
        panel.webview.options = { enableScripts: true, localResourceRoots: localResourceRoots(extensionUri) };
        this.disposables.push(hub.attach(panel.webview, Layout.wide));
        panel.onDidDispose(() => {
            ManagerPanel.current = undefined;
            this.disposables.forEach(each => {
                each.dispose();
            });
        });
        void getWebviewHtml(panel.webview, extensionUri, Layout.wide).then((html) => {
            panel.webview.html = html;
        });
    }

    public static show(extensionUri: vscode.Uri, hub: ViewHub): void {
        if (ManagerPanel.current) {
            ManagerPanel.current.panel.reveal();
            return;
        }
        const panel = vscode.window.createWebviewPanel(PANEL_VIEW_TYPE, 'AL Package Manager', vscode.ViewColumn.Active, {
            enableScripts: true,
            localResourceRoots: localResourceRoots(extensionUri),
        });
        ManagerPanel.current = new ManagerPanel(panel, extensionUri, hub);
    }

    public static revive(panel: vscode.WebviewPanel, extensionUri: vscode.Uri, hub: ViewHub): void {
        ManagerPanel.current?.panel.dispose();
        ManagerPanel.current = new ManagerPanel(panel, extensionUri, hub);
    }
}

export class SidebarProvider implements vscode.WebviewViewProvider {
    private readonly extensionUri: vscode.Uri;
    private readonly hub: ViewHub;

    public constructor(extensionUri: vscode.Uri, hub: ViewHub) {
        this.extensionUri = extensionUri;
        this.hub = hub;
    }

    public async resolveWebviewView(view: vscode.WebviewView): Promise<void> {
        view.webview.options = { enableScripts: true, localResourceRoots: localResourceRoots(this.extensionUri) };
        const attachment = this.hub.attach(view.webview, Layout.compact);
        const visibility = view.onDidChangeVisibility(() => {
            if (view.visible) {
                this.openEditorIfWanted();
            }
        });
        view.onDidDispose(() => {
            attachment.dispose();
            visibility.dispose();
        });
        view.webview.html = await getWebviewHtml(view.webview, this.extensionUri, Layout.compact);
        this.openEditorIfWanted();
    }

    private openEditorIfWanted(): void {
        if (readSettings().openEditorOnShow) {
            void vscode.commands.executeCommand('alpm.open');
        }
    }
}

export class MissingStatusBar implements vscode.Disposable {
    private readonly item: vscode.StatusBarItem;

    public constructor() {
        this.item = vscode.window.createStatusBarItem('alpm.missing', vscode.StatusBarAlignment.Left, 50);
        this.item.name = 'AL Package Manager';
        this.item.command = 'alpm.showMissing';
    }

    public dispose(): void {
        this.item.dispose();
    }

    public update(missing: number): void {
        if (missing === 0) {
            this.item.hide();
            return;
        }
        this.item.text = `$(package) ${missing} missing`;
        this.item.tooltip = `AL Package Manager: ${missing} dependenc${missing === 1 ? 'y is' : 'ies are'} missing from the package cache. Click to review and restore.`;
        this.item.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
        this.item.show();
    }
}
