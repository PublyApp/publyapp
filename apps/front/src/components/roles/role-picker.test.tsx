/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

import { RolePicker, type RolePickerProps } from './role-picker';
import type { RolePickerOption } from './role-picker-options';

const LABELS: TestLabelMap = {
	'search-roles': 'Search roles',
	'no-roles-available': 'No roles are available.',
	'role-picker-load-more': 'Load more',
	retry: 'Retry',
	'role-picker-remove': 'Remove {{name}}',
	'roles-selected-count': '{{count}} selected',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, params?: Record<string, unknown>) =>
			(LABELS[key] ?? key)
				.replace('{{name}}', String(params?.name))
				.replace('{{count}}', String(params?.count)),
	}),
}));

const editors: RolePickerOption = {
	id: 'role-1',
	label: 'Editors',
	description: 'Write posts',
};
const owner: RolePickerOption = {
	id: 'role-2',
	label: 'Owner',
	description: null,
	disabledReason: 'Only a member with full access can grant it',
};

const renderPicker = (props: Partial<RolePickerProps> = {}) => {
	const handlers = {
		onSelectedChange: vi.fn<RolePickerProps['onSelectedChange']>(),
		onSearchChange: vi.fn<RolePickerProps['onSearchChange']>(),
	};
	render(
		<RolePicker
			label="Roles"
			options={[editors, owner]}
			selected={[]}
			search=""
			status="ready"
			{...handlers}
			{...props}
		/>,
	);

	return handlers;
};

afterEach(cleanup);

const open = () => userEvent.setup().click(screen.getByRole('combobox'));

describe('RolePicker', () => {
	test('a pick is handed to the host', async () => {
		const { onSelectedChange } = renderPicker();

		await open();
		await userEvent
			.setup()
			.click(screen.getByTestId('role-picker-option-role-1'));

		expect(onSelectedChange).toHaveBeenCalledWith([editors]);
	});

	test('each selected role is a removable chip and the count is in the label', async () => {
		const { onSelectedChange } = renderPicker({ selected: [editors] });

		expect(screen.getByText('Editors')).toBeTruthy();
		expect(screen.getByText(/1 selected/)).toBeTruthy();
		await userEvent
			.setup()
			.click(screen.getByRole('button', { name: 'Remove Editors' }));

		expect(onSelectedChange).toHaveBeenCalledWith([]);
	});

	test('typing asks the host to search; nothing is filtered locally', async () => {
		const { onSearchChange } = renderPicker({ search: 'zzz' });

		await userEvent.setup().type(screen.getByRole('combobox'), 'p');

		expect(onSearchChange).toHaveBeenCalledWith('zzzp');
		// `zzz` matches no label, yet the host's options stay listed (server search).
		expect(screen.getByTestId('role-picker-option-role-1')).toBeTruthy();
	});

	test('a locked role is listed with its reason and cannot be picked', async () => {
		const { onSelectedChange } = renderPicker();

		await open();
		const option = screen.getByTestId('role-picker-option-role-2');

		expect(option.textContent).toContain(
			'Only a member with full access can grant it',
		);
		expect(option.getAttribute('aria-disabled')).toBe('true');
		await userEvent.setup().click(option);
		expect(onSelectedChange).not.toHaveBeenCalled();
	});

	test('« Load more » appears only when the host has another page', async () => {
		const onLoadMore = vi.fn<() => void>();
		const { unmount } = render(
			<RolePicker
				label="Roles"
				options={[editors]}
				selected={[]}
				onSelectedChange={vi.fn<RolePickerProps['onSelectedChange']>()}
				search=""
				onSearchChange={vi.fn<RolePickerProps['onSearchChange']>()}
				status="ready"
			/>,
		);
		await open();
		expect(screen.queryByText('Load more')).toBeNull();
		unmount();

		renderPicker({ options: [editors], onLoadMore });
		await open();
		await userEvent.setup().click(screen.getByText('Load more'));

		expect(onLoadMore).toHaveBeenCalledTimes(1);
	});

	test('says so when a search finds nothing, but not while loading', async () => {
		const { unmount } = render(
			<RolePicker
				label="Roles"
				options={[]}
				selected={[]}
				onSelectedChange={vi.fn<RolePickerProps['onSelectedChange']>()}
				search="x"
				onSearchChange={vi.fn<RolePickerProps['onSearchChange']>()}
				status="ready"
			/>,
		);
		await open();
		expect(screen.getByText(/No roles are available/)).toBeTruthy();
		unmount();

		renderPicker({ options: [], status: 'pending' });
		await open();
		expect(screen.queryByText('No roles are available.')).toBeNull();
	});

	test('shows the error under the field', () => {
		renderPicker({ error: 'Unable to load roles.' });

		expect(screen.getByText('Unable to load roles.')).toBeTruthy();
		expect(screen.getByRole('combobox').getAttribute('aria-invalid')).toBe(
			'true',
		);
	});

	test('a failed load shows the error with a retry and no empty list over it', async () => {
		const onRetry = vi.fn<() => void>();
		renderPicker({
			options: [],
			status: 'error',
			error: 'Unable to load roles.',
			onRetry,
		});

		await open();

		expect(screen.getByText('Unable to load roles.')).toBeTruthy();
		expect(screen.queryByRole('listbox')).toBeNull();
		expect(screen.queryByText(/No roles are available/)).toBeNull();
		await userEvent
			.setup()
			.click(screen.getByRole('button', { name: 'Retry' }));
		expect(onRetry).toHaveBeenCalledTimes(1);
	});

	test('the list opens inside the field, so a drawer body scrolls it', async () => {
		renderPicker();

		await open();

		expect(
			screen.getByTestId('role-picker').contains(screen.getByRole('listbox')),
		).toBe(true);
	});

	test('uses the shared menu highlight and the plain field background', async () => {
		renderPicker();
		await open();

		expect(screen.getByTestId('role-picker-option-role-1').className).toContain(
			'color-mix(in_oklch,var(--popover-surface),var(--foreground)_5%)',
		);
		expect(screen.getByRole('combobox').parentElement?.className).not.toContain(
			'bg-input',
		);
	});
});
