import { describe, expect, it } from 'vitest';

import { KindFilter, SearchIndex, SearchSort } from '../../extension/core/searchIndex';

import type { CatalogEntry } from '../../extension/core/searchIndex';

const entry = (sourceId: string, id: string, title: string, authors: string, description = '', latestVersion = '1.0.0'): CatalogEntry => ({
    sourceId,
    id,
    title,
    description,
    authors,
    latestVersion,
    versionCount: 1,
});

const ENTRIES: CatalogEntry[] = [
    entry('ms', 'Microsoft.BaseApplication.symbols.437dbf0e-84ff-417a-965d-ed2bb9650972', 'Base Application', 'Microsoft', 'Business logic', '29.2.59433.59953'),
    entry('ms', 'Microsoft.BaseApplication.DE.symbols.437dbf0e-84ff-417a-965d-ed2bb9650972', 'Base Application', 'Microsoft', 'Business logic', '29.2.59433.59953'),
    entry('ms', 'Microsoft.BaseApplication.US.symbols.437dbf0e-84ff-417a-965d-ed2bb9650972', 'Base Application', 'Microsoft', 'Business logic', '29.2.59433.59953'),
    entry('ms', 'Microsoft.SystemApplicationTestLibrary.symbols.9856ae4f-d1a7-46ef-89bb-6ef056398228', 'System Application Test Library', 'Microsoft'),
    entry('as', 'ContiniaSoftware.ContiniaCore.symbols.4b915d7e-c02a-435f-85ab-649086c1e002', 'Continia Core', 'Continia Software', 'This app is installed automatically', '29.2.0.290884'),
    entry('as', 'ContiniaSoftware.ContiniaBanking-Import.symbols.61c704e6-ebf7-42da-a774-e74475b02737', 'Continia Banking - Import', 'Continia Software', 'Bank statement import'),
    entry('as', 'ARQUICONSULTSA.ARQEBIIntegrationwithContinia.symbols.c14edd30-654a-4d8d-8eed-c68079dc44f2', 'ARQEBI Integration with Continia', 'ARQUICONSULT SA'),
    entry('private', 'ContiniaSoftware.ContiniaCore.symbols.4b915d7e-c02a-435f-85ab-649086c1e002', 'Continia Core', 'Continia Software', '', '29.3.0.1'),
];

const index = new SearchIndex(ENTRIES);

describe('SearchIndex', () => {
    it('groups country variants and sources into one package per app', () => {
        expect(index.size).toBe(5);
        const base = index.get('437dbf0e-84ff-417a-965d-ed2bb9650972');
        expect(base?.countries).toEqual(['DE', 'US']);
        const core = index.get('4b915d7e-c02a-435f-85ab-649086c1e002');
        expect(core?.sourceIds).toEqual(['as', 'private']);
        expect(core?.variants[0]?.latestVersion).toBe('29.3.0.1');
    });

    it('matches several words, publishers with spaces and titles the feed search cannot', () => {
        expect(index.search({ text: 'banking import' }).hits.map(hit => hit.item.title)).toEqual(['Continia Banking - Import']);
        expect(index.search({ text: 'continia software' }).hits.map(hit => hit.item.title)).toEqual(['Continia Banking - Import', 'Continia Core']);
        expect(index.search({ text: 'automatically' }).hits.map(hit => hit.item.title)).toEqual(['Continia Core']);
    });

    it('ranks title matches above description and publisher matches', () => {
        expect(index.search({ text: 'continia' }).hits[0]?.item.title).toBe('Continia Banking - Import');
        expect(index.search({ text: 'continia core' }).hits[0]?.item.title).toBe('Continia Core');
    });

    it('finds a package by app ID', () => {
        expect(index.search({ text: '61c704e6-ebf7-42da-a774-e74475b02737' }).hits.map(hit => hit.item.title)).toEqual(['Continia Banking - Import']);
    });

    it('filters by publisher, source, country and test libraries', () => {
        expect(index.search({ text: '', publishers: ['Microsoft'] }).total).toBe(2);
        expect(index.search({ text: 'publisher:"ARQUICONSULT SA"' }).hits.map(hit => hit.item.title)).toEqual(['ARQEBI Integration with Continia']);
        expect(index.search({ text: '', sourceIds: ['private'] }).total).toBe(1);
        expect(index.search({ text: '', hideTests: true, publishers: ['Microsoft'] }).total).toBe(1);
        const german = index.search({ text: 'base application', country: 'DE' }).hits[0];
        expect(german?.variant.country).toBe('DE');
        const swiss = index.search({ text: 'base application', country: 'CH' }).hits[0];
        expect(swiss?.variant.country).toBeUndefined();
        expect(index.search({ text: '', kind: KindFilter.app }).total).toBe(0);
    });

    it('counts publishers for the filter list and pages results', () => {
        const all = index.search({ text: '', sort: SearchSort.name, take: 2 });
        expect(all.total).toBe(5);
        expect(all.hits).toHaveLength(2);
        expect(all.publishers[0]).toEqual({ name: 'Continia Software', count: 2 });
    });
});
