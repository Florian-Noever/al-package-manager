import type * as vscode from 'vscode';

export interface ProvenanceRecord {
    readonly packageId: string;
    readonly version: string;
    readonly sourceId: string;
    readonly sourceName: string;
    readonly country: string | undefined;
    readonly kind: string;
}

const KEY = 'alpm.provenance';

export class Provenance {
    private readonly memento: vscode.Memento;
    private records: Record<string, ProvenanceRecord>;

    public constructor(memento: vscode.Memento) {
        this.memento = memento;
        this.records = { ...memento.get<Record<string, ProvenanceRecord>>(KEY, {}) };
    }

    public get(fileKey: string): ProvenanceRecord | undefined {
        return this.records[fileKey];
    }

    public async record(fileKey: string, record: ProvenanceRecord): Promise<void> {
        this.records[fileKey] = record;
        await this.memento.update(KEY, this.records);
    }

    public async forget(fileKeys: readonly string[]): Promise<void> {
        for (const key of fileKeys) {
            delete this.records[key];
        }
        await this.memento.update(KEY, this.records);
    }
}
