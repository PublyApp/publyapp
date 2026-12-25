/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, test, vi } from 'vitest';

import { focusEmailUnlessTouch } from './_focus-email-unless-touch';

describe('focusEmailUnlessTouch', () => {
	const stubPointer = (isCoarse: boolean) =>
		vi.stubGlobal('matchMedia', (query: string) => ({
			matches: isCoarse && query === '(pointer: coarse)',
		}));
	afterEach(() => {
		vi.unstubAllGlobals();
		document.body.innerHTML = '';
	});

	test('a mouse opens on the e-mail field', () => {
		document.body.innerHTML =
			'<div data-testid="invite-member-drawer"><input type="email" /></div>';
		stubPointer(false);

		expect(focusEmailUnlessTouch()).toBe(document.querySelector('input'));
	});

	test('a touch screen keeps the default focus', () => {
		stubPointer(true);

		expect(focusEmailUnlessTouch()).toBe(true);
	});
});
