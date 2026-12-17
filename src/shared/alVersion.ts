export interface AlVersion {
    readonly major: number;
    readonly minor: number;
    readonly build: number;
    readonly revision: number;
    readonly prerelease: string;
}

const VERSION_PATTERN = /^\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z][0-9A-Za-z.-]*))?(?:\+[0-9A-Za-z.-]+)?\s*$/;

export function parseVersion(text: string): AlVersion | undefined {
    const match = VERSION_PATTERN.exec(text);
    if (!match) {
        return undefined;
    }
    const parts = [match[1], match[2], match[3], match[4]].map(part => (part === undefined ? 0 : Number(part)));
    if (parts.some(part => !Number.isSafeInteger(part))) {
        return undefined;
    }
    return {
        major: parts[0] ?? 0,
        minor: parts[1] ?? 0,
        build: parts[2] ?? 0,
        revision: parts[3] ?? 0,
        prerelease: match[5] ?? '',
    };
}

export function formatVersion(version: AlVersion): string {
    const core = `${version.major}.${version.minor}.${version.build}.${version.revision}`;
    return version.prerelease ? `${core}-${version.prerelease}` : core;
}

export function normalizeVersionText(text: string): string {
    const version = parseVersion(text);
    return version ? formatVersion(version) : text.trim();
}

export function compareVersions(a: AlVersion, b: AlVersion): number {
    return Math.sign(
        a.major - b.major
        || a.minor - b.minor
        || a.build - b.build
        || a.revision - b.revision
        || comparePrerelease(a.prerelease, b.prerelease),
    );
}

export function compareVersionTexts(a: string, b: string): number {
    const left = parseVersion(a);
    const right = parseVersion(b);
    if (left && right) {
        return compareVersions(left, right);
    }
    if (left) {
        return 1;
    }
    if (right) {
        return -1;
    }
    return a.localeCompare(b);
}

export function versionsEqual(a: AlVersion, b: AlVersion): boolean {
    return compareVersions(a, b) === 0;
}

export function isPrerelease(version: AlVersion): boolean {
    return version.prerelease !== '';
}

export function sameMajor(a: AlVersion, b: AlVersion): boolean {
    return a.major === b.major;
}

export function sameMinor(a: AlVersion, b: AlVersion): boolean {
    return a.major === b.major && a.minor === b.minor;
}

export function toMajorMinor(version: AlVersion): AlVersion {
    return { major: version.major, minor: version.minor, build: 0, revision: 0, prerelease: '' };
}

export function maxVersion<T extends AlVersion>(versions: Iterable<T>): T | undefined {
    let best: T | undefined;
    for (const version of versions) {
        if (best === undefined || compareVersions(version, best) > 0) {
            best = version;
        }
    }
    return best;
}

function comparePrerelease(a: string, b: string): number {
    if (a === b) {
        return 0;
    }
    if (a === '') {
        return 1;
    }
    if (b === '') {
        return -1;
    }
    const left = a.split('.');
    const right = b.split('.');
    for (let index = 0; index < Math.max(left.length, right.length); index++) {
        const l = left[index];
        const r = right[index];
        if (l === undefined) {
            return -1;
        }
        if (r === undefined) {
            return 1;
        }
        const leftNumeric = /^\d+$/.test(l);
        const rightNumeric = /^\d+$/.test(r);
        if (leftNumeric && rightNumeric) {
            const difference = Number(l) - Number(r);
            if (difference !== 0) {
                return difference;
            }
            continue;
        }
        if (leftNumeric !== rightNumeric) {
            return leftNumeric ? -1 : 1;
        }
        const difference = l.toLowerCase() < r.toLowerCase() ? -1 : l.toLowerCase() > r.toLowerCase() ? 1 : 0;
        if (difference !== 0) {
            return difference;
        }
    }
    return 0;
}
