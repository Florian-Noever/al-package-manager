
<template>
    <div class="details">
        <div v-if="!details" class="empty">
            <template v-if="store.selectedKey.value">Loading package details…</template>
            <template v-else>Select a package to see its details.</template>
        </div>
        <template v-else>
            <div class="head">
                <button v-if="store.layout === Layout.compact" type="button" class="icon-btn" title="Back to the list" @click="store.closeDetails()">
                    <SvgIcon :icon="Icon.arrowLeft" />
                </button>
                <PackageIcon
                    :title="details.title"
                    :publisher="details.publisher"
                    :app-id="details.appId"
                    :image="details.manifest?.logo"
                    tile
                    :size="44"
                />
                <div class="head-text">
                    <h2 class="ellipsis" :title="details.title">{{ details.title }}</h2>
                    <div class="muted ellipsis">by {{ details.publisher || 'unknown publisher' }}</div>
                </div>
            </div>

            <div v-if="details.error" class="notice bad"><SvgIcon :icon="Icon.error" />{{ details.error }}</div>

            <section v-if="details.installed.length > 0 || details.references.length > 0" class="state">
                <div v-for="file in details.installed" :key="file.fileKey" class="state-line">
                    <SvgIcon :icon="Icon.check" class="ok" />
                    <span>Installed <strong>{{ file.version }}</strong>{{ file.cacheFolder ? ` in ${file.cacheFolder}` : '' }}{{ file.hasSource ? ' · with source' : '' }}</span>
                    <button type="button" class="link" @click="store.remove([file.fileKey])">Remove</button>
                </div>
                <div v-for="reference in details.references" :key="reference.appKey" class="state-line">
                    <SvgIcon :icon="Icon.fileCode" />
                    <span>{{ reference.appName }} needs <strong>≥ {{ reference.version }}</strong></span>
                    <button v-if="details.appId" type="button" class="link" @click="store.removeReference(reference.appKey, details.appId)">Remove from app.json</button>
                </div>
            </section>

            <section class="install">
                <div v-if="details.variants.length > 1" class="field">
                    <label for="variant">Package</label>
                    <select id="variant" :value="details.packageId" @change="onVariant">
                        <option v-for="variant in details.variants" :key="variant.packageId" :value="variant.packageId">
                            {{ variant.country ?? 'W1' }} · {{ variant.kind === 'symbols' ? 'symbols' : variant.kind === 'app' ? 'full app' : variant.kind }} · {{ variant.sources.join(', ') }}
                        </option>
                    </select>
                </div>
                <div class="field">
                    <label for="version">Version</label>
                    <select id="version" :value="details.selectedVersion" :disabled="!details.versions || details.versions.length === 0" @change="onVersion">
                        <option v-if="!details.versions" value="">Loading versions…</option>
                        <optgroup v-for="group in versionGroups" :key="group.major" :label="`${group.major}.x (${group.versions.length})`">
                            <option v-for="version in group.versions" :key="version.text" :value="version.text">
                                {{ version.version }}{{ version.tags.length ? ` — ${version.tags.join(', ')}` : '' }}
                            </option>
                        </optgroup>
                    </select>
                </div>
                <div v-if="selectedVersion?.requires && details.target" class="notice warn">
                    <SvgIcon :icon="Icon.warning" />
                    <span>Needs {{ selectedVersion.requires }}, but {{ details.target.apps.join(', ') }} {{ details.target.apps.length === 1 ? 'targets' : 'target' }} BC {{ details.target.businessCentral }}.</span>
                </div>
                <div class="buttons">
                    <button type="button" class="btn" :disabled="!canAct" title="Download into the package cache and add it to app.json" @click="install">
                        <SvgIcon :icon="Icon.add" />Install
                    </button>
                    <button type="button" class="btn secondary" :disabled="!canAct" title="Download into the package cache only" @click="download">
                        <SvgIcon :icon="Icon.cloudDownload" />Download
                    </button>
                </div>
                <div v-if="details.fullAppPackageId" class="notice">
                    <SvgIcon :icon="Icon.info" />
                    <span v-if="options.preferSource">The full app with AL source ({{ details.fullAppPackageId }}) is used for this version.</span>
                    <span v-else>A full app with AL source exists for this version. Turn on “Prefer full app with source” to use it.</span>
                </div>
                <details class="options">
                    <summary>Options</summary>
                    <label class="check"><input v-model="options.includeDependencies" type="checkbox">Include dependencies</label>
                    <label class="check"><input v-model="options.preferSource" type="checkbox">Prefer full app with source</label>
                    <label class="check"><input v-model="options.replaceOtherVersions" type="checkbox">Replace other versions in the cache</label>
                    <label class="field">
                        <span>Dependency version</span>
                        <select v-model="options.dependencyVersion">
                            <option value="followAl">Like the AL extension</option>
                            <option value="lowest">Lowest</option>
                            <option value="highestPatch">Highest patch</option>
                            <option value="highestMinor">Highest minor</option>
                            <option value="highest">Highest</option>
                        </select>
                    </label>
                </details>
            </section>

            <section v-if="details.description || details.manifest?.brief" class="block">
                <h3>Description</h3>
                <p class="description">{{ details.manifest?.description || details.description || details.manifest?.brief }}</p>
            </section>

            <section class="block">
                <dl class="grid">
                    <dt>Package ID</dt><dd class="mono selectable">{{ details.packageId }}</dd>
                    <template v-if="details.appId"><dt>App ID</dt><dd class="mono selectable">{{ details.appId }}</dd></template>
                    <dt>Publisher</dt><dd>{{ details.publisher || '—' }}</dd>
                    <dt>Sources</dt><dd>{{ details.sources.join(', ') || '—' }}</dd>
                    <template v-if="details.versions"><dt>Versions</dt><dd>{{ details.versions.length }}</dd></template>
                    <template v-if="listing?.version"><dt>On AppSource</dt><dd>{{ listing.version }}</dd></template>
                    <template v-if="details.manifest">
                        <dt>Runtime</dt><dd>{{ details.manifest.runtime || '—' }}</dd>
                        <dt>Target</dt><dd>{{ details.manifest.target || '—' }}</dd>
                        <template v-if="details.manifest.application"><dt>Application</dt><dd>≥ {{ details.manifest.application }}</dd></template>
                        <template v-if="details.manifest.platform"><dt>Platform</dt><dd>≥ {{ details.manifest.platform }}</dd></template>
                        <dt>AL source</dt><dd>{{ details.manifest.hasSource ? 'included' : 'not included' }}</dd>
                        <template v-if="details.manifest.idRanges.length"><dt>Object IDs</dt><dd>{{ details.manifest.idRanges.join(', ') }}</dd></template>
                        <template v-if="details.manifest.builtBy || details.manifest.compilerVersion"><dt>Built</dt><dd>{{ [details.manifest.builtBy, details.manifest.compilerVersion && `compiler ${details.manifest.compilerVersion}`, details.manifest.buildTimestamp.slice(0, 10)].filter(Boolean).join(' · ') }}</dd></template>
                    </template>
                </dl>
                <div v-if="details.manifest?.links.length" class="links">
                    <button
                        v-for="link in details.manifest.links"
                        :key="link.url"
                        type="button"
                        class="link"
                        :title="link.url"
                        @click="store.openExternal(link.url)"
                    >
                        {{ link.label }}<SvgIcon :icon="Icon.linkExternal" />
                    </button>
                </div>
                <div v-if="listingLinks.length > 0" class="links store">
                    <button
                        v-for="link in listingLinks"
                        :key="link.url"
                        type="button"
                        class="link"
                        :title="link.url"
                        @click="store.openExternal(link.url)"
                    >
                        {{ link.label }}<SvgIcon :icon="Icon.linkExternal" />
                    </button>
                </div>
                <div v-if="details.manifestState !== 'loaded' && details.selectedVersion" class="more">
                    <button type="button" class="link" @click="store.loadManifest(details.packageId, details.selectedVersion)">Load app details</button>
                    <span class="muted"> — downloads the package to read its manifest (links, runtime, object IDs).</span>
                </div>
            </section>

            <section class="block">
                <h3>Dependencies</h3>
                <p v-if="!details.dependencies" class="muted">Loading…</p>
                <p v-else-if="details.dependencies.length === 0" class="muted">None for this version.</p>
                <ul v-else class="dependencies">
                    <li v-for="dependency in details.dependencies" :key="dependency.packageId">
                        <button v-if="dependency.key" type="button" class="link" @click="store.select(dependency.key)">{{ dependency.name }}</button>
                        <span v-else>{{ dependency.name }}</span>
                        <span class="muted range">{{ dependency.range }}</span>
                    </li>
                </ul>
            </section>

            <section v-if="details.manifest?.internalsVisibleTo.length" class="block">
                <h3>Internals visible to</h3>
                <p class="muted">{{ details.manifest.internalsVisibleTo.join(', ') }}</p>
            </section>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, reactive, watch } from 'vue';

