/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { act } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { afterEach, describe, expect, test } from 'vitest';

import { FieldSwitch } from './field-switch';
import { Form } from './form';

const SwitchHarness = () => {
	const methods = useForm({ defaultValues: { enabled: false } });

	return (
		<Form methods={methods} onSubmit={methods.handleSubmit(() => undefined)}>
			<FieldSwitch name="enabled" label="Enabled" />
			<button type="button" onClick={() => methods.setFocus('enabled')}>
				Focus enabled
			</button>
		</Form>
	);
};

describe('FieldSwitch', () => {
	afterEach(() => {
		cleanup();
	});

	// r4-shell-F6: FieldSwitch wired onCheckedChange/onBlur but never forwarded
	// field.ref/field.name to the underlying Switch, so RHF's setFocus() (used
	// to move focus to the first invalid field on submit) had no DOM node to
	// focus.
	test('forwards field.ref so RHF setFocus() actually moves focus to the switch', async () => {
		render(<SwitchHarness />);

		const toggle = screen.getByRole('switch');
		expect(document.activeElement).not.toBe(toggle);

		act(() => {
			screen.getByRole('button', { name: 'Focus enabled' }).click();
		});

		// RHF 7.85's setFocus() defers the actual .focus() to a setTimeout(0)
		// macrotask, so the focus lands after the act() above returns — flush
		// one macrotask before asserting (behaviour change vs 7.54, which
		// focused synchronously).
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 0));
		});

		expect(document.activeElement).toBe(toggle);
	});

	test('forwards field.name onto the switch (or its native form input)', () => {
		const { container } = render(<SwitchHarness />);

		const named = container.querySelector('[name="enabled"]');
		expect(named).not.toBeNull();
	});
});

describe('FieldSwitch: a lock and a wait are two things', () => {
	afterEach(() => {
		cleanup();
	});

	test('isDisabled disables the switch', () => {
		const Locked = () => {
			const methods = useForm({ defaultValues: { enabled: false } });
			return (
				<FormProvider {...methods}>
					<FieldSwitch name="enabled" label="Enabled" isDisabled />
				</FormProvider>
			);
		};
		render(<Locked />);

		expect(screen.getByRole('switch').matches(':disabled')).toBe(true);
	});

	test('a submit in flight makes it read-only, not disabled', async () => {
		let finish: () => void = () => undefined;
		const Harness = () => {
			const methods = useForm({ defaultValues: { enabled: false } });
			return (
				<FormProvider {...methods}>
					<form
						onSubmit={methods.handleSubmit(
							() =>
								new Promise<void>((resolve) => {
									finish = resolve;
								}),
						)}
					>
						<FieldSwitch name="enabled" label="Enabled" />
						<button type="submit">Save</button>
					</form>
				</FormProvider>
			);
		};
		render(<Harness />);
		const toggle = screen.getByRole('switch');
		expect(toggle.getAttribute('aria-readonly')).toBeNull();

		fireEvent.click(screen.getByText('Save'));

		await waitFor(() =>
			expect(toggle.getAttribute('aria-readonly')).toBe('true'),
		);
		expect(toggle.matches(':disabled')).toBe(false);
		await act(async () => {
			finish();
		});
	});
});
