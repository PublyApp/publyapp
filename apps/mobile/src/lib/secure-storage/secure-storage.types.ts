/** Port: async key/value storage for small secrets (session token, tenant id, language). */
export interface ISecureStorage {
	get(key: string): Promise<string | null>;
	set(key: string, value: string): Promise<void>;
	remove(key: string): Promise<void>;
}
