export function firstNonEmpty(...values: readonly (string | undefined)[]): string {
    return values.find(value => value !== undefined && value !== '') ?? '';
}
