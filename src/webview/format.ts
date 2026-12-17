export function formatSize(bytes: number): string {
    if (bytes >= 1024 * 1024) {
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function formatCount(count: number): string {
    return count.toLocaleString('en-US');
}

export function initials(title: string, publisher: string): string {
    const words = title.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(word => word !== '');
    const letters = words.length >= 2
        ? `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}`
        : (words[0] ?? publisher).slice(0, 2);
    return letters.toUpperCase() || '?';
}

export function hue(text: string): number {
    let hash = 0;
    for (const character of text) {
        hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % 3600;
    }
    return hash % 360;
}

export function relativeTime(timestamp: number | undefined, now = Date.now()): string {
    if (timestamp === undefined) {
        return '';
    }
    const minutes = Math.round((now - timestamp) / 60_000);
    if (minutes < 1) {
        return 'just now';
    }
    if (minutes < 60) {
        return `${minutes} min ago`;
    }
    const hours = Math.round(minutes / 60);
    return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

export function majorOf(version: string): string {
    return version.split('.')[0] ?? version;
}
