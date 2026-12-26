/** @vitest-environment jsdom */
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { useShallow } from 'zustand/shallow';

import {
	resetCookieConsentStoreForTests,
	useCookieConsentStore,
} from './cookie-consent-store';
import { useUiStore } from './ui-store';

beforeEach(() => {
	useUiStore.setState({ colorScheme: 'light' });
	resetCookieConsentStoreForTests();
});

afterEach(cleanup);

/**
 * Selector-stability contract pinned during the zustand 4→5 migration
 * (#1378).
 *
 * v5 selectors are compared with `Object.is` and their output must be a
 * STABLE reference across calls while the underlying state is unchanged
 * (React's `useSyncExternalStore` snapshot contract). A selector that
 * creates a fresh object/array per call is a render-loop hazard under v5:
 * it must go through `useShallow` (or return a stored reference directly).
 * These tests keep that idiom executable instead of tribal knowledge.
 */
describe('zustand selector stability', () => {
	test('an object-returning selector does not re-render while its output is unchanged', () => {
		const onRender = vi.fn<() => void>();

		const SchemeProbe = () => {
			onRender();
			// `useShallow` is REQUIRED here under v5: the selector builds a
			// fresh object per call, and the default equality became
			// `Object.is` (migration guide: "Requiring stable selector
			// outputs" — without a stable reference this exact component
			// hits "Maximum update depth exceeded").
			const { isDark } = useUiStore(
				useShallow((state) => ({
					isDark: state.colorScheme === 'dark',
				})),
			);
			return <div data-testid="scheme-probe">{String(isDark)}</div>;
		};

		render(<SchemeProbe />);
		expect(onRender).toHaveBeenCalledTimes(1);

		// The state is written again with the same scheme: the probe's output
		// is shallow-equal, so it must not re-render.
		act(() => {
			useUiStore.setState({ colorScheme: 'light' });
		});
		expect(onRender).toHaveBeenCalledTimes(1);

		act(() => {
			useUiStore.setState({ colorScheme: 'dark' });
		});
		expect(onRender).toHaveBeenCalledTimes(2);
		expect(useUiStore.getState().colorScheme).toBe('dark');
	});

	test('a stored-reference object selector does not re-render on unrelated state changes', () => {
		const onRender = vi.fn<() => void>();

		const ConsentProbe = () => {
			onRender();
			// Property access on the state object: the returned reference is
			// stable until an action replaces `consent` via `set()`.
			const consent = useCookieConsentStore((state) => state.consent);
			return (
				<div data-testid="consent-probe">{String(consent.functional)}</div>
			);
		};

		render(<ConsentProbe />);
		expect(onRender).toHaveBeenCalledTimes(1);

		act(() => {
			useCookieConsentStore.setState({ isHydrated: true });
		});
		expect(onRender).toHaveBeenCalledTimes(1);

		act(() => {
			useCookieConsentStore.getState().acceptAll();
		});
		expect(onRender).toHaveBeenCalledTimes(2);
		expect(useCookieConsentStore.getState().hasDecision).toBe(true);
	});
});
