/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { DataTablePhoneCards } from '~/components/table/data-table-phone-cards';
import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';

import { makeQueuePhoneCard } from './_queue-phone-card';

vi.mock('@tanstack/react-router', () => ({
	Link: ({ children, title }: { children: ReactNode; title?: string }) => (
		<a href="/edit" title={title}>
			{children}
		</a>
	),
}));
vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

afterEach(cleanup);

const publication = (
	over: Partial<ScheduledPublicationRow> = {},
): ScheduledPublicationRow =>
	({
		id: 'p1',
		publicationId: 'p1',
		postId: 'post-1',
		postBodyPreview: 'Spring launch',
		accountDisplayHandle: '@studio.communication@mastodon.social',
		accountProvider: 'mastodon',
		status: 'scheduled',
		postStatus: 'scheduled',
		publishedCount: 0,
		destinationCount: 1,
		superseded: false,
		customized: true,
		scheduledAtUtc: new Date('2026-12-30T10:00:00Z'),
		scheduledAtLocal: '2026-12-30T13:00:00',
		timeZone: 'Indian/Antananarivo',
		lastError: null,
		failureCategory: null,
		failureReason: null,
		...over,
	}) as ScheduledPublicationRow;

const show = (rows: ScheduledPublicationRow[]) =>
	render(
		<DataTablePhoneCards
			testId="t"
			rows={rows}
			card={makeQueuePhoneCard((key) => key)}
		/>,
	);

describe('queue phone card', () => {
	test('shows the post as the link to its edit page, the account, the status and the labelled time', () => {
		show([publication()]);

		expect(screen.getByRole('link', { name: 'Spring launch' })).toBeTruthy();
		expect(
			screen.getByText('@studio.communication@mastodon.social'),
		).toBeTruthy();
		expect(screen.getByText('posts:queue-account-label')).toBeTruthy();
		expect(screen.getByText('posts:queue-scheduled-label')).toBeTruthy();
		expect(screen.getByText('Indian/Antananarivo')).toBeTruthy();
		expect(screen.getByTestId('tenant-posts-status-pill')).toBeTruthy();
		expect(screen.getByTestId('tenant-posts-customized-badge')).toBeTruthy();
	});

	test('a post that cannot be opened stays plain text', () => {
		show([publication({ postId: null })]);

		expect(screen.queryByRole('link')).toBeNull();
		expect(screen.getByText('Spring launch')).toBeTruthy();
	});

	test('a failed row keeps its cause on the card', () => {
		show([
			publication({
				status: 'failed',
				failureCategory: 'unknown',
				lastError: 'The server said no',
			}),
		]);

		expect(screen.getByTestId('tenant-posts-publication-cause')).toBeTruthy();
	});
});
