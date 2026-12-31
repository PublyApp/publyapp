import { IconActivity } from '@tabler/icons-react';
import { createFileRoute } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { NO_NARROWING } from '~/components/list/list-narrowing';
import QueryDisplay from '~/components/query-display';
import { DataTable } from '~/components/table/data-table';
import {
	buildTableApiVariables,
	useTableController,
} from '~/components/table/use-table-controller';
import { PageHeader } from '~/components/ui/product-page';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	staffTenantActivityApi,
	type TenantActivityRow,
	toTenantActivityRows,
	useTenantActivityQuery,
} from '~/lib/query/staff-tenant-activity';
import {
	selectStaffTenantCrumbName,
	staffTenantCrumbQuery,
	staffTenantsApi,
	toStaffTenantDetails,
	useStaffTenantDetailsQuery,
} from '~/lib/query/staff-tenants';
import {
	parseTableSearchParams,
	serializeTableSearchParams,
} from '~/lib/url-state/table-search-params';
import type {
	TableSearchParamInput,
	TableSearchParams,
} from '~/lib/url-state/table-search-params';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { makeTenantActivityCard } from './_tenant-activity-card';
import { makeTenantActivityColumns } from './_tenant-activity-columns';
import {
	TenantDetailsError,
	TenantDetailsIncomplete,
	TenantDetailsLoading,
	TenantDetailsPageShell,
} from './_tenant-details-shell';

const DEFAULT_SORT = { id: 'created_at', order: 'desc' as const };
const DEFAULT_SIZE = 100;

/** The page's queries, declared once: the loader warms them and the page reads
 * the same variables. The cursor lives in React state, so the loader warms the
 * first page (decision 4). */
const tenantActivityQueries = ({
	tenantId,
	search,
}: {
	tenantId: string;
	search: TableSearchParams;
}) => {
	const { sortId, sortOrder, size } = buildTableApiVariables(
		search,
		DEFAULT_SORT,
		DEFAULT_SIZE,
	);

	return {
		// The shell offers « Edit » only to a viewer who may: warmed so it never flashes.
		permissions: {
			options: staffPermissionsApi.effective,
			variables: undefined,
		},
		details: {
			options: staffTenantsApi.detail,
			variables: { tenantId },
		},
		activity: {
			options: staffTenantActivityApi.activity,
			variables: { tenantId, sortId, sortOrder, size },
		},
	};
};

const StaffTenantActivityPage = () => {
	const { tenantId } = Route.useParams();
	const navigate = Route.useNavigate();
	const search = parseTableSearchParams(
		Route.useSearch() as TableSearchParamInput,
	);
	const { i18n, t } = useTranslation(['staff-tenant-activity', 'common']);
	const locale = i18n?.language ?? 'en';

	const onSearchChange = useTableSearchNavigate(
		navigate,
		search,
		serializeTableSearchParams,
	);

	const controller = useTableController({
		search,
		onSearchChange,
		defaultSort: DEFAULT_SORT,
		defaultSize: DEFAULT_SIZE,
		cursorResetKey: tenantId,
	});

	const queries = tenantActivityQueries({ tenantId, search });
	const detailsQuery = useStaffTenantDetailsQuery(queries.details.variables, {
		enabled: tenantId.length > 0,
	});
	const activityQuery = useTenantActivityQuery(
		{
			...queries.activity.variables,
			// The cursor lives in React state: the loader warms the first page.
			cursor: controller.apiVariables.cursor,
		},
		{ enabled: tenantId.length > 0 },
	);

	const rows = toTenantActivityRows(activityQuery.data?.data);
	const columns = useMemo(
		() => makeTenantActivityColumns(t, locale),
		[t, locale],
	);

	const detailsError = detailsQuery.error;
	if (detailsError !== null && shouldLogoutForFailure(detailsError)) {
		return <LogoutRedirect />;
	}

	const activityError = activityQuery.error;
	if (activityError !== null && shouldLogoutForFailure(activityError)) {
		return <LogoutRedirect />;
	}

	const renderTenantMissingSlot = (
		<TenantDetailsIncomplete
			onRetry={() => void detailsQuery.refetch()}
			testId="staff-tenant-details-error"
		/>
	);

	return (
		<QueryDisplay
			query={detailsQuery}
			LoadingSlot={<TenantDetailsLoading />}
			ErrorSlot={
				<TenantDetailsError
					error={detailsError}
					onRetry={() => void detailsQuery.refetch()}
				/>
			}
		>
			{() => {
				const tenant = toStaffTenantDetails(detailsQuery.data);
				if (!tenant) {
					return renderTenantMissingSlot;
				}

				return (
					<TenantDetailsPageShell
						tenant={tenant}
						activeSection="activity"
						testId="staff-tenant-activity-page"
						bodyScroll="contained"
					>
						<PageHeader
							title={t('tenant-activity-page-title')}
							description={t('tenant-activity-page-description')}
						/>
						<DataTable<TenantActivityRow>
							testId="staff-tenant-activity-table"
							ariaLabel={t('tenant-activity-page-title')}
							columns={columns}
							phoneCard={makeTenantActivityCard(t, locale)}
							rows={rows}
							query={activityQuery}
							narrowing={NO_NARROWING}
							pagination={{
								pageIndex: controller.cursor.pageIndex,
								hasPreviousPage: controller.cursor.hasPreviousPage,
								hasNextPage: activityQuery.data?.nextCursor != null,
								isPaginationPending: activityQuery.isFetching,
								onNextPage: () =>
									controller.cursor.onNextPage(
										activityQuery.data?.nextCursor ?? undefined,
									),
								onPreviousPage: controller.cursor.onPreviousPage,
							}}
							emptyIcon={IconActivity}
							emptyTitle={t('tenant-activity-empty-title')}
							emptyContent={t('tenant-activity-empty-description')}
							sort={controller.sort}
							onSortChange={controller.onSortChange}
							size={controller.size}
							onSizeChange={controller.onSizeChange}
						/>
					</TenantDetailsPageShell>
				);
			}}
		</QueryDisplay>
	);
};

export const Route = createFileRoute(
	'/_authed-layout/staff/tenants/$tenantId/activity',
)({
	staticData: {
		i18nNamespaces: ['staff-tenant-activity', 'common'],
		crumbs: (params) => [
			{
				kind: 'entity',
				to: `/staff/tenants/${params.tenantId}`,
				query: staffTenantCrumbQuery,
				select: selectStaffTenantCrumbName,
			},
			{ kind: 'label', labelKey: 'common:activity' },
		],
	},
	validateSearch: (search) =>
		serializeTableSearchParams(
			parseTableSearchParams(search as TableSearchParamInput),
		),
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps, params }) => {
		preloadRouteQueries(
			context.queryClient,
			tenantActivityQueries({
				tenantId: params.tenantId,
				search: parseTableSearchParams(deps as TableSearchParamInput),
			}),
		);
	},
	component: StaffTenantActivityPage,
});
