/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

import { PermissionMatrix } from './permission-matrix';

const labels: TestLabelMap = {
	'permission-granted': 'Granted',
	'permission-not-granted': 'Not granted',
	'full-access': 'Full access',
	'system-role-full-access-description': 'Implicit everywhere',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => labels[key] ?? key }),
}));

afterEach(cleanup);

const renderMatrix = () =>
	render(
		<PermissionMatrix.Root data-testid="matrix">
			<PermissionMatrix.Column>
				<PermissionMatrix.Group data-testid="group-posts">
					<PermissionMatrix.GroupHeader>
						<PermissionMatrix.GroupTitle>Posts</PermissionMatrix.GroupTitle>
						<PermissionMatrix.GroupCount>1 / 2</PermissionMatrix.GroupCount>
					</PermissionMatrix.GroupHeader>
					<PermissionMatrix.List>
						<PermissionMatrix.Row>
							<PermissionMatrix.ReadOnlyLine>
								<PermissionMatrix.GrantedState granted />
								<span>Read posts</span>
								<PermissionMatrix.Key>posts.read</PermissionMatrix.Key>
							</PermissionMatrix.ReadOnlyLine>
						</PermissionMatrix.Row>
						<PermissionMatrix.Row>
							<PermissionMatrix.ReadOnlyLine>
								<PermissionMatrix.GrantedState granted={false} />
								<span>Write posts</span>
								<PermissionMatrix.Key>posts.write</PermissionMatrix.Key>
							</PermissionMatrix.ReadOnlyLine>
						</PermissionMatrix.Row>
					</PermissionMatrix.List>
				</PermissionMatrix.Group>
			</PermissionMatrix.Column>
			<PermissionMatrix.Column />
		</PermissionMatrix.Root>,
	);

describe('PermissionMatrix', () => {
	test('exposes a module as a titled group with a list of rows', () => {
		renderMatrix();

		const group = screen.getByTestId('group-posts');
		expect(group.tagName).toBe('SECTION');
		expect(
			within(group).getByRole('heading', { level: 3, name: 'Posts' }),
		).toBeTruthy();
		expect(within(group).getByRole('list')).toBeTruthy();
		expect(within(group).getAllByRole('listitem')).toHaveLength(2);
		expect(within(group).getByText('1 / 2')).toBeTruthy();
	});

	test('read-only rows tell granted and not granted apart for screen readers', () => {
		renderMatrix();

		const [granted, notGranted] = screen.getAllByRole('listitem');
		expect(within(granted as HTMLElement).getByText('Granted')).toBeTruthy();
		expect(
			within(notGranted as HTMLElement).getByText('Not granted'),
		).toBeTruthy();
		expect(granted?.querySelector('[data-granted="true"]')).not.toBeNull();
		expect(notGranted?.querySelector('[data-granted="false"]')).not.toBeNull();
	});

	test('editable rows wrap their control in a label', () => {
		render(
			<PermissionMatrix.Row>
				<PermissionMatrix.EditableLine>
					<input type="checkbox" aria-label="Read posts" />
					<span>Read posts</span>
				</PermissionMatrix.EditableLine>
			</PermissionMatrix.Row>,
		);

		expect(screen.getByRole('checkbox', { name: 'Read posts' })).toBeTruthy();
		expect(document.querySelector('label')).not.toBeNull();
	});

	test('a className replaces the default look of a part', () => {
		render(
			<PermissionMatrix.Root className="custom-root" data-testid="root" />,
		);
		render(<PermissionMatrix.Root data-testid="default-root" />);

		expect(screen.getByTestId('root').className).toBe('custom-root');
		expect(screen.getByTestId('default-root').className).toContain(
			'lg:grid-cols-2',
		);
	});

	test('the full-access note explains the implicit access', () => {
		render(
			<PermissionMatrix.FullAccessNote
				data-testid="note"
				className="note"
				titleClassName="title"
			/>,
		);

		const note = screen.getByTestId('note');
		expect(within(note).getByText('Full access').className).toBe('title');
		expect(within(note).getByText('Implicit everywhere')).toBeTruthy();
	});
});