import { Layout } from '@shared/dto';
import { majorOf } from '../format';
import { Icon } from '../icons';
import { useStore } from '../store';
import PackageIcon from './PackageIcon.vue';
import SvgIcon from './SvgIcon.vue';

import type { OptionsDto, VersionDto } from '@shared/dto';

const store = useStore();
const details = computed(() => store.details.value);
const options = reactive<OptionsDto>({ ...store.currentOptions() });

watch(() => store.host.value?.options, (value) => {
    if (value && !store.options.value) {
        Object.assign(options, value);
    }
});
watch(options, (value) => {
    store.options.value = { ...value };
}, { deep: true });

const versionGroups = computed(() => {
    const groups: { major: string; versions: VersionDto[] }[] = [];
    for (const version of details.value?.versions ?? []) {
        const major = majorOf(version.version);
        const group = groups.find(each => each.major === major);
        if (group) {
            group.versions.push(version);
        } else {
            groups.push({ major, versions: [version] });
        }
    }
    return groups;
});

const canAct = computed(() => !store.busy.value && Boolean(details.value?.selectedVersion) && Boolean(details.value?.packageId));
const selectedVersion = computed(() => details.value?.versions?.find(version => version.text === details.value?.selectedVersion));
const listing = computed(() => (details.value?.appId ? store.listings.get(details.value.appId.toLowerCase()) ?? undefined : undefined));
const listingLinks = computed(() => {
    const value = listing.value;
    if (!value) {
        return [];
    }
    const manifestLinks = details.value?.manifest?.links ?? [];
    const shown = (label: string, url: string | undefined): url is string => url !== undefined
        && !manifestLinks.some(link => link.url === url || link.label === label);
    return [
        { label: 'View on AppSource', url: value.url },
        ...(shown('Help', value.helpUrl) ? [{ label: 'Help', url: value.helpUrl }] : []),
        ...(shown('Support', value.supportUrl) ? [{ label: 'Support', url: value.supportUrl }] : []),
    ];
});

