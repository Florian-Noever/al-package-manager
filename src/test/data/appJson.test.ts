import { describe, expect, it } from 'vitest';

import { parseAppJson } from '../../extension/core/appJson';
import { VersionChange, applyTextEdits, classifyVersionChange, currentVersionFor, detectFormatting, editAppJson } from '../../extension/core/appJsonEdit';

const APP_JSON = `{
  "id": "11111111-2222-3333-4444-555555555555",
  "name": "Sales Ext",
  "publisher": "Contoso",
  "version": "1.0.0.0",
  "dependencies": [
    {
      "id": "4b915d7e-c02a-435f-85ab-649086c1e002",
      "name": "Continia Core",
      "publisher": "Continia Software",
      "version": "27.0.0.0"
    }
  ],
  "platform": "1.0.0.0",
  "application": "27.0.0.0",
  "runtime": "14.0"
}
`;

const CORE = { id: '4b915d7e-c02a-435f-85ab-649086c1e002', name: 'Continia Core', publisher: 'Continia Software' };

describe('parseAppJson', () => {
    it('reads the fields ALPM needs', () => {
        const result = parseAppJson(APP_JSON);
        expect(result.ok).toBe(true);
        if (!result.ok) {
            return;
        }
        expect(result.app).toMatchObject({
            id: '11111111-2222-3333-4444-555555555555',
            name: 'Sales Ext',
            publisher: 'Contoso',
            version: '1.0.0.0',
            application: '27.0.0.0',
            platform: '1.0.0.0',
        });
        expect(result.app.dependencies).toEqual([{ ...CORE, version: '27.0.0.0', index: 0, idProperty: 'id' }]);
    });

    it('accepts the legacy appId property, comments and trailing commas', () => {
        const result = parseAppJson(`{
            // legacy
            "id": "{AAAAAAAA-2222-3333-4444-555555555555}",
            "name": "Old",
            "dependencies": [ { "appId": "BBBBBBBB-2222-3333-4444-555555555555", "name": "Dep", "publisher": "P", "version": "1.0.0.0", }, ],
        }`);
        expect(result.ok && result.app.id).toBe('aaaaaaaa-2222-3333-4444-555555555555');
        expect(result.ok && result.app.dependencies[0]).toMatchObject({ id: 'bbbbbbbb-2222-3333-4444-555555555555', idProperty: 'appId' });
    });

    it('reports broken files', () => {
        expect(parseAppJson('{ "name": ').ok).toBe(false);
        expect(parseAppJson('[]').ok).toBe(false);
        expect(parseAppJson('{ "name": "no id" }').ok).toBe(false);
    });
});

describe('editAppJson', () => {
    it('changes the runtime', () => {
        const withRuntime = applyTextEdits(APP_JSON, editAppJson(APP_JSON, { kind: 'runtime', version: '16.0' }));
        expect(currentVersionFor(withRuntime, { kind: 'runtime', version: '' })).toBe('16.0');
        const lowered = applyTextEdits(withRuntime, editAppJson(withRuntime, { kind: 'runtime', version: '15.0' }));
        expect(currentVersionFor(lowered, { kind: 'runtime', version: '' })).toBe('15.0');
    });

    it('raises an existing dependency in place', () => {
        const edited = applyTextEdits(APP_JSON, editAppJson(APP_JSON, { kind: 'dependency', dependency: { ...CORE, version: '29.2.0.290884' } }));
        expect(edited).toBe(APP_JSON.replace('"version": "27.0.0.0"', '"version": "29.2.0.290884"'));
    });

    it('appends a new dependency in the file\'s own indentation', () => {
        const edited = applyTextEdits(APP_JSON, editAppJson(APP_JSON, {
            kind: 'dependency',
            dependency: { id: '83461f48-dd16-49ea-b00c-e656830c640f', name: 'Continia Banking', publisher: 'Continia Software', version: '29.2.1.286565' },
        }));
        const parsed = parseAppJson(edited);
        expect(parsed.ok && parsed.app.dependencies.map(each => each.name)).toEqual(['Continia Core', 'Continia Banking']);
        expect(edited).toContain('\n    {\n      "id": "83461f48-dd16-49ea-b00c-e656830c640f",\n      "name": "Continia Banking",');
        expect(edited.endsWith('}\n')).toBe(true);
    });

    it('creates the dependencies array when there is none', () => {
        const source = '{\n\t"id": "11111111-2222-3333-4444-555555555555",\n\t"name": "A"\n}';
        const edited = applyTextEdits(source, editAppJson(source, { kind: 'dependency', dependency: { ...CORE, version: '1.0.0.0' } }));
        const parsed = parseAppJson(edited);
        expect(parsed.ok && parsed.app.dependencies).toHaveLength(1);
        expect(edited).toContain('\n\t"dependencies": [');
    });

    it('sets application and platform', () => {
        const edited = applyTextEdits(APP_JSON, editAppJson(APP_JSON, { kind: 'application', version: '29.2.0.0' }));
        expect(edited).toContain('"application": "29.2.0.0"');
        const withPlatform = applyTextEdits(edited, editAppJson(edited, { kind: 'platform', version: '29.0.0.0' }));
        expect(withPlatform).toContain('"platform": "29.0.0.0"');
    });

    it('removes a dependency', () => {
        const edited = applyTextEdits(APP_JSON, editAppJson(APP_JSON, { kind: 'removeDependency', id: CORE.id.toUpperCase() }));
        const parsed = parseAppJson(edited);
        expect(parsed.ok && parsed.app.dependencies).toEqual([]);
    });

    it('detects indentation and line endings', () => {
        expect(detectFormatting('{\r\n\t"a": 1\r\n}')).toEqual({ insertSpaces: false, tabSize: 4, eol: '\r\n' });
        expect(detectFormatting('{\n  "a": 1\n}')).toEqual({ insertSpaces: true, tabSize: 2, eol: '\n' });
    });
});

describe('classifyVersionChange', () => {
    it.each([
        [undefined, '1.0.0.0', VersionChange.add],
        ['27.0.0.0', '29.2.0.0', VersionChange.upgrade],
        ['29.2.0.0', '29.2', VersionChange.same],
        ['29.2.0.0', '27.0.0.0', VersionChange.downgrade],
    ])('%s → %s is %s', (current, next, expected) => {
        expect(classifyVersionChange(current, next)).toBe(expected);
    });
});
