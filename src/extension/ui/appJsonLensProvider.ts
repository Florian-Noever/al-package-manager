import * as vscode from 'vscode';

import { appJsonLenses } from '../core/appJsonLenses';
import { readSettings } from '../services/settings';

import type { LensAction } from '../core/appJsonLenses';
import type { UpdateRowDto } from '../../shared/dto';
import type { WorkspaceApp, WorkspaceModel } from '../workspace/workspaceModel';

export const LensCommand = {
    restore: 'alpm.lens.restore',
    update: 'alpm.lens.update',
    show: 'alpm.lens.show',
    checkUpdates: 'alpm.lens.checkUpdates',
} as const;

export interface UpdateState {
    readonly rows: readonly UpdateRowDto[];
    readonly checked: boolean;
}

export class AppJsonLensProvider implements vscode.CodeLensProvider, vscode.Disposable {
    private readonly changed = new vscode.EventEmitter<void>();
    public readonly onDidChangeCodeLenses = this.changed.event;
    private readonly model: WorkspaceModel;
    private readonly updates: () => UpdateState;

    public constructor(model: WorkspaceModel, updates: () => UpdateState) {
        this.model = model;
        this.updates = updates;
    }

    public refresh(): void {
        this.changed.fire();
    }

    public dispose(): void {
        this.changed.dispose();
    }

    public provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
        if (!readSettings(document.uri).appJsonCodeLens) {
            return [];
        }
        const app = this.model.apps.find(each => each.uri.toString() === document.uri.toString());
        const analysis = app ? this.model.analysis(app.key) : undefined;
        if (!app || !analysis) {
            return [];
        }
        const { rows, checked } = this.updates();
        const updates = checked ? new Map(rows.map(row => [row.appId, row.availableVersion])) : undefined;
        return appJsonLenses({ text: document.getText(), analysis, updates }).map((lens) => {
            const line = document.positionAt(lens.offset).line;
            return new vscode.CodeLens(new vscode.Range(line, 0, line, 0), { title: lens.title, ...commandFor(lens.action, app) });
        });
    }
}

function commandFor(action: LensAction, app: WorkspaceApp): { command: string; arguments?: unknown[]; tooltip?: string } {
    switch (action.kind) {
        case 'restore':
            return { command: LensCommand.restore, arguments: [app.key, action.appIds], tooltip: 'Download what this app is missing into the package cache' };
        case 'update':
            return { command: LensCommand.update, arguments: [action.appId], tooltip: 'Update this package' };
        case 'show':
            return { command: LensCommand.show, arguments: [action.appId], tooltip: 'Show this package in AL Package Manager' };
        case 'checkUpdates':
            return { command: LensCommand.checkUpdates, tooltip: 'Look for newer versions on the package sources' };
        case 'none':
            return { command: '' };
    }
}
