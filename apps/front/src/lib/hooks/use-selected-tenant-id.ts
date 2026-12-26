import { useSyncExternalStore } from 'react';
import {
	readSelectedTenantId,
	writeSelectedTenantId,
} from '~/lib/session/selected-tenant-storage';

// Selection changes made in this tab go through the setter below, which
// notifies listeners explicitly. A choice made in another tab is deliberately
// not followed: each tab keeps its own workspace. Module-level set: every
// mounted consumer shares one store.
const listeners = new Set<() => void>();

const subscribe = (onStoreChange: () => void): (() => void) => {
	listeners.add(onStoreChange);
	return () => {
		listeners.delete(onStoreChange);
	};
};

const getSnapshot = (): string | null => readSelectedTenantId();

export const setSelectedTenantId = (tenantId: string): void => {
	// Persists the value AND notifies subscribers in this tab.
	writeSelectedTenantId(tenantId);
	for (const listener of listeners) {
		listener();
	}
};

/**
 * Reactive read access to the persisted tenant-workspace preference.
 *
 * Backed by `useSyncExternalStore` so the first client render uses the same
 * stable server snapshot (`null`) the server rendered — reading localStorage
 * in a `useState` initializer makes hydration output depend on browser-only
 * state (react-doctor/no-hydration-branch-on-browser-global). After mount
 * `useSyncExternalStore` re-renders with the real stored value, so the
 * workspace still resolves on deep links and reloads.
 *
 * The returned setter persists the value AND notifies subscribers in this
 * tab. Other tabs are not notified: each keeps its own workspace.
 */
export const useSelectedTenantId = (): [
	string | null,
	(tenantId: string) => void,
] => {
	const selectedTenantId = useSyncExternalStore(
		subscribe,
		getSnapshot,
		// Server snapshot: the server never sees localStorage.
		() => null,
	);

	return [selectedTenantId, setSelectedTenantId];
};
