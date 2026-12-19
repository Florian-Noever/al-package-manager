import { computed, inject, reactive, ref, shallowReactive, watch } from 'vue';

import { Layout, OperationState, Tab } from '@shared/dto';
import { ExtensionMessageType, WebviewMessageType, isExtensionMessage } from '@shared/messages';
import { createPackageIcons } from './packageIcons';
import { getState, postMessage, setState } from './vscode';

import type {
    ConsolidateRowDto,
    DetailsDto,
    HostStateDto,
    InstalledRowDto,
    ListingDto,
    MissingRowDto,
    OperationDto,
    OptionsDto,
    PackageRowDto,
    PublisherFacetDto,
    SourceChange,
    SourceList,
    SourceTestDto,
    UpdateRowDto,
} from '@shared/dto';
import type { InjectionKey, Ref } from 'vue';

export interface Filters {
    text: string;
    sourceId: string;
    publishers: string[];
    country: string;
    kind: string;
    hideTests: boolean;
    hideInstalled: boolean;
    sort: string;
}

interface Persisted {
    readonly tab: Tab;
    readonly filters: Filters;
    readonly selectedKey: string | undefined;
    readonly detailsWidth: number;
}

const PAGE_SIZE = 100;
const SEARCH_DELAY_MS = 180;

export const DEFAULT_FILTERS: Filters = {
    text: '',
    sourceId: '',
    publishers: [],
    country: '',
    kind: 'any',
    hideTests: true,
    hideInstalled: false,
    sort: 'relevance',
};

