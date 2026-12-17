import { compareVersions, formatVersion, parseVersion } from './alVersion';

import type { AlVersion } from './alVersion';

export interface VersionRange {
    readonly min?: AlVersion;
    readonly minInclusive: boolean;
    readonly max?: AlVersion;
    readonly maxInclusive: boolean;
}

export const ANY_VERSION: VersionRange = { minInclusive: true, maxInclusive: false };

export function atLeast(version: AlVersion): VersionRange {
    return { min: version, minInclusive: true, maxInclusive: false };
}

export function exactly(version: AlVersion): VersionRange {
    return { min: version, minInclusive: true, max: version, maxInclusive: true };
}

export function parseRange(text: string): VersionRange | undefined {
    const trimmed = text.trim();
    if (trimmed === '') {
        return ANY_VERSION;
    }
    const opening = trimmed[0];
    if (opening !== '[' && opening !== '(') {
        const version = parseVersion(trimmed);
        return version ? atLeast(version) : undefined;
    }
    const closing = trimmed[trimmed.length - 1];
    if (closing !== ']' && closing !== ')') {
        return undefined;
    }
    const inner = trimmed.slice(1, -1);
    const parts = inner.split(',');
    if (parts.length === 1) {
        const version = parseVersion(parts[0] ?? '');
        return opening === '[' && closing === ']' && version ? exactly(version) : undefined;
    }
    if (parts.length !== 2) {
        return undefined;
    }
    const minText = (parts[0] ?? '').trim();
    const maxText = (parts[1] ?? '').trim();
    const min = minText === '' ? undefined : parseVersion(minText);
    const max = maxText === '' ? undefined : parseVersion(maxText);
    if ((minText !== '' && min === undefined) || (maxText !== '' && max === undefined)) {
        return undefined;
    }
    return {
        ...(min ? { min } : {}),
        minInclusive: opening === '[',
        ...(max ? { max } : {}),
        maxInclusive: closing === ']',
    };
}

export function satisfies(version: AlVersion, range: VersionRange): boolean {
    if (range.min) {
        const difference = compareVersions(version, range.min);
        if (difference < 0 || (difference === 0 && !range.minInclusive)) {
            return false;
        }
    }
    if (range.max) {
        const difference = compareVersions(version, range.max);
        if (difference > 0 || (difference === 0 && !range.maxInclusive)) {
            return false;
        }
    }
    return true;
}

export function intersectRanges(a: VersionRange, b: VersionRange): VersionRange | undefined {
    const lower = pickBound(a.min, a.minInclusive, b.min, b.minInclusive, 1);
    const upper = pickBound(a.max, a.maxInclusive, b.max, b.maxInclusive, -1);
    const range: VersionRange = {
        ...(lower.version ? { min: lower.version } : {}),
        minInclusive: lower.inclusive,
        ...(upper.version ? { max: upper.version } : {}),
        maxInclusive: upper.inclusive,
    };
    if (range.min && range.max) {
        const difference = compareVersions(range.min, range.max);
        if (difference > 0 || (difference === 0 && !(range.minInclusive && range.maxInclusive))) {
            return undefined;
        }
    }
    return range;
}

export function formatRange(range: VersionRange): string {
    if (range.min && range.max && compareVersions(range.min, range.max) === 0 && range.minInclusive && range.maxInclusive) {
        return `= ${formatVersion(range.min)}`;
    }
    if (range.min && !range.max) {
        return `${range.minInclusive ? '≥' : '>'} ${formatVersion(range.min)}`;
    }
    if (!range.min && range.max) {
        return `${range.maxInclusive ? '≤' : '<'} ${formatVersion(range.max)}`;
    }
    if (!range.min && !range.max) {
        return 'any';
    }
    const min = range.min ? formatVersion(range.min) : '';
    const max = range.max ? formatVersion(range.max) : '';
    return `${range.minInclusive ? '[' : '('}${min}, ${max}${range.maxInclusive ? ']' : ')'}`;
}

function pickBound(
    left: AlVersion | undefined,
    leftInclusive: boolean,
    right: AlVersion | undefined,
    rightInclusive: boolean,
    direction: 1 | -1,
): { version: AlVersion | undefined; inclusive: boolean } {
    if (!left) {
        return { version: right, inclusive: right ? rightInclusive : direction === 1 };
    }
    if (!right) {
        return { version: left, inclusive: leftInclusive };
    }
    const difference = compareVersions(left, right) * direction;
    if (difference > 0) {
        return { version: left, inclusive: leftInclusive };
    }
    if (difference < 0) {
        return { version: right, inclusive: rightInclusive };
    }
    return { version: left, inclusive: leftInclusive && rightInclusive };
}
