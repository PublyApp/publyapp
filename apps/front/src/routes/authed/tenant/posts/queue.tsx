import type { UseQueryResult } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	resolveWorkspaceTenantIdFromCache,
	useResolvedWorkspaceTenantId,
} from '~/lib/query/tenants-for-picker';

import { WorkspacePageHeader } from '../_workspace-page-parts';
import {
	postQueueQueries,
	QUEUE_PAGE_SIZE,
	QUEUE_STATUSES,
} from './_preload-spec';
import {
	buildUpcomingPublicationWindow,
	nextPollingDelayMs,
} from './_scheduled-publication-helpers';
import { ScheduledPublicationQueueTable } from './_scheduled-publication-queue-table';
import { useScheduledPublicationPage } from './_use-scheduled-publication-page';

type QueuePollingProps = {
	rows: Parameters<typeof nextPollingDelayMs>[0]['rows'];
	refetch: UseQueryResult['refetch'];
};

/** Re-arms the next refetch timer. The page mounts it with `key=dataUpdatedAt`,
 * so every completed fetch (even one that returns identical rows) restarts the
 * timer from a fresh clock. */
const QueuePolling = ({ rows, refetch }: QueuePollingProps) => {
	useEffect(() => {
		const delay = nextPollingDelayMs({ rows, now: new Date() });
		if (delay === null) {
			return;
		}

		const timeoutId = setTimeout(() => {
			void refetch();
		}, delay);

		return () => {
			clearTimeout(timeoutId);
		};
	}, [rows, refetch]);

	return null;
};

const TenantPostsQueuePage = () => {
	const { t } = useTranslation(['posts', 'common']);
	const tenantId = useResolvedWorkspaceTenantId();
	const page = useScheduledPublicationPage({
		tenantId,
		createWindow: () => buildUpcomingPublicationWindow(new Date()),
		initialSize: QUEUE_PAGE_SIZE,
		statuses: [...QUEUE_STATUSES],
	});
	const { rows, query } = page;
	const { refetch, dataUpdatedAt } = query;

	if (page.shouldLogout) {
		return <LogoutRedirect />;
	}

	return (
		<div
			className="flex min-h-full flex-col gap-6"
			data-testid="tenant-posts-queue-page"
		>
			<QueuePolling key={dataUpdatedAt} rows={rows} refetch={refetch} />
			<WorkspacePageHeader titleKey="queue" />

			<p className="text-sm text-muted-foreground">{t('queue-description')}</p>
			<ScheduledPublicationQueueTable
				query={page.query}
				rows={page.rows}
				pagination={page.pagination}
			/>
		</div>
	);
};

export const Route = createFileRoute('/_authed-layout/tenant/posts/queue')({
	staticData: {
		crumbs: () => [
			{ kind: 'label', labelKey: 'posts', to: '/tenant/posts' },
			{ kind: 'label', labelKey: 'queue' },
		],
		i18nNamespaces: ['posts'],
	},
	loader: ({ context }) => {
		const tenantId = resolveWorkspaceTenantIdFromCache(context.queryClient);
		if (tenantId === null) {
			return;
		}
		preloadRouteQueries(context.queryClient, postQueueQueries({ tenantId }));
	},
	component: TenantPostsQueuePage,
});
