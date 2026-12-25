/** @vitest-environment jsdom */
import { render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { ExpiryCell } from './_overview-tenant-rows';

const t = (key: string, options?: Record<string, unknown>): string =>
	`${key}:${JSON.stringify(options?.count ?? null)}`;

const originalTimeZone = process.env.TZ;

afterEach(() => {
	vi.useRealTimers();
	if (originalTimeZone === undefined) {
		delete process.env.TZ;
	} else {
		process.env.TZ = originalTimeZone;
	}
});

describe('ExpiryCell', () => {
	test('counts from the clock read at mount, not from each render', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-10-20T12:00:00Z'));
		const expiresAt = new Date('2026-10-20T17:00:00Z');
		const { container, rerender } = render(
			<ExpiryCell expiresAt={expiresAt} locale="en" t={t} />,
		);
		expect(container.textContent).toContain('dashboard-expires-in-hours:5');

		vi.setSystemTime(new Date('2026-10-20T16:30:00Z'));
		rerender(<ExpiryCell expiresAt={expiresAt} locale="en" t={t} />);

		expect(container.textContent).toContain('dashboard-expires-in-hours:5');
	});

	test('prints the expiry day of the viewer, not the UTC day', () => {
		process.env.TZ = 'Indian/Antananarivo';
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-01-08T12:00:00Z'));
		// 01:00 on 11 January at UTC+3.
		const { container } = render(
			<ExpiryCell
				expiresAt={new Date('2026-01-10T22:00:00Z')}
				locale="en"
				t={t}
			/>,
		);

		expect(container.textContent).toContain('2026-01-11');
	});

	test('an expiry already behind the mount clock reads as expired', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-10-20T12:00:00Z'));
		const { container } = render(
			<ExpiryCell
				expiresAt={new Date('2026-10-20T11:00:00Z')}
				locale="en"
				t={t}
			/>,
		);
		expect(container.textContent).toContain('dashboard-expired');
	});
});
