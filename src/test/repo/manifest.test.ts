import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..', '..');
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    activationEvents: string[];
    files: string[];
    contributes: {
        commands: { command: string; title: string }[];
        configuration: { properties: Record<string, { markdownDescription?: string; description?: string }> };
        menus: Record<string, { command: string }[]>;
    };
};
const extensionSource = readFileSync(join(root, 'src', 'extension', 'extension.ts'), 'utf8');
const readme = readFileSync(join(root, 'README.md'), 'utf8');

describe('package.json', () => {
    it('registers a handler for every contributed command', () => {
        for (const { command } of manifest.contributes.commands) {
            expect(extensionSource, command).toContain(`registerCommand('${command}'`);
        }
    });

    it('only puts contributed commands in menus', () => {
        const contributed = new Set(manifest.contributes.commands.map(each => each.command));
        for (const entries of Object.values(manifest.contributes.menus)) {
            for (const entry of entries) {
                expect(contributed.has(entry.command), entry.command).toBe(true);
            }
        }
    });

    it('describes and documents every setting', () => {
        for (const [key, schema] of Object.entries(manifest.contributes.configuration.properties)) {
            expect(schema.markdownDescription ?? schema.description, key).toBeTruthy();
            expect(readme, key).toContain(`\`${key}\``);
        }
    });

    it('restores the editor tab after a reload', () => {
        const panel = /PANEL_VIEW_TYPE = '([^']+)'/.exec(readFileSync(join(root, 'src', 'extension', 'ui', 'views.ts'), 'utf8'))?.[1];
        expect(manifest.activationEvents).toContain(`onWebviewPanel:${panel ?? ''}`);
    });

    it('ships only files that exist', () => {
        for (const file of manifest.files.filter(each => !each.startsWith('out/') && !each.startsWith('public/'))) {
            expect(existsSync(join(root, file)), file).toBe(true);
        }
    });
});
