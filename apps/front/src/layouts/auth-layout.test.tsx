/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => key,
		i18n: { resolvedLanguage: 'en' },
	}),
}));

vi.mock('~/lib/hooks/use-switch-locale', () => ({
	useSwitchLocale: () => ({ switchLocale: vi.fn(), isSwitching: false }),
}));

import { AuthLayout } from './auth-layout';

describe('AuthLayout', () => {
	afterEach(cleanup);

	test('shows the language switch so a visitor can leave the default language', () => {
		render(<AuthLayout>content</AuthLayout>);

		expect(screen.getByTestId('auth-layout-language-button')).toBeTruthy();
	});
});
