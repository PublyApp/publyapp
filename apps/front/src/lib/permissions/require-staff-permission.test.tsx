/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	viewer:
		'full' as keyof typeof import('~/__tests__/support/staff-viewer').VIEWERS,
	isReady: true,
}));

vi.mock('./use-staff-rights', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => ({
			...actual.toStaffRights(VIEWERS[mocks.viewer]),
			isReady: mocks.isReady,
		}),
	};
});
vi.mock('~/components/error-views/View403', () => ({
	View403: () => <div data-testid="view-403">forbidden</div>,
}));

import { RequireStaffPermission } from './require-staff-permission';

describe('RequireStaffPermission', () => {
	afterEach(() => {
		cleanup();
		mocks.viewer = 'full';
		mocks.isReady = true;
	});

	test('shows the page to a viewer who holds the permission', () => {
		render(
			<RequireStaffPermission permission="staff.roles.create_for_staff">
				<p>form</p>
			</RequireStaffPermission>,
		);
		expect(screen.getByText('form')).toBeTruthy();
	});

	test('shows no access to a viewer who does not', () => {
		mocks.viewer = 'readOnly';
		render(
			<RequireStaffPermission permission="staff.roles.create_for_staff">
				<p>form</p>
			</RequireStaffPermission>,
		);
		expect(screen.getByTestId('view-403')).toBeTruthy();
		expect(screen.queryByText('form')).toBeNull();
	});

	test('stays open while the rights load', () => {
		mocks.viewer = 'readOnly';
		mocks.isReady = false;
		render(
			<RequireStaffPermission permission="staff.roles.create_for_staff">
				<p>form</p>
			</RequireStaffPermission>,
		);
		expect(screen.getByText('form')).toBeTruthy();
	});
});
