/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from '@testing-library/react';
import { createElement, type ChangeEvent, useState } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => {
			const labels: TestLabelMap = {
				'filter-permissions': 'Filter permissions…',
				'clear-permissions-filter': 'Clear permission filter',
				'expand-all': 'Expand all',
				'collapse-all': 'Collapse all',
				'clear-all': 'Clear all',
				'permissions-selected-total': '{{selected}} of {{total}} selected',
				'toggle-all-module-permissions': 'Toggle all {{module}} permissions',
				'permissions-group-found': '{{count}} found',
				'toggle-shown-module-permissions':
					'Select all in {{module}}: {{count}} found',
				'permission-changed-indicator': 'changed',
				'no-matching-permissions': 'No matching permissions.',
			};
			let text = labels[key.includes(':') ? key.split(':')[1] : key] ?? key;
			for (const [optionKey, value] of Object.entries(options ?? {})) {
				text = text.replaceAll(`{{${optionKey}}}`, String(value));
			}
			return text;
		},
	}),
}));

vi.mock('~/components/ui/search-input', () => ({
	SearchInput: ({
		value,
		onValueChange,
		clearLabel: _clearLabel,
		...props
	}: {
		value: string;
		onValueChange: (value: string) => void;
		clearLabel?: string;
	}) =>
		createElement('input', {
			value,
			onChange: (event: ChangeEvent<HTMLInputElement>) =>
				onValueChange(event.target.value),
			...props,
		}),
}));

vi.mock('@radandevist/radan-ui/checkbox', () => ({
	Checkbox: ({
		checked,
		indeterminate,
		onCheckedChange,
		...props
	}: {
		checked?: boolean;
		indeterminate?: boolean;
		onCheckedChange?: (checked: boolean) => void;
	}) =>
		createElement('input', {
			type: 'checkbox',
			checked: Boolean(checked),
			'data-indeterminate': indeterminate ? 'true' : undefined,
			onChange: (event: ChangeEvent<HTMLInputElement>) =>
				onCheckedChange?.(event.target.checked),
			...props,
		}),
}));

import { buildStaffTenantPermissionCatalogGroups } from '~/lib/query/staff-tenant-roles';

import { EditablePermissionMatrix } from './editable-permission-matrix';

const GROUPS = [
	{
		moduleKey: 'posts',
		moduleLabel: 'Posts',
		options: [
			{ key: 'posts.view', label: 'View posts', description: null },
			{ key: 'posts.create', label: 'Create posts', description: null },
		],
	},
	{
		moduleKey: 'channels',
		moduleLabel: 'Channels',
		options: [
			{ key: 'channels.view', label: 'View channels', description: null },
		],
	},
];

const ControlledMatrix = ({
	initial = ['posts.view'],
}: {
	initial?: string[];
}) => {
	const [value, setValue] = useState(initial);
	return (
		<EditablePermissionMatrix
			groups={GROUPS}
			value={value}
			baselineValue={['posts.view']}
			onChange={setValue}
		/>
	);
};

const search = (text: string) =>
	fireEvent.change(screen.getByTestId('permissions-filter'), {
		target: { value: text },
	});

const rowBox = (key: string) =>
	within(screen.getByTestId(`permission-row-${key}`)).getByRole(
		'checkbox',
	) as HTMLInputElement;

const total = () =>
	screen.getByTestId('permissions-selected-total').textContent;

const postsBox = (name: string) =>
	within(screen.getByTestId('permission-module-posts')).getByRole('checkbox', {
		name,
	}) as HTMLInputElement;

