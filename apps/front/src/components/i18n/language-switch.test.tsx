/** @vitest-environment jsdom */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { SupportedLanguage } from '@org/shared-ts/lib/i18n/shared';

const mocks = vi.hoisted(() => ({
	switchLocale: vi.fn<(locale: SupportedLanguage) => void>(),
	isSwitching: false,
	language: 'en' as string,
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => (key === 'close' ? 'Fermer' : key),
		i18n: { resolvedLanguage: mocks.language },
	}),
}));

vi.mock('~/lib/hooks/use-switch-locale', () => ({
	useSwitchLocale: () => ({
		switchLocale: mocks.switchLocale,
		isSwitching: mocks.isSwitching,
	}),
}));

import { stubWindowWidth } from '~/test-helpers/stub-window-width';

import { LanguageSwitchButton } from './language-switch';

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
	mocks.isSwitching = false;
	mocks.language = 'en';
});

describe('LanguageSwitchButton', () => {
	test('renders an accessible trigger with the given test id prefix', () => {
		render(<LanguageSwitchButton testIdPrefix="x-language" />);

		const trigger = screen.getAllByTestId('x-language-button')[0]!;
		expect(trigger.getAttribute('aria-label')).toBe('language');
	});

	test('choosing French calls the shared switch', async () => {
		render(<LanguageSwitchButton />);

		fireEvent.click(screen.getAllByTestId('language-switch-button')[0]!);
		fireEvent.click(await screen.findByTestId('language-switch-fr'));

		expect(mocks.switchLocale).toHaveBeenCalledExactlyOnceWith('fr');
	});

	test('closes the menu after a choice', async () => {
		render(<LanguageSwitchButton />);

		fireEvent.click(screen.getAllByTestId('language-switch-button')[0]!);
		fireEvent.click(await screen.findByTestId('language-switch-fr'));

		await waitFor(() =>
			expect(screen.queryByTestId('language-switch-fr')).toBeNull(),
		);
		expect(
			screen
				.getAllByTestId('language-switch-button')[0]!
				.getAttribute('aria-expanded'),
		).toBe('false');
	});

	test('on a phone the sheet has a title, the languages and a translated close button', async () => {
		// The press reads the width of the window: a phone opens the sheet.
		stubWindowWidth(390);
		render(<LanguageSwitchButton />);

		fireEvent.click(screen.getByTestId('language-switch-button'));

		const sheet = await screen.findByRole('dialog');
		expect(
			within(sheet).getByRole('heading', { name: 'language' }),
		).toBeTruthy();
		expect(within(sheet).getByTestId('language-switch-en')).toBeTruthy();
		expect(within(sheet).getByTestId('language-switch-fr')).toBeTruthy();
		expect(within(sheet).getByRole('button', { name: 'Fermer' })).toBeTruthy();
		expect(within(sheet).queryByRole('button', { name: 'Close' })).toBeNull();
	});
});
