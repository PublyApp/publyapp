import * as SecureStore from 'expo-secure-store';

import type { ISecureStorage } from './secure-storage.types';

/** The only module allowed to import `expo-secure-store`. */
export class ExpoSecureStoreAdapter implements ISecureStorage {
	get(key: string): Promise<string | null> {
		return SecureStore.getItemAsync(key);
	}

	set(key: string, value: string): Promise<void> {
		return SecureStore.setItemAsync(key, value);
	}

	remove(key: string): Promise<void> {
		return SecureStore.deleteItemAsync(key);
	}
}