describe('EditablePermissionMatrix', () => {
	afterEach(() => {
		cleanup();
	});

	test('derives totals from the catalog and controls module and clear-all selection', () => {
		render(<ControlledMatrix />);

		expect(screen.getByTestId('permissions-selected-total').textContent).toBe(
			'1 of 3 selected',
		);
		const postsModule = screen.getByTestId('permission-module-posts');
		const postsToggle = within(postsModule).getByRole('checkbox', {
			name: 'Toggle all Posts permissions',
		});
		expect(postsToggle.getAttribute('data-indeterminate')).toBe('true');

		fireEvent.click(postsToggle);
		expect(screen.getByTestId('permissions-selected-total').textContent).toBe(
			'2 of 3 selected',
		);
		fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
		expect(screen.getByTestId('permissions-selected-total').textContent).toBe(
			'0 of 3 selected',
		);
	});

	test('shows an explicit empty state when the filter excludes every permission', () => {
		render(<ControlledMatrix />);

		fireEvent.change(screen.getByTestId('permissions-filter'), {
			target: { value: 'does not exist' },
		});

		expect(screen.getByText('No matching permissions.')).toBeTruthy();
		expect(screen.queryByTestId('permission-module-posts')).toBeNull();
		expect(screen.queryByTestId('permission-module-channels')).toBeNull();
	});

	test('Enter in the filter never submits the form around the matrix', () => {
		render(
			<form>
				<ControlledMatrix />
			</form>,
		);
		const filter = screen.getByTestId('permissions-filter');

		// `fireEvent` answers false when the default action was prevented; the
		// default action of Enter here is the implicit form submission.
		expect(fireEvent.keyDown(filter, { key: 'Enter' })).toBe(false);
		expect(fireEvent.keyDown(filter, { key: 'v' })).toBe(true);
	});

	describe('during a search the group box acts on the shown rows only', () => {
		test('ticking adds the shown rows and keeps the hidden ones as they are', () => {
			render(<ControlledMatrix />);
			search('create');

			fireEvent.click(postsBox('Select all in Posts: 1 found'));

			expect(total()).toBe('2 of 3 selected');
			expect(rowBox('posts.create').checked).toBe(true);
			search('');
			expect(rowBox('posts.view').checked).toBe(true);
			expect(rowBox('posts.create').checked).toBe(true);
		});

		test('ticking leaves a hidden unticked row unticked', () => {
			render(<ControlledMatrix initial={[]} />);
			search('create');

			fireEvent.click(postsBox('Select all in Posts: 1 found'));

			search('');
			expect(rowBox('posts.view').checked).toBe(false);
			expect(rowBox('posts.create').checked).toBe(true);
		});

		test('unticking removes the shown rows and keeps the hidden ones', () => {
			render(<ControlledMatrix initial={['posts.view', 'posts.create']} />);
			search('create');
			expect(postsBox('Select all in Posts: 1 found').checked).toBe(true);

			fireEvent.click(postsBox('Select all in Posts: 1 found'));

			expect(total()).toBe('1 of 3 selected');
			search('');
			expect(rowBox('posts.view').checked).toBe(true);
			expect(rowBox('posts.create').checked).toBe(false);
		});

		test('the box shows checked, half or empty for the shown rows', () => {
			render(<ControlledMatrix />);

			// Both rows shown, one ticked: half.
			search('posts');
			let box = postsBox('Select all in Posts: 2 found');
			expect(box.checked).toBe(false);
			expect(box.getAttribute('data-indeterminate')).toBe('true');

			// Only the ticked row shown: checked although the group is half ticked.
			search('view posts');
			box = postsBox('Select all in Posts: 1 found');
			expect(box.checked).toBe(true);
			expect(box.getAttribute('data-indeterminate')).toBeNull();

			// Only the unticked row shown: empty although the group is half ticked.
			search('create');
			box = postsBox('Select all in Posts: 1 found');
			expect(box.checked).toBe(false);
			expect(box.getAttribute('data-indeterminate')).toBeNull();
		});

		test('the accessible name counts the shown rows', () => {
			render(<ControlledMatrix />);
			search('posts');

			expect(postsBox('Select all in Posts: 2 found')).toBeTruthy();
			expect(
				within(screen.getByTestId('permission-module-posts')).queryByRole(
					'checkbox',
					{ name: 'Toggle all Posts permissions' },
				),
			).toBeNull();
		});

		test('the counters keep counting the whole group and the whole matrix', () => {
			render(<ControlledMatrix />);
			search('create');
			const group = screen.getByTestId('permission-module-posts');
			expect(group.textContent).toContain('1 / 2 · 1 found');

			fireEvent.click(postsBox('Select all in Posts: 1 found'));

			expect(group.textContent).toContain('2 / 2 · 1 found');
			expect(total()).toBe('2 of 3 selected');
		});

		test('a collapsed group still acts on its matching rows', () => {
			render(<ControlledMatrix />);
			search('create');
			fireEvent.click(screen.getByRole('button', { name: 'Posts' }));
			expect(screen.queryByTestId('permission-row-posts.create')).toBeNull();

			fireEvent.click(postsBox('Select all in Posts: 1 found'));

			expect(total()).toBe('2 of 3 selected');
			expect(
				screen.getByTestId('permission-module-posts').textContent,
			).toContain('2 / 2 · 1 found');
		});

		test('Clear all still clears every permission', () => {
			render(<ControlledMatrix initial={['posts.view', 'channels.view']} />);
			search('create');

			fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));

			expect(total()).toBe('0 of 3 selected');
		});
	});

	test('without a search the group box acts on the whole group, collapsed or not', () => {
		render(<ControlledMatrix initial={[]} />);
		fireEvent.click(screen.getByRole('button', { name: 'Posts' }));

		fireEvent.click(postsBox('Toggle all Posts permissions'));

		expect(total()).toBe('2 of 3 selected');
		search('');
		expect(
			screen.getByTestId('permission-module-posts').textContent,
		).not.toContain('found');
	});

	test('a permission the viewer may not give stays listed, not choosable, unless already on', () => {
		const groups = [
			{
				moduleKey: 'posts',
				moduleLabel: 'Posts',
				options: [
					{ key: 'posts.view', label: 'View posts', description: null },
					{
						key: 'posts.create',
						label: 'Create posts',
						description: null,
						isUnavailable: true,
					},
					{
						key: 'posts.delete',
						label: 'Delete posts',
						description: null,
						isUnavailable: true,
					},
				],
			},
		];
		const Matrix = () => {
			const [value, setValue] = useState(['posts.delete']);
			return (
				<EditablePermissionMatrix
					groups={groups}
					value={value}
					baselineValue={['posts.delete']}
					onChange={setValue}
				/>
			);
		};
		render(<Matrix />);

		expect(rowBox('posts.create').disabled).toBe(true);
		expect(rowBox('posts.delete').disabled).toBe(false);
		expect(rowBox('posts.view').disabled).toBe(false);
		fireEvent.click(
			within(screen.getByTestId('permission-module-posts')).getByRole(
				'checkbox',
				{ name: 'Toggle all Posts permissions' },
			),
		);
		expect(rowBox('posts.create').checked).toBe(false);
		expect(rowBox('posts.view').checked).toBe(true);
	});

	test('an organisation catalog gives no answer, so nothing is locked: tick, untick, tick again', () => {
		// The shape the organisation catalog really answers: no `mayGive` at all.
		const organisationCatalog = {
			posts: {
				view: { key: 'posts.view', name: 'View posts', description: '' },
				create: { key: 'posts.create', name: 'Create posts', description: '' },
			},
		};
		const Matrix = () => {
			const [value, setValue] = useState<string[]>([]);
			return (
				<EditablePermissionMatrix
					groups={buildStaffTenantPermissionCatalogGroups(organisationCatalog)}
					value={value}
					baselineValue={[]}
					onChange={setValue}
				/>
			);
		};
		render(<Matrix />);

		for (const expected of [true, false, true]) {
			fireEvent.click(rowBox('posts.view'));
			expect(rowBox('posts.view').checked).toBe(expected);
			expect(rowBox('posts.view').disabled).toBe(false);
		}
		fireEvent.click(postsBox('Toggle all Posts permissions'));
		expect(rowBox('posts.create').checked).toBe(true);
	});

	test('a locked permission shows its reason, and one already on stays choosable after being unticked', () => {
		const groups = [
			{
				moduleKey: 'posts',
				moduleLabel: 'Posts',
				options: [
					{
						key: 'posts.delete',
						label: 'Delete posts',
						description: null,
						isUnavailable: true,
					},
					{
						key: 'posts.create',
						label: 'Create posts',
						description: null,
						isUnavailable: true,
					},
				],
			},
		];
		const Matrix = () => {
			const [value, setValue] = useState(['posts.delete']);
			return (
				<EditablePermissionMatrix
					groups={groups}
					value={value}
					baselineValue={['posts.delete']}
					onChange={setValue}
				/>
			);
		};
		render(<Matrix />);

		expect(
			within(screen.getByTestId('permission-row-posts.create')).queryByText(
				'role-unavailable-for-you',
			),
		).not.toBeNull();
		expect(
			within(screen.getByTestId('permission-row-posts.delete')).queryByText(
				'role-unavailable-for-you',
			),
		).toBeNull();
		fireEvent.click(rowBox('posts.delete'));
		expect(rowBox('posts.delete').checked).toBe(false);
		expect(rowBox('posts.delete').disabled).toBe(false);
	});

	test('the module box is off when nothing in the module can be chosen', () => {
		const groups = [
			{
				moduleKey: 'posts',
				moduleLabel: 'Posts',
				options: [
					{
						key: 'posts.create',
						label: 'Create posts',
						description: null,
						isUnavailable: true,
					},
				],
			},
		];
		render(
			<EditablePermissionMatrix
				groups={groups}
				value={[]}
				baselineValue={[]}
				onChange={() => undefined}
			/>,
		);

		expect(postsBox('Toggle all Posts permissions').disabled).toBe(true);
	});
});

describe('EditablePermissionMatrix: a lock and a wait are two things', () => {
	afterEach(() => {
		cleanup();
	});

	const renderWith = (props: { disabled?: boolean; isSaving?: boolean }) =>
		render(
			<EditablePermissionMatrix
				groups={GROUPS}
				value={['posts.view']}
				baselineValue={['posts.view']}
				onChange={() => undefined}
				{...props}
			/>,
		);

	test('no right to edit: every box is disabled (pale)', () => {
		renderWith({ disabled: true });

		expect(rowBox('posts.view').disabled).toBe(true);
		expect(rowBox('channels.view').disabled).toBe(true);
		expect(postsBox('Toggle all Posts permissions').disabled).toBe(true);
	});

	test('a save in flight: read-only, not disabled (keeps its colour)', () => {
		renderWith({ isSaving: true });

		for (const box of [
			rowBox('posts.view'),
			rowBox('channels.view'),
			postsBox('Toggle all Posts permissions'),
		]) {
			expect(box.readOnly).toBe(true);
			expect(box.disabled).toBe(false);
		}
	});
});
