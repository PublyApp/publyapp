type Destroyable = { destroy: () => void };

/**
 * Histories created by a routing harness never register a window listener
 * themselves, but the router holds them until GC. Each harness registers its
 * history here and destroys them on teardown, so a stale history cannot answer
 * a later test's navigation.
 */
const openHistories: Destroyable[] = [];

/** Track a history created by a harness for teardown. */
export const registerOpenHistory = (history: Destroyable): void => {
	openHistories.push(history);
};

/** Destroy every tracked history, most recent first. */
export const destroyOpenHistories = (): void => {
	while (openHistories.length > 0) {
		openHistories.pop()?.destroy();
	}
};
