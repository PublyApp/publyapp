/** @vitest-environment jsdom */
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { SupportedLanguage } from '@org/shared-ts/lib/i18n/shared';

const mocks = vi.hoisted(() => ({
	switchLocale: vi.fn<(locale: SupportedLanguage) => void>(),
	isSwitching: false,
	language: 'en' as string,
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => key,
		i18n: { resolvedLanguage: mocks.language },
	}),
}));

vi.mock('~/lib/hooks/use-switch-locale', () => ({
	useSwitchLocale: () => ({
		switchLocale: mocks.switchLocale,
		isSwitching: mocks.isSwitching,
	}),
}));

import { useLanguageOptions } from './use-language-options';

afterEach(() => {
	vi.clearAllMocks();
	mocks.isSwitching = false;
	mocks.language = 'en';
});

describe('useLanguageOptions', () => {
	test('lists both languages in their own tongue', () => {
		const { result } = renderHook(() => useLanguageOptions());

		expect(result.current.options).toEqual([
			{ locale: 'en', label: 'English' },
			{ locale: 'fr', label: 'Français' },
		]);
		expect(result.current.current).toBe('en');
	});

	test('select switches to another supported language only', () => {
		const { result } = renderHook(() => useLanguageOptions());

		result.current.select('en');
		result.current.select('de');
		expect(mocks.switchLocale).not.toHaveBeenCalled();

		result.current.select('fr');
		expect(mocks.switchLocale).toHaveBeenCalledExactlyOnceWith('fr');
	});

	test('select is a no-op while a switch is in flight', () => {
		mocks.isSwitching = true;
		const { result } = renderHook(() => useLanguageOptions());

		result.current.select('fr');

		expect(mocks.switchLocale).not.toHaveBeenCalled();
	});

	test('falls back to the shared fallback language for an unsupported active language', () => {
		mocks.language = 'de';
		const { result } = renderHook(() => useLanguageOptions());

		expect(result.current.current).toBe('en');
	});
});
