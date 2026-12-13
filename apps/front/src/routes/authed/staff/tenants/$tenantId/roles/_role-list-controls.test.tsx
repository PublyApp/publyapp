/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

import { RoleViewToggle } from './_role-list-controls';
import type { StaffTenantRolesViewMode } from './_roles-search-params';

afterEach(cleanup);

describe('RoleViewToggle', () => {
	test('shows the current view pressed and reports a pick', () => {
		const onChange = vi.fn<(next: StaffTenantRolesViewMode) => void>();
		render(<RoleViewToggle view="cards" onChange={onChange} testId="roles" />);

		expect(
			screen
				.getByTestId('roles-view-toggle-cards')
				.getAttribute('aria-pressed'),
		).toBe('true');
		fireEvent.click(screen.getByTestId('roles-view-toggle-table'));
		expect(onChange).toHaveBeenCalledWith('table');
	});
});
