import { vi } from 'vitest';

/** The window is `width` px wide: only the `min-width` queries it satisfies match. Undo with `vi.unstubAllGlobals()`. */
export const stubWindowWidth = (width: number) =>
	vi.stubGlobal('matchMedia', (query: string) => {
		const min = /min-width:\s*(\d+)(px|rem)/.exec(query);
		const px = min ? Number(min[1]) * (min[2] === 'rem' ? 16 : 1) : undefined;
		return {
			matches: px === undefined ? false : width >= px,
			media: query,
			addEventListener: () => undefined,
			removeEventListener: () => undefined,
		};
	});
