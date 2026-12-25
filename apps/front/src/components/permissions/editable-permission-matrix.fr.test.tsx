/**
 * The module title of the tenant-role permission matrix must resolve from the
 * `common` namespace. The component also reads `staff-tenant-roles`, and a
 * `t` bound to that hook only searches its FIRST namespace — the real bundle
 * exposed that silent fallback to the English readable label.
 *
 * Real i18next instance and real FR bundle, no mocked `useTranslation`: a
 * test label map would answer the key the component actually asks for and
 * hide the namespace mistake.
 */
/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, type ChangeEvent } from 'react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, expect, test, vi } from 'vitest';

vi.unmock('react-i18next');
import frLocale from '~/i18n/locales/fr';
import { createI18nFromResources } from '~/lib/i18n/react-i18n';
import type { PermissionGroup } from '~/lib/permissions/permission-group-columns';

// Only the module title is under test; the Base UI fields need no behaviour.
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

vi.mock('~/components/ui/checkbox', () => ({
	Checkbox: ({
		checked,
		indeterminate,
		onCheckedChange: _onCheckedChange,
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
			...props,
		}),
}));

import { EditablePermissionMatrix } from './editable-permission-matrix';

const GROUPS: PermissionGroup[] = [
	{
		moduleKey: 'posts',
		moduleLabel: 'Posts',
		options: [{ key: 'posts.read', label: 'Read posts', description: null }],
	},
	{
		moduleKey: 'channels',
		moduleLabel: 'Channels',
		options: [
			{ key: 'channels.manage', label: 'Manage channels', description: null },
		],
	},
];

afterEach(cleanup);

test('shows the French module names from the real fr bundle', () => {
	const i18n = createI18nFromResources('fr', ['staff-tenant-roles', 'common'], {
		fr: {
			'staff-tenant-roles': frLocale['staff-tenant-roles'],
			common: frLocale.common,
		},
	});

	render(
		createElement(
			I18nextProvider,
			{ i18n },
			createElement(EditablePermissionMatrix, {
				groups: GROUPS,
				value: [],
				onChange: () => {},
			}),
		),
	);

	expect(screen.getByText('Publications')).toBeTruthy();
	expect(screen.getByText('Canaux')).toBeTruthy();
	expect(screen.queryByText('Posts')).toBeNull();
	expect(screen.queryByText('Channels')).toBeNull();
	expect(
		screen.getByRole('checkbox', {
			name: 'Sélectionner ou désélectionner toutes les permissions du module Canaux',
		}),
	).toBeTruthy();
	expect(screen.getByTestId('permission-module-posts').textContent).toContain(
		'0 / 3 · 1 trouvée',
	);
});

test('the group box names the shown rows in French, with plural rules', () => {
	const i18n = createI18nFromResources('fr', ['staff-tenant-roles', 'common'], {
		fr: {
			'staff-tenant-roles': frLocale['staff-tenant-roles'],
			common: frLocale.common,
		},
	});
	const groups: PermissionGroup[] = [
		{
			moduleKey: 'posts',
			moduleLabel: 'Posts',
			options: [
				{ key: 'posts.read', label: 'Read posts', description: null },
				{ key: 'posts.write', label: 'Write posts', description: null },
				{ key: 'items.drop', label: 'Drop items', description: null },
			],
		},
	];

	render(
		createElement(
			I18nextProvider,
			{ i18n },
			createElement(EditablePermissionMatrix, {
				groups,
				value: [],
				onChange: () => {},
			}),
		),
	);
	const filter = screen.getByTestId('permissions-filter');

	fireEvent.change(filter, { target: { value: 'posts' } });
	expect(
		screen.getByRole('checkbox', {
			name: 'Tout sélectionner dans Publications : 2 trouvées',
		}),
	).toBeTruthy();

	fireEvent.change(filter, { target: { value: 'write' } });
	expect(
		screen.getByRole('checkbox', {
			name: 'Tout sélectionner dans Publications : 1 trouvée',
		}),
	).toBeTruthy();
	expect(screen.getByTestId('permission-module-posts').textContent).toContain(
		'0 / 3 · 1 trouvée',
	);
});