export function createStore(layout: Layout = Layout.wide) {
    const saved = readPersisted();
    const host = ref<HostStateDto>();
    const tab = ref<Tab>(saved?.tab ?? Tab.browse);
    const filters = reactive<Filters>({ ...DEFAULT_FILTERS, ...saved?.filters });
    const results = reactive({
        rows: [] as PackageRowDto[],
        total: 0,
        publishers: [] as PublisherFacetDto[],
        partial: false,
        loading: false,
    });
    const selectedKey = ref<string | undefined>(saved?.selectedKey);
    const details = ref<DetailsDto>();
    const installed = ref<InstalledRowDto[]>([]);
    const missing = ref<MissingRowDto[]>([]);
    const updates = ref<UpdateRowDto[]>([]);
    const updatesChecked = ref(false);
    const consolidate = ref<ConsolidateRowDto[]>([]);
    const operations = ref<OperationDto[]>([]);
    const options = ref<OptionsDto | undefined>();
    const detailsWidth = ref(saved?.detailsWidth ?? 420);
    const showDetails = ref(layout === Layout.wide || selectedKey.value !== undefined);
    let requestId = 0;
    let searchTimer: ReturnType<typeof setTimeout> | undefined;
    let countryInitialised = filters.country !== '';

    const busy = computed(() => operations.value.some(operation => operation.state === OperationState.running));

    function send(message: Record<string, unknown> & { type: string }): void {
        postMessage(message);
    }

    const icons = createPackageIcons(send);
    const listings = shallowReactive(new Map<string, ListingDto | null>());
    const sourceTests = shallowReactive(new Map<string, SourceTestDto>());
    const page = ref<'packages' | 'sources'>('packages');

    function search(reset = true): void {
        if (searchTimer) {
            clearTimeout(searchTimer);
            searchTimer = undefined;
        }
        requestId++;
        results.loading = true;
        send({
            type: WebviewMessageType.search,
            requestId,
            request: {
                text: filters.text,
                sourceId: filters.sourceId,
                publishers: [...filters.publishers],
                country: filters.country,
                kind: filters.kind,
                hideTests: filters.hideTests,
                hideInstalled: filters.hideInstalled,
                sort: filters.sort,
                skip: reset ? 0 : results.rows.length,
                take: PAGE_SIZE,
            },
        });
    }

    function searchSoon(): void {
        if (searchTimer) {
            clearTimeout(searchTimer);
        }
        searchTimer = setTimeout(() => search(true), SEARCH_DELAY_MS);
    }

    function loadMore(): void {
        if (!results.loading && results.rows.length < results.total) {
            search(false);
        }
    }

    function select(key: string, packageId?: string, version?: string): void {
        selectedKey.value = key;
        showDetails.value = true;
        if (details.value?.key !== key) {
            details.value = undefined;
        }
        send({ type: WebviewMessageType.select, key, ...(packageId ? { packageId } : {}), ...(version ? { version } : {}) });
    }

    function closeDetails(): void {
        showDetails.value = layout === Layout.wide;
        if (layout === Layout.compact) {
            selectedKey.value = undefined;
        }
    }

    function currentOptions(): OptionsDto {
        return options.value ?? host.value?.options ?? { includeDependencies: true, preferSource: true, dependencyVersion: 'followAl', replaceOtherVersions: true };
    }

    function act(type: typeof WebviewMessageType.install | typeof WebviewMessageType.download, packageId: string, version: string): void {
        const key = selectedKey.value;
        if (key) {
            send({ type, key, packageId, version, options: { ...currentOptions() } });
        }
    }

    function onMessage(event: MessageEvent): void {
        const message: unknown = event.data;
        if (!isExtensionMessage(message)) {
            return;
        }
        switch (message.type) {
            case ExtensionMessageType.state: {
                const first = host.value === undefined;
                const previousCatalogs = catalogSignature(host.value);
                host.value = message.payload;
                options.value ??= { ...message.payload.options };
                if (!countryInitialised && message.payload.country) {
                    filters.country = message.payload.country;
                    countryInitialised = true;
                }
                if (first) {
                    search(true);
                    if (selectedKey.value) {
                        select(selectedKey.value);
                    }
                } else if (catalogSignature(message.payload) !== previousCatalogs) {
                    search(true);
                }
                break;
            }
            case ExtensionMessageType.searchResults: {
                const payload = message.payload;
                if (payload.requestId !== requestId) {
                    break;
                }
                results.loading = false;
                results.total = payload.total;
                results.publishers = [...payload.publishers];
                results.partial = payload.partial;
                results.rows = payload.skip === 0 ? [...payload.rows] : [...results.rows, ...payload.rows];
                break;
            }
            case ExtensionMessageType.details:
                if (message.payload.key === selectedKey.value) {
                    details.value = message.payload;
                }
                break;
            case ExtensionMessageType.installed:
                installed.value = [...message.payload.rows];
                break;
            case ExtensionMessageType.missing:
                missing.value = [...message.payload.rows];
                break;
            case ExtensionMessageType.updates:
                updates.value = [...message.payload.rows];
                updatesChecked.value = message.payload.checked;
                break;
            case ExtensionMessageType.operation: {
                const others = operations.value.filter(operation => operation.id !== message.payload.id);
                operations.value = [...others, message.payload];
                if (message.payload.state !== OperationState.running) {
                    const id = message.payload.id;
                    setTimeout(() => {
                        operations.value = operations.value.filter(operation => operation.id !== id || operation.state === OperationState.running);
                    }, 4000);
                    search(true);
                    if (selectedKey.value) {
                        send({ type: WebviewMessageType.select, key: selectedKey.value, ...(details.value ? { packageId: details.value.packageId } : {}) });
                    }
                }
                break;
            }
            case ExtensionMessageType.icons:
                icons.receive(message.payload);
                if (message.payload.reset) {
                    listings.clear();
                }
                break;
            case ExtensionMessageType.listing:
                listings.set(message.payload.appId.toLowerCase(), message.payload.listing);
                break;
            case ExtensionMessageType.consolidate:
                consolidate.value = [...message.payload.rows];
                break;
            case ExtensionMessageType.sourceTest:
                sourceTests.set(message.payload.sourceId, message.payload);
                break;
            case ExtensionMessageType.navigate: {
                const { tab: target, query, packageKey } = message.payload;
                if (target) {
                    tab.value = target;
                }
                if (query !== undefined) {
                    filters.text = query;
                    search(true);
                }
                if (packageKey) {
                    select(packageKey);
                }
                break;
            }
        }
    }

    watch(tab, () => {
        page.value = 'packages';
    });

    watch([tab, filters, selectedKey, detailsWidth], () => {
        const snapshot: Persisted = {
            tab: tab.value,
            filters: { ...filters, publishers: [...filters.publishers] },
            selectedKey: selectedKey.value,
            detailsWidth: detailsWidth.value,
        };
        setState(snapshot);
    }, { deep: true });

    function start(): () => void {
        window.addEventListener('message', onMessage);
        send({ type: WebviewMessageType.ready });
        return () => window.removeEventListener('message', onMessage);
    }

    return {
        layout,
        host,
        tab,
        filters,
        results,
        selectedKey,
        details,
        installed,
        missing,
        updates,
        updatesChecked,
        consolidate,
        operations,
        options,
        icons,
        listings,
        sourceTests,
        page,
        detailsWidth,
        showDetails,
        busy,
        start,
        search,
        searchSoon,
        loadMore,
        select,
        closeDetails,
        currentOptions,
        install: (packageId: string, version: string) => act(WebviewMessageType.install, packageId, version),
        download: (packageId: string, version: string) => act(WebviewMessageType.download, packageId, version),
        loadManifest: (packageId: string, version: string) => {
            if (selectedKey.value) {
                send({ type: WebviewMessageType.loadManifest, key: selectedKey.value, packageId, version });
            }
        },
        remove: (fileKeys: string[]) => send({ type: WebviewMessageType.remove, fileKeys }),
        removeReference: (appKey: string, appId: string) => send({ type: WebviewMessageType.removeReference, appKey, appId }),
        restore: (appIds?: string[]) => send({ type: WebviewMessageType.restore, ...(appIds ? { appIds } : {}) }),
        update: (keys: string[], raiseReferences: boolean) => send({ type: WebviewMessageType.update, keys, raiseReferences }),
        checkUpdates: () => send({ type: WebviewMessageType.checkUpdates }),
        setTarget: (appKey: string) => send({ type: WebviewMessageType.setTarget, appKey }),
        refresh: () => send({ type: WebviewMessageType.refresh }),
        openExternal: (url: string) => send({ type: WebviewMessageType.openExternal, url }),
        reveal: (fileKey: string) => send({ type: WebviewMessageType.reveal, fileKey }),
        manageSources: () => send({ type: WebviewMessageType.manageSources }),
        signIn: (sourceId: string) => send({ type: WebviewMessageType.signIn, sourceId }),
        openInEditor: () => send({ type: WebviewMessageType.openInEditor }),
        cancel: (operationId: string) => send({ type: WebviewMessageType.cancel, operationId }),
        changeSource: (list: SourceList, index: number, change: SourceChange) => send({ type: WebviewMessageType.changeSource, list, index, change }),
        addSource: () => send({ type: WebviewMessageType.addSource }),
        resetSources: () => send({ type: WebviewMessageType.resetSources }),
        testSource: (sourceId: string) => send({ type: WebviewMessageType.testSource, sourceId }),
        signOut: (sourceId: string) => send({ type: WebviewMessageType.signOut, sourceId }),
        align: (key: string, version: string) => send({ type: WebviewMessageType.align, key, version }),
    };
}

