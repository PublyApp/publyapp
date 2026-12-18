import { describe, expect, test } from 'vitest';

import { contrastRatio } from './contrast-test-support';
import { resolveThemeToken } from './theme-token-test-support';

// #2881: the solid confirm button (white on red) must stay readable in both themes.
describe('solid destructive confirm contrast', () => {
	test.each(['light', 'dark'] as const)(
		'%s theme is at least 4.5:1',
		(theme) => {
			const ratio = contrastRatio(
				resolveThemeToken('--publy-destructive-solid-foreground', theme),
				resolveThemeToken('--publy-destructive-solid', theme),
			);
			expect(ratio).toBeGreaterThanOrEqual(4.5);
		},
	);
});
