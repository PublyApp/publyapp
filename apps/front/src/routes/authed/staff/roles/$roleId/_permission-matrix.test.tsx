/**
 * @vitest-environment jsdom
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';

import { PermissionMatrix } from './_permission-matrix';

const catalog = {
	posts: {
		read: { key: 'posts.read', name: 'Read posts' },
		write: { key: 'posts.write', name: 'Write posts' },
	},
	users: {
		read: { key: 'users.read', name: 'Read users' },
	},
};

const columnGroupLabels = (container: HTMLElement): string[][] =>
	Array.from(container.querySelectorAll('.publy-perm-matrix-col')).map((col) =>
		Array.from(
			col.querySelectorAll('.publy-perm-group-header span:first-child'),
		).map((label) => label.textContent ?? ''),
	);

afterEach(cleanup);

describe('PermissionMatrix', () => {
	test('orders groups by label and splits them across both columns by line count', () => {
		const { container } = render(
			<PermissionMatrix
				assignedKeys={['posts.read', 'billing.manage']}
				catalog={catalog}
			/>,
		);

		expect(columnGroupLabels(container)).toEqual([
			['Billing', 'Posts'],
			['Users'],
		]);
		// The assigned key missing from the catalog still renders, in its own
		// group, and counts as granted.
		expect(container.textContent).toContain('billing.manage');
		expect(
			container.querySelectorAll('.publy-perm-check--granted'),
		).toHaveLength(2);
	});

	test('trims and deduplicates assigned keys before grouping', () => {
		const { container } = render(
			<PermissionMatrix assignedKeys={[' posts.read ']} catalog={catalog} />,
		);

		expect(columnGroupLabels(container)).toEqual([['Posts'], ['Users']]);
		expect(container.textContent?.match(/posts\.read/g)).toHaveLength(1);
		expect(
			container.querySelectorAll('.publy-perm-check--granted'),
		).toHaveLength(1);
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
});