export type Store = ReturnType<typeof createStore>;

export const STORE: InjectionKey<Store> = Symbol('store');

export function useStore(): Store {
    const store = inject(STORE);
    if (!store) {
        throw new Error('The package manager store is not provided.');
    }
    return store;
}

export function useSelected<T extends { key: string }>(rows: Ref<readonly T[]>, store: Store): Ref<T | undefined> {
    return computed(() => rows.value.find(row => row.key === store.selectedKey.value));
}

function catalogSignature(state: HostStateDto | undefined): string {
    return (state?.sources ?? [])
        .filter(source => source.browse)
        .map(source => `${source.id}:${source.status}:${source.status === 'ready' ? String(source.packageCount ?? 0) : ''}`)
        .join('|');
}

function readPersisted(): Persisted | undefined {
    const state = getState();
    if (typeof state !== 'object' || state === null) {
        return undefined;
    }
    const candidate = state as Partial<Persisted>;
    const tabs = Object.values(Tab) as string[];
    return {
        tab: typeof candidate.tab === 'string' && tabs.includes(candidate.tab) ? candidate.tab : Tab.browse,
        filters: { ...DEFAULT_FILTERS, ...(typeof candidate.filters === 'object' && candidate.filters !== null ? candidate.filters : {}) },
        selectedKey: typeof candidate.selectedKey === 'string' ? candidate.selectedKey : undefined,
        detailsWidth: typeof candidate.detailsWidth === 'number' ? Math.min(900, Math.max(280, candidate.detailsWidth)) : 420,
    };
}
