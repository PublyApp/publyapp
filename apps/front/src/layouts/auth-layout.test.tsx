/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { SupportedLanguage } from '@org/shared-ts/lib/i18n/shared';

const languageMocks = vi.hoisted(() => ({
	switchLocale: vi.fn<(locale: SupportedLanguage) => void>(),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => key,
		i18n: { resolvedLanguage: 'en' },
	}),
}));

vi.mock('~/lib/hooks/use-switch-locale', () => ({
	useSwitchLocale: () => ({
		switchLocale: languageMocks.switchLocale,
		isSwitching: false,
	}),
}));

import { AuthLayout } from './auth-layout';

describe('AuthLayout', () => {
	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
	});

	test('shows the language switch without switching on mount', () => {
		render(<AuthLayout>content</AuthLayout>);

		expect(
			screen.getAllByTestId('auth-layout-language-button')[0]!,
		).toBeTruthy();
		expect(languageMocks.switchLocale).not.toHaveBeenCalled();
	});

	test('the switch flips the page to French', async () => {
		render(<AuthLayout>content</AuthLayout>);

		fireEvent.click(screen.getAllByTestId('auth-layout-language-button')[0]!);
		fireEvent.click(await screen.findByTestId('auth-layout-language-fr'));

		expect(languageMocks.switchLocale).toHaveBeenCalledExactlyOnceWith('fr');
	});
});
