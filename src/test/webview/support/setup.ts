import { enableAutoUnmount } from '@vue/test-utils';
import { afterEach, beforeEach, vi } from 'vitest';

export const postedMessages: { type: string; [key: string]: unknown }[] = [];

let state: unknown;

export function webviewState(): unknown {
    return state;
}

beforeEach(() => {
    state = undefined;
    postedMessages.length = 0;
});

enableAutoUnmount(afterEach);

afterEach(() => {
    vi.useRealTimers();
});

(globalThis as Record<string, unknown>).acquireVsCodeApi = () => ({
    postMessage: (message: { type: string }) => postedMessages.push(message),
    getState: () => state,
    setState: (value: unknown) => {
        state = value;
    },
});

class StubResizeObserver {
    public observe(): void { }
    public unobserve(): void { }
    public disconnect(): void { }
}

(globalThis as Record<string, unknown>).ResizeObserver ??= StubResizeObserver;

const VIEWPORT_HEIGHT = 600;
const VIEWPORT_WIDTH = 800;
const ROW_HEIGHT = 56;
const heightOf = (element: Element): number => (element.classList.contains('virtual-list') ? VIEWPORT_HEIGHT : ROW_HEIGHT);

for (const property of ['offsetHeight', 'offsetWidth', 'clientHeight', 'clientWidth'] as const) {
    Object.defineProperty(HTMLElement.prototype, property, {
        configurable: true,
        get(this: HTMLElement) {
            return property.endsWith('Width') ? VIEWPORT_WIDTH : heightOf(this);
        },
    });
}

Element.prototype.getBoundingClientRect = function fakeRect(this: Element): DOMRect {
    return new DOMRect(0, 0, VIEWPORT_WIDTH, heightOf(this));
};
