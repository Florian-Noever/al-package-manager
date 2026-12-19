import { ref, shallowReactive } from 'vue';

import { WebviewMessageType } from '@shared/messages';
import { isGuid } from '@shared/packageId';

import type { IconDto, IconRequestDto } from '@shared/dto';
import type { IconsPayload } from '@shared/messages';

const FLUSH_DELAY_MS = 120;
const REQUESTS_PER_MESSAGE = 100;

interface Pending {
    readonly publisher: string;
    watchers: number;
}

export function createPackageIcons(send: (message: { type: typeof WebviewMessageType.icons; apps: IconRequestDto[] }) => void) {
    const known = shallowReactive(new Map<string, IconDto | null>());
    const generation = ref(0);
    const requested = new Set<string>();
    const pending = new Map<string, Pending>();
    let timer: ReturnType<typeof setTimeout> | undefined;

    function get(appId: string): IconDto | null | undefined {
        return known.get(appId.toLowerCase());
    }

    function request(appId: string, publisher: string): () => void {
        const key = appId.toLowerCase();
        if (!isGuid(key) || known.has(key) || requested.has(key)) {
            return () => undefined;
        }
        const entry = pending.get(key) ?? { publisher, watchers: 0 };
        entry.watchers++;
        pending.set(key, entry);
        timer ??= setTimeout(flush, FLUSH_DELAY_MS);
        return () => {
            entry.watchers--;
        };
    }

    function flush(): void {
        timer = undefined;
        const apps = [...pending].filter(([, entry]) => entry.watchers > 0).map(([appId, entry]) => ({ appId, publisher: entry.publisher }));
        pending.clear();
        for (let start = 0; start < apps.length; start += REQUESTS_PER_MESSAGE) {
            const batch = apps.slice(start, start + REQUESTS_PER_MESSAGE);
            batch.forEach(app => requested.add(app.appId));
            send({ type: WebviewMessageType.icons, apps: batch });
        }
    }

    function receive(payload: IconsPayload): void {
        if (payload.reset) {
            known.clear();
            requested.clear();
            generation.value++;
        }
        for (const [appId, icon] of Object.entries(payload.icons)) {
            known.set(appId.toLowerCase(), icon);
        }
    }

    return { get, request, receive, generation };
}

export type PackageIcons = ReturnType<typeof createPackageIcons>;
