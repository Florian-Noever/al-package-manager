import { describe, expect, it } from 'vitest';

import { compareVersionTexts, formatVersion, normalizeVersionText, parseVersion } from '../../shared/alVersion';
import { atLeast, formatRange, intersectRanges, parseRange, satisfies } from '../../shared/versionRange';

const v = (text: string) => {
    const version = parseVersion(text);
    if (!version) {
        throw new Error(`bad version ${text}`);
    }
    return version;
};

describe('parseVersion', () => {
    it.each([
        ['29.2.59433.59953', '29.2.59433.59953'],
        ['1.0.42008', '1.0.42008.0'],
        ['26.12.1', '26.12.1.0'],
        ['29.0.59842', '29.0.59842.0'],
        ['25', '25.0.0.0'],
        ['1.2.3-beta.1', '1.2.3.0-beta.1'],
        ['1.2.3+build.5', '1.2.3.0'],
    ])('reads %s as %s', (text, expected) => {
        expect(formatVersion(v(text))).toBe(expected);
    });

    it.each(['', 'abc', '1..2', '1.2.3.4.5'])('rejects %j', (text) => {
        expect(parseVersion(text)).toBeUndefined();
    });

    it('normalizes NuGet versions to four parts', () => {
        expect(normalizeVersionText('29.0.59842')).toBe('29.0.59842.0');
    });
});

describe('compareVersionTexts', () => {
    it('orders by every part', () => {
        const sorted = ['29.2.0.290884', '1.0.42008', '29.10.0.1', '29.2.0.275350', '28.8.0.470883'].sort(compareVersionTexts);
        expect(sorted).toEqual(['1.0.42008', '28.8.0.470883', '29.2.0.275350', '29.2.0.290884', '29.10.0.1']);
    });

    it('treats a missing part as zero', () => {
        expect(compareVersionTexts('26.12.1', '26.12.1.0')).toBe(0);
    });

    it('ranks a prerelease below its release', () => {
        expect(compareVersionTexts('1.0.0-beta', '1.0.0')).toBe(-1);
        expect(compareVersionTexts('1.0.0-beta.2', '1.0.0-beta.10')).toBe(-1);
    });
});

describe('version ranges', () => {
    it('reads a bare version as a minimum', () => {
        const range = parseRange('25.0.0');
        expect(range && satisfies(v('25.0.0.0'), range)).toBe(true);
        expect(range && satisfies(v('29.2.0.0'), range)).toBe(true);
        expect(range && satisfies(v('24.9.0.0'), range)).toBe(false);
    });

    it('reads Microsoft bracket ranges with exclusive upper bounds', () => {
        const range = parseRange('[29.2.0.0,29.3.0.0)');
        expect(range).toBeDefined();
        expect(satisfies(v('29.2.59433.59953'), range!)).toBe(true);
        expect(satisfies(v('29.3.0.0'), range!)).toBe(false);
        expect(satisfies(v('29.1.9.9'), range!)).toBe(false);
    });

    it('reads exact and open ranges', () => {
        expect(formatRange(parseRange('[1.0]')!)).toBe('= 1.0.0.0');
        expect(formatRange(parseRange('(,2.0]')!)).toBe('≤ 2.0.0.0');
        expect(formatRange(parseRange('(1.0,)')!)).toBe('> 1.0.0.0');
        expect(parseRange('(1.0)')).toBeUndefined();
        expect(parseRange('[a,b]')).toBeUndefined();
    });

    it('intersects to the tighter bounds', () => {
        const merged = intersectRanges(atLeast(v('29.0')), parseRange('[29.2.0.0,29.3.0.0)')!);
        expect(formatRange(merged!)).toBe('[29.2.0.0, 29.3.0.0)');
        expect(intersectRanges(atLeast(v('30.0')), parseRange('[29.2.0.0,29.3.0.0)')!)).toBeUndefined();
    });
});
