/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { DataTablePhoneCards } from '~/components/table/data-table-phone-cards';
import type { TenantPostRow } from '~/lib/query/tenant-posts';
import type { TenantPublicationRow } from '~/lib/query/tenant-publications';

import { makeDraftPhoneCard } from './_draft-phone-card';
import { makeHistoryPhoneCard } from './_history-phone-card';

const rightsMock = vi.hoisted(() => ({ denied: [] as string[] }));

vi.mock('~/lib/permissions/use-permissions', async (importOriginal) => ({
	...(await importOriginal<object>()),
	usePermissions: () => ({
		status: 'ready',
		hasFullAccess: true,
		can: (...keys: string[]) =>
			keys.every((key) => !rightsMock.denied.includes(key)),
	}),
}));

vi.mock('./_publication-status-cell', () => ({
	PublicationStatusCell: ({ publication }: { publication: { id: string } }) => (
		<button type="button">{`status ${publication.id}`}</button>
	),
}));
vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

describe('draft phone card', () => {
	const draft: TenantPostRow = {
		id: 'post-1',
		excerpt: 'Hello world',
		projectId: null,
		status: 'draft',
		createdByUserId: null,
		createdAt: null,
		updatedAt: new Date('2026-05-03T10:00:00Z'),
	};

	test('shows the excerpt and the date; the card edits, the menu edits or bins', async () => {
		const onEdit = vi.fn<(id: string) => void>();
		const onBin = vi.fn<(id: string) => void>();
		render(
			<DataTablePhoneCards
				testId="t"
				rows={[draft]}
				card={makeDraftPhoneCard({
					t: (key) => key,
					language: 'en',
					onEdit,
					onBin,
				})}
			/>,
		);

		expect(screen.getByText('Hello world')).toBeTruthy();
		expect(screen.getByText('common:updated-at')).toBeTruthy();
		expect(screen.getByText(/2026/)).toBeTruthy();
		expect(
			screen.getByRole('button', { name: 'common:actions-for' }),
		).toBeTruthy();

		fireEvent.click(screen.getByRole('link', { name: 'common:list-open-row' }));
		expect(onEdit).toHaveBeenCalledTimes(1);
		expect(onEdit).toHaveBeenLastCalledWith('post-1');

		const menu = () =>
			fireEvent.click(
				screen.getByRole('button', { name: 'common:actions-for' }),
			);
		menu();
		fireEvent.click(
			await screen.findByRole('menuitem', { name: 'common:edit' }),
		);
		expect(onEdit).toHaveBeenCalledTimes(2);
		menu();
		fireEvent.click(
			await screen.findByRole('menuitem', { name: 'posts:move-to-bin' }),
		);
		expect(onBin).toHaveBeenCalledWith('post-1');
	});

	test('the menu offers only what the viewer may do, and no menu when nothing is left', async () => {
		const renderCard = () =>
			render(
				<DataTablePhoneCards
					testId="t"
					rows={[draft]}
					card={makeDraftPhoneCard({
						t: (key) => key,
						language: 'en',
						onEdit: vi.fn<(id: string) => void>(),
						onBin: vi.fn<(id: string) => void>(),
					})}
				/>,
			);

		rightsMock.denied = ['tenant.posts.delete'];
		const first = renderCard();
		fireEvent.click(screen.getByRole('button', { name: 'common:actions-for' }));
		expect(
			await screen.findByRole('menuitem', { name: 'common:edit' }),
		).toBeTruthy();
		expect(
			screen.queryByRole('menuitem', { name: 'posts:move-to-bin' }),
		).toBeNull();
		first.unmount();

		rightsMock.denied = ['tenant.posts.delete', 'tenant.posts.edit'];
		renderCard();
		expect(
			screen.queryByRole('button', { name: 'common:actions-for' }),
		).toBeNull();
		rightsMock.denied = [];
	});
});

describe('history phone card', () => {
	const publication: TenantPublicationRow = {
		id: 'pub-1',
		postId: 'post-1',
		socialAccountId: 'account-1',
		accountLabel: '@ada.example',
		accountProvider: 'bluesky',
		postExcerpt: 'A post that failed',
		status: 'failed',
		externalUrl: null,
		lastError: null,
		failureCategory: null,
		failureReason: null,
		attempts: 1,
		accountUsable: true,
		superseded: false,
		customized: false,
		updatedAt: new Date('2026-05-03T10:00:00Z'),
		segmentsPublished: 0,
		segmentsTotal: 1,
		postStatus: null,
		publishedCount: 0,
		destinationCount: 1,
	};

	const show = (rows: TenantPublicationRow[], tenantId: string | null) =>
		render(
			<DataTablePhoneCards
				testId="t"
				rows={rows}
				card={makeHistoryPhoneCard({
					t: (key) => key,
					language: 'en',
					tenantId,
					canPublish: true,
				})}
			/>,
		);

	test('shows the text, the account, the date and the status block', () => {
		show([publication], 'tenant-1');

		expect(screen.getByText('A post that failed')).toBeTruthy();
		expect(screen.getByText('posts:history-account-label')).toBeTruthy();
		expect(screen.getByText('@ada.example')).toBeTruthy();
		expect(screen.getByText('common:updated-at')).toBeTruthy();
		expect(screen.getByText(/2026/)).toBeTruthy();
		expect(screen.getByText('posts:history-status-label')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'status pub-1' })).toBeTruthy();
	});

	test('one post sent to two accounts is two cards, each with its account', () => {
		show(
			[
				publication,
				{ ...publication, id: 'pub-2', accountLabel: '@grace.example' },
			],
			'tenant-1',
		);

		expect(screen.getByText('@ada.example')).toBeTruthy();
		expect(screen.getByText('@grace.example')).toBeTruthy();
		expect(screen.getAllByText('A post that failed')).toHaveLength(2);
		expect(screen.getByRole('button', { name: 'status pub-2' })).toBeTruthy();
	});

	test('shows the customized badge, and dims a replaced publication', () => {
		show([{ ...publication, customized: true, superseded: true }], 'tenant-1');

		expect(screen.getByTestId('tenant-posts-customized-badge')).toBeTruthy();
		expect(screen.getByText('A post that failed').className).toContain(
			'opacity-60',
		);
	});

	test('has no status block before the organisation is known', () => {
		show([publication], null);

		expect(screen.queryByRole('button', { name: 'status pub-1' })).toBeNull();
	});
});
