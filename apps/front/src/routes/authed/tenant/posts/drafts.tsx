import { IconPlus } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { searchNarrowing } from '~/components/list/list-narrowing';
import { COLUMN_ICONS } from '~/components/table/column-icons';
import type { ColumnDef } from '~/components/table/column-type';
import { DataTable } from '~/components/table/data-table';
import { buildTableApiVariables } from '~/components/table/use-table-controller';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { PageHeader } from '~/components/ui/product-page';
import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';
import { usePermissions } from '~/lib/permissions/use-permissions';
import { tenantPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	invalidateTenantPosts,
	tenantPostsApi,
	useDeleteTenantPostMutation,
	useTenantPostsQuery,
	toTenantPostRows,
	type TenantPostRow,
} from '~/lib/query/tenant-posts';
import { tenantProjectsApi } from '~/lib/query/tenant-projects';
import { tenantPublishTargetsApi } from '~/lib/query/tenant-publish-targets';
import {
	resolveWorkspaceTenantIdFromCache,
	tenantsForPickerApi,
} from '~/lib/query/tenants-for-picker';
import type { TableSearchParamInput } from '~/lib/url-state/table-search-params';
import {
	parseTenantPostListSearchParams,
	type TenantPostListSearchParams,
} from '~/lib/url-state/tenant-post-list-helpers';
import { formatDateTime } from '~/utils/format-time';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { CreatePostDrawer } from './_create-post-drawer';
import { DraftExcerptCell } from './_draft-excerpt-cell';
import { makeDraftPhoneCard } from './_draft-phone-card';
import { DraftRowActions } from './_draft-row-actions';
import { PermissionsRetry } from './_permissions-retry';
import {
	TENANT_POST_LIST_DEFAULT_SIZE,
	TENANT_POST_LIST_DEFAULT_SORT,
	useTenantPostList,
} from './_use-tenant-post-list';

/** The page's queries, declared once: the loader warms them and the page reads
 * the same variables. The loader takes the first page (no cursor, decision 4).
 * The create drawer mounts the projects and the publish targets (no project
 * picked yet) even while closed; its permission gate only mounts once the
 * drawer opens, so it is not warmed here. */
const postDraftsQueries = ({
	tenantId,
	search,
}: {
	tenantId: string | null;
	search: TenantPostListSearchParams;
}) => ({
	posts: {
		options: tenantPostsApi.list,
		variables: {
			...buildTableApiVariables(
				search,
				TENANT_POST_LIST_DEFAULT_SORT,
				TENANT_POST_LIST_DEFAULT_SIZE,
			),
			// A post with a publication lives in the queue, the calendar or the history.
			status: 'draft' as const,
			tenantId,
		},
	},
	// The new-post button and the row menu follow the viewer's rights: warmed so they never appear late.
	permissions: {
		options: tenantPermissionsApi.effective,
		variables: tenantId,
	},
	projects: { options: tenantProjectsApi.list, variables: { tenantId } },
	publishTargets: {
		options: tenantPublishTargetsApi.publishTargets,
		variables: { tenantId, projectId: null },
	},
	picker: { options: tenantsForPickerApi.list, variables: undefined },
});

/**
 * Honest read-only drafts section: no posts API exists, so the page is a
 * coming-later state — never fabricated draft rows.
 */
