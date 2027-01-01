import { secureStorage } from '../secure-storage/secure-storage-instance';
import type { ISecureStorage } from '../secure-storage/secure-storage.types';

const LANGUAGE_KEY = 'publy.language';

export const readStoredLanguage = (
	storage: ISecureStorage = secureStorage,
): Promise<string | null> => {
	return storage.get(LANGUAGE_KEY);
};

export const writeStoredLanguage = (
	language: string,
	storage: ISecureStorage = secureStorage,
): Promise<void> => {
	return storage.set(LANGUAGE_KEY, language);
};
