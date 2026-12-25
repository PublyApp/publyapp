/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { FIELD_SURFACE } from '~/components/ui/field-surface';
import type { TestLabelMap } from '~/lib/testing/test-label-map';
import { SEARCH_MAX_LENGTH } from '~/lib/url-state/table-search-params';

import { RolePicker, type RolePickerProps } from './role-picker';
import type { RolePickerOption } from './role-picker-options';

const LABELS: TestLabelMap = {
	'search-roles': 'Search roles',
	'no-roles-available': 'No roles are available.',
	'role-picker-load-more': 'Load more',
	retry: 'Retry',
	'no-roles-match': 'No role matches your search.',
	default: 'Default',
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
	test('a long role name truncates in its chip with the full name in the title, and a role line stops at two lines', async () => {
		renderPicker({
			selected: [{ ...editors, label: 'A very long role name' }],
		});

		const label = screen.getByTitle('A very long role name');
		expect(label.className).toContain('truncate');
		expect(label.parentElement?.className).toContain('max-w-full');
		await open();
		expect(screen.getByText(owner.disabledReason ?? '').className).toContain(
			'line-clamp-2',
		);
	});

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

	test('the search box stops at the API limit', () => {
		renderPicker({});

		expect(screen.getByRole('combobox').getAttribute('maxlength')).toBe(
			String(SEARCH_MAX_LENGTH),
		);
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
		expect(screen.getByText(/No role matches your search/)).toBeTruthy();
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

	test('uses the shared menu highlight and the shared field look', async () => {
		renderPicker();
		await open();

		expect(screen.getByTestId('role-picker-option-role-1').className).toContain(
			'color-mix(in_oklch,var(--popover-surface),var(--foreground)_5%)',
		);
		const field = new Set(
			screen.getByRole('combobox').parentElement?.className.split(/\s+/),
		);
		for (const token of FIELD_SURFACE.split(' ')) {
			expect(field).toContain(token);
		}
	});

	test('Enter in the search box never submits the surrounding form', async () => {
		const onSubmit = vi.fn<() => void>();
		render(
			<form
				onSubmit={(event) => {
					event.preventDefault();
					onSubmit();
				}}
			>
				<RolePicker
					label="Roles"
					options={[editors]}
					selected={[]}
					search="Edit"
					status="ready"
					onSelectedChange={vi.fn<RolePickerProps['onSelectedChange']>()}
					onSearchChange={vi.fn<RolePickerProps['onSearchChange']>()}
				/>
				<button type="submit">Send</button>
			</form>,
		);
		const user = userEvent.setup();

		await user.click(screen.getByRole('combobox'));
		await user.keyboard('{Enter}');
		await user.keyboard('{Enter}');

		expect(onSubmit).not.toHaveBeenCalled();
	});

	test('Escape never erases the chosen roles and still reaches the host', async () => {
		const onEscape = vi.fn<() => void>();
		const onSelectedChange = vi.fn<RolePickerProps['onSelectedChange']>();
		render(
			<div
				onKeyDown={(event) => {
					if (event.key === 'Escape') {
						onEscape();
					}
				}}
			>
				<RolePicker
					label="Roles"
					options={[editors]}
					selected={[editors]}
					search=""
					status="ready"
					onSearchChange={vi.fn<RolePickerProps['onSearchChange']>()}
					onSelectedChange={onSelectedChange}
				/>
			</div>,
		);
		const user = userEvent.setup();

		await user.click(screen.getByRole('combobox'));
		await user.keyboard('{Escape}');
		await user.keyboard('{Escape}');

		expect(onSelectedChange).not.toHaveBeenCalledWith([]);
		expect(onEscape).toHaveBeenCalled();
	});

	test('a failed « Load more » keeps the options and shows the error with Retry inside the list', async () => {
		const onRetry = vi.fn<() => void>();
		renderPicker({ status: 'error', error: 'Unable to load', onRetry });

		await open();

		const popup = screen.getByRole('listbox').parentElement as HTMLElement;
		expect(popup.textContent).toContain('Editors');
		expect(popup.textContent).toContain('Unable to load');
		await userEvent
			.setup()
			.click(within(popup).getByRole('button', { name: 'Retry' }));
		expect(onRetry).toHaveBeenCalledTimes(1);
	});

	test('an empty search says that no role matches it', async () => {
		renderPicker({ options: [], search: 'zzz' });

		await open();

		expect(screen.getByText(/No role matches your search/)).toBeTruthy();
	});

	test('the default role carries its badge', async () => {
		renderPicker({ options: [{ ...editors, isDefault: true }] });

		await open();

		expect(
			within(screen.getByTestId('role-picker-option-role-1')).getByText(
				'Default',
			),
		).toBeTruthy();
	});

	test('a hint sits under the field until an error replaces it', () => {
		const { unmount } = render(
			<RolePicker
				label="Roles"
				options={[]}
				selected={[]}
				onSelectedChange={vi.fn<RolePickerProps['onSelectedChange']>()}
				search=""
				onSearchChange={vi.fn<RolePickerProps['onSearchChange']>()}
				status="ready"
				hint="At least one role is required."
			/>,
		);
		expect(screen.getByText('At least one role is required.')).toBeTruthy();
		unmount();
		render(
			<RolePicker
				label="Roles"
				options={[]}
				selected={[]}
				onSelectedChange={vi.fn<RolePickerProps['onSelectedChange']>()}
				search=""
				onSearchChange={vi.fn<RolePickerProps['onSearchChange']>()}
				status="ready"
				hint="At least one role is required."
				error="Pick a role"
			/>,
		);
		expect(screen.queryByText('At least one role is required.')).toBeNull();
	});

	describe('Enter while the typed text is still being searched', () => {
		const StatefulPicker = ({ selected }: { selected: RolePickerOption[] }) => {
			const [search, setSearch] = useState('');

			return (
				<RolePicker
					label="Roles"
					options={[editors, owner]}
					selected={selected}
					onSelectedChange={onSelectedChange}
					search={search}
					onSearchChange={setSearch}
					status="pending"
				/>
			);
		};
		const onSelectedChange = vi.fn<RolePickerProps['onSelectedChange']>();
		beforeEach(() => onSelectedChange.mockReset());

		test('picks nothing from the old list', async () => {
			render(<StatefulPicker selected={[]} />);
			const user = userEvent.setup();

			await user.click(screen.getByRole('combobox'));
			await user.keyboard('com{Enter}');

			expect(onSelectedChange).not.toHaveBeenCalled();
		});

		test('removes nothing when the old first role is already chosen', async () => {
			render(<StatefulPicker selected={[editors]} />);
			const user = userEvent.setup();

			await user.click(screen.getByRole('combobox'));
			await user.keyboard('com{Enter}');

			expect(onSelectedChange).not.toHaveBeenCalled();
		});
	});

	test('« Load more » stays in the list only while the next page loads, not during a search', async () => {
		const { unmount } = render(
			<RolePicker
				label="Roles"
				options={[editors]}
				selected={[]}
				onSelectedChange={vi.fn<RolePickerProps['onSelectedChange']>()}
				search=""
				onSearchChange={vi.fn<RolePickerProps['onSearchChange']>()}
				status="more"
			/>,
		);
		await open();
		expect(
			screen
				.getByRole('button', { name: 'Load more' })
				.getAttribute('aria-disabled'),
		).toBe('true');
		unmount();

		renderPicker({ status: 'pending' });
		await open();
		expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
	});

	test('the error and Retry take the place of « Load more » and are scrolled into view', async () => {
		const scrollIntoView = vi.fn<() => void>();
		Element.prototype.scrollIntoView = scrollIntoView;
		renderPicker({
			status: 'error',
			error: 'Unable to load',
			onRetry: vi.fn<() => void>(),
		});

		await open();

		const retry = screen.getByRole('button', { name: 'Retry' });
		const list = screen.getByRole('listbox');
		expect(
			list.compareDocumentPosition(retry) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(scrollIntoView).toHaveBeenCalled();
	});

	test('a re-render while the error shows does not scroll the list down again', async () => {
		const scrollIntoView = vi.fn<() => void>();
		Element.prototype.scrollIntoView = scrollIntoView;
		const props: Omit<RolePickerProps, 'selected'> = {
			label: 'Roles',
			options: [editors],
			search: '',
			status: 'error',
			error: 'Unable to load',
			onRetry: vi.fn<() => void>(),
			onSelectedChange: vi.fn<RolePickerProps['onSelectedChange']>(),
			onSearchChange: vi.fn<RolePickerProps['onSearchChange']>(),
		};
		const view = render(<RolePicker {...props} selected={[]} />);
		await open();
		expect(scrollIntoView).toHaveBeenCalledTimes(1);

		view.rerender(<RolePicker {...props} selected={[editors]} />);
		view.rerender(<RolePicker {...props} selected={[]} />);

		expect(scrollIntoView).toHaveBeenCalledTimes(1);
	});
});
