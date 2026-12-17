import * as vscode from 'vscode';

import type { Layout } from '../../shared/dto';

const TEMPLATE = ['media', 'webview.html'];
const BUNDLE = 'public';

export function localResourceRoots(extensionUri: vscode.Uri): vscode.Uri[] {
    return [vscode.Uri.joinPath(extensionUri, BUNDLE)];
}

export async function getWebviewHtml(webview: vscode.Webview, extensionUri: vscode.Uri, layout: Layout): Promise<string> {
    const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(extensionUri, ...TEMPLATE));
    const template = new TextDecoder().decode(bytes);
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, BUNDLE, 'app.js'));
    const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, BUNDLE, 'styles.css'));
    return template
        .replace(/%NONCE%/g, createNonce())
        .replace(/%CSP_SOURCE%/g, webview.cspSource)
        .replace(/%SCRIPT_URI%/g, scriptUri.toString())
        .replace(/%CSS_URI%/g, cssUri.toString())
        .replace(/%LAYOUT%/g, layout);
}

function createNonce(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