function onVariant(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (details.value) {
        store.select(details.value.key, value);
    }
}

function onVersion(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (details.value) {
        store.select(details.value.key, details.value.packageId, value);
    }
}

function install(): void {
    if (details.value?.selectedVersion) {
        store.install(details.value.packageId, details.value.selectedVersion);
    }
}

function download(): void {
    if (details.value?.selectedVersion) {
        store.download(details.value.packageId, details.value.selectedVersion);
    }
}
</script>

<style scoped>
.details {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 12px var(--pad) 24px;
    overflow-y: auto;
    height: 100%;
}

.head {
    display: flex;
    align-items: center;
    gap: 10px;
}

.head-text {
    min-width: 0;
}

h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
}

h3 {
    margin: 0 0 6px;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
}

.state {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.state-line {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
}

.ok {
    color: var(--ok);
}

.install {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
}

.field {
    display: grid;
    grid-template-columns: 90px 1fr;
    align-items: center;
    gap: 8px;
}

.field select {
    min-width: 0;
    width: 100%;
}

.buttons {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
}

.notice {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    font-size: 12px;
    color: var(--muted);
}

.notice.bad {
    color: var(--bad);
}

.notice.warn {
    color: var(--warn);
}

.options summary {
    cursor: pointer;
    color: var(--muted);
}

.options[open] {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.description {
    margin: 0;
    white-space: pre-wrap;
    line-height: 1.5;
}

.grid {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 4px 12px;
    margin: 0;
}

dt {
    color: var(--muted);
}

dd {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
}

.selectable {
    user-select: text;
}

.links {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 8px;
}

.links .link {
    display: inline-flex;
    align-items: center;
    gap: 3px;
}

.more {
    margin-top: 8px;
    font-size: 12px;
}

.dependencies {
    margin: 0;
    padding-left: 18px;
    line-height: 1.7;
}

.range {
    margin-left: 6px;
}
</style>
