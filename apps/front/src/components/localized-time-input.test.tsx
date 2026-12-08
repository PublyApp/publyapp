/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { LocalizedTimeInput } from './localized-time-input';

afterEach(cleanup);

const renderInput = (locale: string, onInvalid = vi.fn<() => void>()) =>
	render(
		<LocalizedTimeInput
			locale={locale}
			value="22:30"
			ariaLabel="Time"
			errorMessage="Invalid time"
			testId="time"
			onChange={vi.fn<(value: string | undefined) => void>()}
			onInvalid={onInvalid}
		/>,
	);

describe('LocalizedTimeInput (#2410)', () => {
	test('shows 24 h in French and 12 h in English', () => {
		renderInput('fr');
		expect((screen.getByTestId('time') as HTMLInputElement).value).toBe(
			'22:30',
		);
		cleanup();
		renderInput('en');
		expect((screen.getByTestId('time') as HTMLInputElement).value).toBe(
			'10:30 PM',
		);
	});

	test('an invalid entry shows its message and calls onInvalid', () => {
		const onInvalid = vi.fn<() => void>();
		renderInput('fr', onInvalid);
		const field = screen.getByTestId('time');
		fireEvent.change(field, { target: { value: '25:99' } });
		fireEvent.blur(field);
		expect(onInvalid).toHaveBeenCalledTimes(1);
		expect(screen.getByRole('alert').textContent).toContain('Invalid time');
	});

	test('the keypad is decided by the language, not by the caller', () => {
		render(
			<LocalizedTimeInput
				locale="en"
				value={undefined}
				ariaLabel="Time"
				errorMessage="Invalid time"
				testId="time-en"
				// @ts-expect-error inputMode is not a prop of the time field
				inputMode="numeric"
				onChange={vi.fn<(value: string | undefined) => void>()}
			/>,
		);
		expect(screen.getByTestId('time-en').getAttribute('inputmode')).toBe(
			'text',
		);
	});

	test('`invalid` needs `hideError` and its `errorId`', () => {
		render(
			// @ts-expect-error `invalid` is only valid together with hideError + errorId
			<LocalizedTimeInput
				locale="fr"
				value={undefined}
				ariaLabel="Time"
				errorMessage="Invalid time"
				testId="time-invalid"
				invalid
				onChange={vi.fn<(value: string | undefined) => void>()}
			/>,
		);
		expect(screen.getByTestId('time-invalid')).toBeTruthy();
	});
});
