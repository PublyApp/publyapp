/** A drawer that closes forgets what was typed in it. */
export const resetOnClose =
	(reset: () => void, onOpenChange: (isOpen: boolean) => void) =>
	(next: boolean) => {
		if (!next) {
			reset();
		}
		onOpenChange(next);
	};
