/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	switchLocale: vi.fn(),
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

import { renderHook } from '@testing-library/react';

import { LanguageSwitchButton, useLanguageOptions } from './language-switch';

afterEach(() => {
	cleanup();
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

	test('falls back to English for an unsupported active language', () => {
		mocks.language = 'de';
		const { result } = renderHook(() => useLanguageOptions());

		expect(result.current.current).toBe('en');
	});
});

describe('LanguageSwitchButton', () => {
	test('renders an accessible trigger with the given test id prefix', () => {
		render(<LanguageSwitchButton testIdPrefix="x-language" />);

		const trigger = screen.getByTestId('x-language-button');
		expect(trigger.getAttribute('aria-label')).toBe('language');
	});

	test('choosing French calls the shared switch', async () => {
		render(<LanguageSwitchButton />);

		fireEvent.click(screen.getByTestId('language-switch-button'));
		fireEvent.click(await screen.findByTestId('language-switch-fr'));

		expect(mocks.switchLocale).toHaveBeenCalledExactlyOnceWith('fr');
	});
});
