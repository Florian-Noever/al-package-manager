import * as vscode from 'vscode';

const ATTEMPTS = 5;

export async function writeFileAtomic(target: vscode.Uri, bytes: Uint8Array): Promise<void> {
    const temporary = target.with({ path: `${target.path}.alpm-${Date.now().toString(36)}.tmp` });
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(target, '..'));
    await vscode.workspace.fs.writeFile(temporary, bytes);
    try {
        await withRetries(() => Promise.resolve(vscode.workspace.fs.rename(temporary, target, { overwrite: true })));
    } catch (error: unknown) {
        await deleteQuietly(temporary);
        throw error;
    }
}

export async function deleteFile(target: vscode.Uri): Promise<void> {
    await withRetries(() => Promise.resolve(vscode.workspace.fs.delete(target, { useTrash: false })));
}

export async function deleteQuietly(target: vscode.Uri): Promise<void> {
    await Promise.resolve(vscode.workspace.fs.delete(target, { recursive: true, useTrash: false })).catch(() => undefined);
}

export async function withRetries<T>(work: () => Promise<T>, attempts = ATTEMPTS): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < attempts; attempt++) {
        try {
            return await work();
        } catch (error: unknown) {
            lastError = error;
            if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') {
                throw error;
            }
            await new Promise(resolve => setTimeout(resolve, 200 * 2 ** attempt));
        }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
