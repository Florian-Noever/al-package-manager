import * as vscode from 'vscode';

import { OperationState } from '../../shared/dto';
import { ExtensionMessageType } from '../../shared/messages';
import { describeError } from '../feeds/http';
import { Logger } from '../services/logger';

import type { ViewHub } from './viewHub';
import type { OperationDto } from '../../shared/dto';
import type { OperationContext, RunOperation } from '../operations/packageOperations';

export class OperationRunner implements vscode.Disposable {
    private readonly hub: ViewHub;
    private readonly running = new Map<string, AbortController>();
    private counter = 0;

    public constructor(hub: ViewHub) {
        this.hub = hub;
    }

    public dispose(): void {
        this.running.forEach(controller => {
            controller.abort();
        });
    }

    public cancel(id: string): void {
        this.running.get(id)?.abort();
    }

    public readonly run: RunOperation = async <T>(title: string, work: (context: OperationContext) => Promise<T>): Promise<T | undefined> => {
        const id = `operation-${++this.counter}`;
        const controller = new AbortController();
        this.running.set(id, controller);
        const post = (state: OperationDto['state'], message: string, percent?: number): void => {
            this.hub.broadcast({ type: ExtensionMessageType.operation, payload: { id, title, message, percent, state } });
        };
        post(OperationState.running, '');
        try {
            const result = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, async (progress, token) => {
                token.onCancellationRequested(() => controller.abort());
                let reported = 0;
                return await work({
                    signal: controller.signal,
                    report: (message, percent) => {
                        const increment = percent === undefined ? 0 : Math.max(0, percent - reported);
                        reported = Math.max(reported, percent ?? 0);
                        progress.report({ message, ...(increment > 0 ? { increment } : {}) });
                        post(OperationState.running, message, percent);
                    },
                });
            });
            post(OperationState.done, '');
            return result;
        } catch (error: unknown) {
            if (controller.signal.aborted) {
                post(OperationState.cancelled, 'Cancelled');
                return undefined;
            }
            Logger.error(`${title} failed: ${describeError(error)}`, error);
            post(OperationState.failed, describeError(error));
            void vscode.window.showErrorMessage(`${title} failed: ${describeError(error)}`);
            return undefined;
        } finally {
            this.running.delete(id);
        }
    };
}
