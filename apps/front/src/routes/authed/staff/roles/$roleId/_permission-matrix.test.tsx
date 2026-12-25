/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { PermissionMatrix } from './_permission-matrix';

// Group titles are sorted on their displayed label, so this file resolves
// module labels through the real French catalogue: `tenants` sorts before
// `posts` in French while the key order would put it after.
vi.mock('react-i18next', async () => {
	const { default: fr } = await import('~/i18n/locales/fr');
	const frCommon: Record<string, string> = fr.common;

	return {
		useTranslation: () => ({
			t: (key: string) => frCommon[key] ?? key,
			i18n: { language: 'fr' },
		}),
	};
});

const catalog = {
	posts: {
		read: { key: 'posts.read', name: 'Read posts' },
		write: { key: 'posts.write', name: 'Write posts' },
	},
	tenants: {
		read: { key: 'tenants.read', name: 'Read tenants' },
	},
	users: {
		read: { key: 'users.read', name: 'Read users' },
	},
};

const columnGroupLabels = (container: HTMLElement): string[][] =>
	Array.from(container.querySelectorAll('.publy-perm-matrix-col')).map((col) =>
		within(col as HTMLElement)
			.queryAllByRole('heading', { level: 3 })
			.map((label) => label.textContent ?? ''),
	);

afterEach(cleanup);

describe('PermissionMatrix', () => {
	test('orders groups by their translated label and splits them by line count', () => {
		const { container } = render(
			<PermissionMatrix
				assignedKeys={['posts.read', 'billing.manage']}
				catalog={catalog}
			/>,
		);

		expect(columnGroupLabels(container)).toEqual([
			['Facturation', 'Organisations', 'Publications'],
			['Utilisateurs'],
		]);
		// The assigned key missing from the catalog still renders, in its own
		// group, and counts as granted.
		expect(container.textContent).toContain('billing.manage');
		expect(container.querySelectorAll('[data-granted="true"]')).toHaveLength(2);
	});

	test('trims and deduplicates assigned keys before grouping', () => {
		const { container } = render(
			<PermissionMatrix assignedKeys={[' posts.read ']} catalog={catalog} />,
		);

		expect(columnGroupLabels(container)).toEqual([
			['Organisations', 'Publications'],
			['Utilisateurs'],
		]);
		expect(container.textContent?.match(/posts\.read/g)).toHaveLength(1);
		expect(container.querySelectorAll('[data-granted="true"]')).toHaveLength(1);
	});

	test('groups a colon-separated assigned key by its module segment', () => {
		const { container } = render(
			<PermissionMatrix
				assignedKeys={['staff:users.read']}
				catalog={undefined}
			/>,
		);

		expect(columnGroupLabels(container)).toEqual([['Staff'], []]);
	});

	test('shows the plain name first and the technical key second', () => {
		render(
			<PermissionMatrix assignedKeys={['posts.read']} catalog={catalog} />,
		);

		const row = screen.getByText('posts.read').closest('li');
		expect(row?.textContent).toContain('Read posts');
		expect(row?.textContent).toContain('posts.read');
		expect(row?.textContent?.indexOf('Read posts')).toBeLessThan(
			row?.textContent?.indexOf('posts.read') ?? -1,
		);
	});

	test('a permission without a name shows its key, once', () => {
		const { container } = render(
			<PermissionMatrix
				assignedKeys={['posts.read', 'billing.manage']}
				catalog={{ posts: { read: { key: 'posts.read' } } }}
			/>,
		);

		expect(container.textContent?.match(/posts\.read/g)).toHaveLength(1);
		expect(container.textContent?.match(/billing\.manage/g)).toHaveLength(1);
		expect(container.textContent).not.toContain('undefined');
	});
});
