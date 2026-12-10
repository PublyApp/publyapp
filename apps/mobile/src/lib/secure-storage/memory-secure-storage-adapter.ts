import type { ISecureStorage } from './secure-storage.types';

/** In-memory adapter for tests: no native module, no module mocks. */
export class MemorySecureStorageAdapter implements ISecureStorage {
	private readonly values = new Map<string, string>();

	get(key: string): Promise<string | null> {
		return Promise.resolve(this.values.get(key) ?? null);
	}

	set(key: string, value: string): Promise<void> {
		this.values.set(key, value);
		return Promise.resolve();
	}

	remove(key: string): Promise<void> {
		this.values.delete(key);
		return Promise.resolve();
	}
}
