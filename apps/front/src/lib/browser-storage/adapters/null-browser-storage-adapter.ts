import type { IBrowserStorage } from '../browser-storage.types';

/**
 * Null Object for environments without browser storage (SSR). It holds no
 * state, so a value written during one request can never be read by another;
 * callers need no `isBrowser` guard.
 */
export class NullBrowserStorageAdapter implements IBrowserStorage {
	get(_key: string): string | null {
		return null;
	}

	set(_key: string, _value: string): void {}

	remove(_key: string): void {}
}