const TenantPostsDraftsPage = () => {
	const { t, i18n } = useTranslation(['posts', 'common']);
	const navigate = Route.useNavigate();
	const search = parseTenantPostListSearchParams(
		Route.useSearch() as TableSearchParamInput,
	);
	const { controller, tenantId } = useTenantPostList(search, navigate);
	const mayCreate = usePermissions().can(TENANT_PERMISSION.postsCreate);
	const queries = postDraftsQueries({ tenantId, search });
	const query = useTenantPostsQuery({
		...queries.posts.variables,
		// The cursor lives in React state, never in URL search (decision 4): the
		// loader warms the first page, the page adds its own cursor.
		cursor: controller.apiVariables.cursor,
	});
	const rows = toTenantPostRows(query.data);
	const [isCreateOpen, setIsCreateOpen] = useState(false);
	const [pendingBinId, setPendingBinId] = useState<string | null>(null);
	// Kept while the window closes: its text and the focus target.
	const [binTriggerId, setBinTriggerId] = useState<string | null>(null);
	const requestBin = useCallback((postId: string) => {
		setBinTriggerId(postId);
		setPendingBinId(postId);
	}, []);
	const qc = useQueryClient();
	const deleteMutation = useDeleteTenantPostMutation();

	const confirmBin = async () => {
		if (!pendingBinId || !tenantId) {
			return;
		}
		try {
			await deleteMutation.mutateAsync({
				postId: pendingBinId,
				tenantId,
			});
			await invalidateTenantPosts(qc, tenantId);
			setPendingBinId(null);
		} catch {
			// global MutationCache will toast
		}
	};

	const editDraft = useCallback(
		(postId: string) =>
			void navigate({ to: '/tenant/posts/$postId/edit', params: { postId } }),
		[navigate],
	);

	const columns = useMemo<ColumnDef<TenantPostRow>[]>(
		() => [
			{
				id: 'excerpt',
				header: t('posts:body-label'),
				meta: { icon: COLUMN_ICONS.post, width: 'fluid' },
				cell: ({ row }) => (
					<DraftExcerptCell post={row.original} language={i18n.language} />
				),
			},
			{
				id: 'updated_at',
				header: t('common:updated-at'),
				meta: {
					icon: COLUMN_ICONS.date,
					width: 176,
					hideBelow: 768,
					cellClassName: 'whitespace-nowrap',
				},
				cell: ({ row }) =>
					row.original.updatedAt
						? formatDateTime(row.original.updatedAt, i18n.language)
						: '\u2014',
			},
			{
				id: 'actions',
				header: () => <span className="sr-only">{t('common:actions')}</span>,
				enableSorting: false,
				meta: { icon: COLUMN_ICONS.actions, width: 40, align: 'center' },
				cell: ({ row }) => (
					<DraftRowActions
						post={row.original}
						onEdit={editDraft}
						onBin={requestBin}
					/>
				),
			},
		],
		[t, editDraft, requestBin, i18n.language],
	);

	// Hoisted so the fatal-error gate reads a plain local, not a query flag —
	// QueryDisplay owns state rendering below (DataTable carries the slots).
	const queryError = query.error;
	if (shouldLogoutForFailure(queryError)) {
		return <LogoutRedirect />;
	}

	return (
		<div
			className="flex min-h-full flex-col gap-6"
			data-testid="tenant-posts-drafts-page"
		>
			<PageHeader
				title={t('posts:drafts')}
				description={t('posts:drafts-description')}
				action={
					mayCreate
						? {
								label: t('posts:new-post'),
								icon: IconPlus,
								onSelect: () => setIsCreateOpen(true),
								testId: 'tenant-posts-new-post',
							}
						: undefined
				}
			/>
			<PermissionsRetry />
			<DataTable
				testId="tenant-posts-drafts-table"
				ariaLabel={t('posts:drafts')}
				columns={columns}
				phoneCard={makeDraftPhoneCard({
					t,
					language: i18n.language,
					onEdit: editDraft,
					onBin: requestBin,
				})}
				rows={rows}
				query={query}
				emptyTitle={t('posts:drafts-empty-title')}
				emptyContent={t('posts:drafts-empty-description')}
				narrowing={searchNarrowing(controller.search)}
				pagination={{
					pageIndex: controller.cursor.pageIndex,
					hasPreviousPage: controller.cursor.hasPreviousPage,
					hasNextPage: Boolean(
						(query.data as { nextCursor?: string | null })?.nextCursor,
					),
					isPaginationPending: query.isFetching,
					onNextPage: () =>
						controller.cursor.onNextPage(
							(query.data as { nextCursor?: string | null })?.nextCursor ??
								undefined,
						),
					onPreviousPage: controller.cursor.onPreviousPage,
				}}
				getRowLabel={(r) => r.excerpt.slice(0, 40)}
				sort={controller.sort}
				onSortChange={controller.onSortChange}
				size={controller.size}
				onSizeChange={controller.onSizeChange}
				searchDraft={controller.search.draft}
				onSearchDraftChange={controller.search.onDraftChange}
			/>
			{tenantId === null ? null : (
				<CreatePostDrawer
					open={isCreateOpen}
					onOpenChange={setIsCreateOpen}
					tenantId={tenantId}
				/>
			)}
			<ConfirmDialog
				isOpen={pendingBinId !== null}
				title={t('posts:move-to-bin')}
				description={t('posts:move-to-bin-confirm')}
				confirmLabel={t('posts:move-to-bin')}
				isPending={deleteMutation.isPending}
				finalFocus={() =>
					document.querySelector<HTMLElement>(
						`[data-testid="tenant-draft-actions-${binTriggerId}"]`,
					)
				}
				onConfirm={() => void confirmBin()}
				onOpenChange={(o) => {
					if (!o) {
						setPendingBinId(null);
					}
				}}
			>
				<p className="text-sm font-medium [overflow-wrap:anywhere]">
					{rows.find((row) => row.id === binTriggerId)?.excerpt.slice(0, 80)}
				</p>
			</ConfirmDialog>
		</div>
	);
};

export const Route = createFileRoute('/_authed-layout/tenant/posts/drafts')({
	staticData: {
		crumbs: () => [
			{ kind: 'label', labelKey: 'posts', to: '/tenant/posts' },
			{ kind: 'label', labelKey: 'drafts' },
		],
		i18nNamespaces: ['posts'],
	},
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps }) => {
		const tenantId = resolveWorkspaceTenantIdFromCache(context.queryClient);
		if (tenantId === null) {
			return;
		}
		preloadRouteQueries(
			context.queryClient,
			postDraftsQueries({
				tenantId,
				search: parseTenantPostListSearchParams(deps as TableSearchParamInput),
			}),
		);
	},
	component: TenantPostsDraftsPage,
});
