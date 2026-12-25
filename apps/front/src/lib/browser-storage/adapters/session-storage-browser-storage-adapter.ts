import type { IBrowserStorage } from '../browser-storage.types';

/** Per-tab storage: a reload keeps it, another tab never sees it. */
export class SessionStorageBrowserStorageAdapter implements IBrowserStorage {
	get(key: string): string | null {
		return window.sessionStorage.getItem(key);
	}

	set(key: string, value: string): void {
		window.sessionStorage.setItem(key, value);
	}

	remove(key: string): void {
		window.sessionStorage.removeItem(key);
	}
}
