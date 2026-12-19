import { describe, expect, it } from 'vitest';

import { describeChange, maxRuntimeFor, planVersionChange } from '../../extension/core/upgradePlan';
import { parseVersion } from '../../shared/alVersion';
import { must } from '../support/must';

import type { DependencyInput, DependencyOption } from '../../extension/core/upgradePlan';

const v = (text: string) => must(parseVersion(text));
const option = (text: string, required: string | undefined): DependencyOption => ({ version: v(text), text, required: required ? v(required) : undefined });
const exact = (text: string): string => text;

const CORE: DependencyInput = {
    id: '4b915d7e-c02a-435f-85ab-649086c1e002',
    name: 'Continia Core',
    publisher: 'Continia Software',
    current: '27.0.0.0',
    options: [option('27.6.0.552663', '27.0.0'), option('28.8.0.470883', '28.0.0'), option('29.2.0.290884', '29.0.0'), option('30.0.0.1-beta', '30.0.0')],
    inWorkspace: false,
};

describe('planVersionChange', () => {
    it('moves application, platform and dependencies to the target version', () => {
        const plan = planVersionChange({ application: '27.0.0.0', platform: '27.0.0.0', runtime: '16.0', dependencies: [CORE] }, v('29.0'), false, exact);
        expect(plan.changes.map(describeChange)).toEqual([
            'application 27.0.0.0 → 29.0.0.0',
            'platform 27.0.0.0 → 29.0.0.0',
            'Continia Core 27.0.0.0 → 29.2.0.290884',
        ]);
        expect(plan.problems).toEqual([]);
    });

    it('lowers the runtime when moving back to an older version', () => {
        const plan = planVersionChange({ application: '29.0.0.0', platform: '1.0.0.0', runtime: '18.0', dependencies: [{ ...CORE, current: '29.2.0.290884' }] }, v('27.0'), false, (text: string) => `${text.split('.').slice(0, 2).join('.')}.0.0`);
        expect(plan.changes.map(describeChange)).toEqual([
            'application 29.0.0.0 → 27.0.0.0',
            'runtime 18.0 → 16.0',
            'Continia Core 29.2.0.290884 → 27.6.0.0',
        ]);
    });

    it('reports dependencies it cannot move and skips workspace apps', () => {
        const plan = planVersionChange({
            application: '27.0.0.0',
            platform: undefined,
            runtime: undefined,
            dependencies: [
                { ...CORE, options: [option('27.6.0.552663', '27.0.0')] },
                { ...CORE, name: 'Unknown', options: undefined },
                { ...CORE, name: 'Library', inWorkspace: true, options: [] },
            ],
        }, v('29.0'), false, exact);
        expect(plan.changes.map(describeChange)).toEqual(['application 27.0.0.0 → 29.0.0.0', 'Continia Core 27.0.0.0 → 27.6.0.552663']);
        expect(plan.problems).toEqual(["Unknown isn't on any package source"]);
    });

    it('says when nothing fits the target', () => {
        const plan = planVersionChange({ application: '29.0.0.0', platform: undefined, runtime: undefined, dependencies: [{ ...CORE, options: [option('29.2.0.290884', '29.0.0')] }] }, v('26.0'), false, exact);
        expect(plan.problems).toEqual(['Continia Core has no version for Business Central 26']);
    });

    it('knows the newest runtime of a Business Central version', () => {
        expect(maxRuntimeFor(v('29.0'))?.major).toBe(18);
        expect(maxRuntimeFor(v('14.0'))).toBeUndefined();
    });
});
