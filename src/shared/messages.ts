import { SourceChange, SourceList } from './dto';
import { isGuid } from './packageId';

import type {
    ConsolidateRowDto,
    DetailsDto,
    HostStateDto,
    IconDto,
    IconRequestDto,
    ListingDto,
    SourceTestDto,
    InstalledRowDto,
    MissingRowDto,
    OperationDto,
    OptionsDto,
    SearchRequestDto,
    SearchResultDto,
    Tab,
    UpdateRowDto,
} from './dto';

export const ExtensionMessageType = {
    state: 'state',
    searchResults: 'searchResults',
    details: 'details',
    installed: 'installed',
    missing: 'missing',
    updates: 'updates',
    operation: 'operation',
    navigate: 'navigate',
    icons: 'icons',
    listing: 'listing',
    sourceTest: 'sourceTest',
    consolidate: 'consolidate',
} as const;
export type ExtensionMessageType = typeof ExtensionMessageType[keyof typeof ExtensionMessageType];

export interface NavigatePayload {
    readonly tab?: Tab;
    readonly query?: string;
    readonly packageKey?: string;
}

export type ExtensionMessage =
    | { readonly type: typeof ExtensionMessageType.state; readonly payload: HostStateDto }
    | { readonly type: typeof ExtensionMessageType.searchResults; readonly payload: SearchResultDto }
    | { readonly type: typeof ExtensionMessageType.details; readonly payload: DetailsDto }
    | { readonly type: typeof ExtensionMessageType.installed; readonly payload: { readonly rows: readonly InstalledRowDto[] } }
    | { readonly type: typeof ExtensionMessageType.missing; readonly payload: { readonly rows: readonly MissingRowDto[] } }
    | { readonly type: typeof ExtensionMessageType.updates; readonly payload: { readonly rows: readonly UpdateRowDto[]; readonly checked: boolean } }
    | { readonly type: typeof ExtensionMessageType.operation; readonly payload: OperationDto }
    | { readonly type: typeof ExtensionMessageType.navigate; readonly payload: NavigatePayload }
    | { readonly type: typeof ExtensionMessageType.icons; readonly payload: IconsPayload }
    | { readonly type: typeof ExtensionMessageType.listing; readonly payload: ListingPayload }
    | { readonly type: typeof ExtensionMessageType.sourceTest; readonly payload: SourceTestDto }
    | { readonly type: typeof ExtensionMessageType.consolidate; readonly payload: { readonly rows: readonly ConsolidateRowDto[] } };

export interface ListingPayload {
    readonly appId: string;
    readonly listing: ListingDto | null;
}

export interface IconsPayload {
    readonly icons: Readonly<Record<string, IconDto | null>>;
    readonly reset?: boolean;
}

export const WebviewMessageType = {
    ready: 'ready',
    search: 'search',
    select: 'select',
    loadManifest: 'loadManifest',
    install: 'install',
    download: 'download',
    remove: 'remove',
    removeReference: 'removeReference',
    restore: 'restore',
    update: 'update',
    checkUpdates: 'checkUpdates',
    setTarget: 'setTarget',
    setCountry: 'setCountry',
    refresh: 'refresh',
    openExternal: 'openExternal',
    reveal: 'reveal',
    manageSources: 'manageSources',
    signIn: 'signIn',
    openInEditor: 'openInEditor',
    cancel: 'cancel',
    icons: 'icons',
    changeSource: 'changeSource',
    addSource: 'addSource',
    resetSources: 'resetSources',
    testSource: 'testSource',
    signOut: 'signOut',
    align: 'align',
} as const;
export type WebviewMessageType = typeof WebviewMessageType[keyof typeof WebviewMessageType];

export type WebviewMessage =
    | { readonly type: typeof WebviewMessageType.ready }
    | { readonly type: typeof WebviewMessageType.search; readonly requestId: number; readonly request: SearchRequestDto }
    | { readonly type: typeof WebviewMessageType.select; readonly key: string; readonly packageId?: string; readonly version?: string }
    | { readonly type: typeof WebviewMessageType.loadManifest; readonly key: string; readonly packageId: string; readonly version: string }
    | { readonly type: typeof WebviewMessageType.install; readonly key: string; readonly packageId: string; readonly version: string; readonly options: OptionsDto }
    | { readonly type: typeof WebviewMessageType.download; readonly key: string; readonly packageId: string; readonly version: string; readonly options: OptionsDto }
    | { readonly type: typeof WebviewMessageType.remove; readonly fileKeys: readonly string[] }
    | { readonly type: typeof WebviewMessageType.removeReference; readonly appKey: string; readonly appId: string }
    | { readonly type: typeof WebviewMessageType.restore; readonly appIds?: readonly string[] }
    | { readonly type: typeof WebviewMessageType.update; readonly keys: readonly string[]; readonly raiseReferences: boolean }
    | { readonly type: typeof WebviewMessageType.checkUpdates }
    | { readonly type: typeof WebviewMessageType.setTarget; readonly appKey: string }
    | { readonly type: typeof WebviewMessageType.setCountry; readonly country: string }
    | { readonly type: typeof WebviewMessageType.refresh }
    | { readonly type: typeof WebviewMessageType.openExternal; readonly url: string }
    | { readonly type: typeof WebviewMessageType.reveal; readonly fileKey: string }
    | { readonly type: typeof WebviewMessageType.manageSources }
    | { readonly type: typeof WebviewMessageType.signIn; readonly sourceId: string }
    | { readonly type: typeof WebviewMessageType.openInEditor }
    | { readonly type: typeof WebviewMessageType.cancel; readonly operationId: string }
    | { readonly type: typeof WebviewMessageType.icons; readonly apps: readonly IconRequestDto[] }
    | { readonly type: typeof WebviewMessageType.changeSource; readonly list: SourceList; readonly index: number; readonly change: SourceChange }
    | { readonly type: typeof WebviewMessageType.addSource }
    | { readonly type: typeof WebviewMessageType.resetSources }
    | { readonly type: typeof WebviewMessageType.testSource; readonly sourceId: string }
    | { readonly type: typeof WebviewMessageType.signOut; readonly sourceId: string }
    | { readonly type: typeof WebviewMessageType.align; readonly key: string; readonly version: string };

