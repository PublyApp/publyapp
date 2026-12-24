import { secureStorage } from '../secure-storage/secure-storage-instance';
import type { ISecureStorage } from '../secure-storage/secure-storage.types';

const SESSION_TOKEN_KEY = 'publy.session-token';
const TENANT_ID_KEY = 'publy.tenant-id';

export type StoredSession = {
	sessionToken: string | null;
	tenantId: string | null;
};

export const readStoredSession = async (
	storage: ISecureStorage = secureStorage,
): Promise<StoredSession> => {
	const [sessionToken, tenantId] = await Promise.all([
		storage.get(SESSION_TOKEN_KEY),
		storage.get(TENANT_ID_KEY),
	]);
	return { sessionToken, tenantId };
};

export const writeSessionToken = (
	sessionToken: string,
	storage: ISecureStorage = secureStorage,
): Promise<void> => {
	return storage.set(SESSION_TOKEN_KEY, sessionToken);
};

export const writeTenantId = (
	tenantId: string,
	storage: ISecureStorage = secureStorage,
): Promise<void> => {
	return storage.set(TENANT_ID_KEY, tenantId);
};

export const clearStoredSession = async (
	storage: ISecureStorage = secureStorage,
): Promise<void> => {
	await Promise.all([
		storage.remove(SESSION_TOKEN_KEY),
		storage.remove(TENANT_ID_KEY),
	]);
};
