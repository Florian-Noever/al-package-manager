export function packagePatternMatcher(patterns: readonly string[] | undefined): (packageId: string) => boolean {
    const expressions = (patterns ?? []).map(pattern => new RegExp(`^${pattern.trim().replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i'));
    return expressions.length === 0 ? () => true : packageId => expressions.some(expression => expression.test(packageId));
}