const MAX_ICON_REQUESTS = 200;

function asRecord(value: unknown): Record<string, unknown> | undefined {
    return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined;
}

function isOneOf<T extends string>(value: unknown, allowed: Readonly<Record<string, T>>): value is T {
    return typeof value === 'string' && (Object.values(allowed) as string[]).includes(value);
}

const isString = (value: unknown): value is string => typeof value === 'string';
const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every(isString);
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

function isOptions(value: unknown): boolean {
    const options = asRecord(value);
    return options !== undefined
        && isBoolean(options.includeDependencies)
        && isBoolean(options.preferSource)
        && isBoolean(options.replaceOtherVersions)
        && isString(options.dependencyVersion);
}

function isSearchRequest(value: unknown): boolean {
    const request = asRecord(value);
    return request !== undefined
        && isString(request.text)
        && isString(request.sourceId)
        && isStringArray(request.publishers)
        && isString(request.country)
        && isString(request.kind)
        && isBoolean(request.hideTests)
        && isBoolean(request.hideInstalled)
        && isString(request.sort)
        && isCount(request.skip)
        && isCount(request.take);
}

function isIconRequests(value: unknown): boolean {
    return Array.isArray(value)
        && value.length <= MAX_ICON_REQUESTS
        && value.every((entry) => {
            const request = asRecord(entry);
            return request !== undefined
                && isString(request.appId)
                && isGuid(request.appId)
                && isString(request.publisher)
                && request.publisher.length <= 200;
        });
}

const PACKAGE_ACTION = (message: Record<string, unknown>): boolean => isString(message.key)
    && isString(message.packageId)
    && isString(message.version)
    && isOptions(message.options);

const GUARDS: { readonly [K in WebviewMessage['type']]: (message: Record<string, unknown>) => boolean } = {
    ready: () => true,
    search: message => isCount(message.requestId) && isSearchRequest(message.request),
    select: message => isString(message.key)
        && (message.packageId === undefined || isString(message.packageId))
        && (message.version === undefined || isString(message.version)),
    loadManifest: message => isString(message.key) && isString(message.packageId) && isString(message.version),
    install: PACKAGE_ACTION,
    download: PACKAGE_ACTION,
    remove: message => isStringArray(message.fileKeys),
    removeReference: message => isString(message.appKey) && isString(message.appId),
    restore: message => message.appIds === undefined || isStringArray(message.appIds),
    update: message => isStringArray(message.keys) && isBoolean(message.raiseReferences),
    checkUpdates: () => true,
    setTarget: message => isString(message.appKey),
    setCountry: message => isString(message.country),
    refresh: () => true,
    openExternal: message => isString(message.url) && /^https?:\/\//i.test(message.url),
    reveal: message => isString(message.fileKey),
    manageSources: () => true,
    signIn: message => isString(message.sourceId),
    openInEditor: () => true,
    cancel: message => isString(message.operationId),
    icons: message => isIconRequests(message.apps),
    changeSource: message => isOneOf(message.list, SourceList) && isCount(message.index) && isOneOf(message.change, SourceChange),
    addSource: () => true,
    resetSources: () => true,
    testSource: message => isString(message.sourceId),
    signOut: message => isString(message.sourceId),
    align: message => isString(message.key) && isString(message.version),
};

export function isWebviewMessage(value: unknown): value is WebviewMessage {
    const message = asRecord(value);
    if (message === undefined || !isOneOf(message.type, WebviewMessageType)) {
        return false;
    }
    return GUARDS[message.type](message);
}

export function isExtensionMessage(value: unknown): value is ExtensionMessage {
    const message = asRecord(value);
    return message !== undefined && isOneOf(message.type, ExtensionMessageType) && asRecord(message.payload) !== undefined;
}
