import { IconAlertCircle } from '@tabler/icons-react';
/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';

import { AppErrorView } from './AppErrorView';

afterEach(cleanup);

const TONE_CLASS = {
	neutral: 'status-closed',
	warning: 'status-pending',
	danger: 'status-breached',
} as const;

const pictogramOf = (testId: string) =>
	screen.getByTestId(testId).querySelector('[aria-hidden="true"]') as Element;

describe('AppErrorView', () => {
	test('defaults to embedded — a div, not a nested main landmark', () => {
		const { container } = render(
			<AppErrorView icon={IconAlertCircle} title="Not found" testId="error" />,
		);

		expect(container.querySelector('main')).toBeNull();
		expect(screen.getByTestId('error').tagName).toBe('DIV');
	});

	test('embedded={false} opts into the full-page main landmark', () => {
		const { container } = render(
			<AppErrorView
				icon={IconAlertCircle}
				title="Not found"
				testId="error"
				embedded={false}
			/>,
		);

		expect(container.querySelector('main')).not.toBeNull();
		expect(screen.getByTestId('error').tagName).toBe('MAIN');
	});

	test('announces page-scale error views assertively (owner decision #2291)', () => {
		render(
			<AppErrorView icon={IconAlertCircle} title="Not found" testId="error" />,
		);

		const alert = screen.getByRole('alert');
		expect(alert.getAttribute('aria-live')).toBe('assertive');
		expect(alert.textContent).toContain('Not found');
	});

	test.each([
		['404 — Not Found', 'neutral' as const],
		['401 — Unauthorized', 'warning' as const],
		['403 — Forbidden', 'warning' as const],
		['500 — Server Error', 'danger' as const],
	])(
		'derives the %s tone from its status code (the code itself is not rendered)',
		(code, tone) => {
			render(
				<AppErrorView
					icon={IconAlertCircle}
					title="Title"
					code={code}
					testId="error"
				/>,
			);

			expect(pictogramOf('error').innerHTML).toContain(TONE_CLASS[tone]);
		},
	);

	test('defaults an unknown error to the danger tone', () => {
		render(
			<AppErrorView icon={IconAlertCircle} title="Title" testId="error" />,
		);

		expect(pictogramOf('error').innerHTML).toContain(TONE_CLASS.danger);
	});
});
